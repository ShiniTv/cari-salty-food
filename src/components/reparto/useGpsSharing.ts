import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { LOCATION_ADMIN_STALE_MS, LOCATION_SEND_INTERVAL_MS } from "../../lib/reparto";

export type GpsStatus = "buscando" | "activo" | "sin_permiso" | "sin_senal" | "sin_soporte" | "error";

export type GpsFix = { lat: number; lng: number; accuracy: number; at: number };

type WakeLockNavigator = Navigator & {
  wakeLock?: { request(type: "screen"): Promise<{ release(): Promise<void> }> };
};

/**
 * Shares the courier's position while `enabled` (on shift).
 *
 * - Sends at most every `LOCATION_SEND_INTERVAL_MS`, and a heartbeat keeps the last
 *   fix fresh when the courier is standing still.
 * - Writes only the courier's own row (RLS). The server stamps `updated_at`.
 * - Asks for a screen wake lock where supported. iOS Safari ignores background GPS
 *   with the screen locked, so the UI warns about it (see RepartidorApp).
 */
export function useGpsSharing(supabase: SupabaseClient<Database>, userId: string, enabled: boolean) {
  const [status, setStatus] = useState<GpsStatus>("buscando");
  const [fix, setFix] = useState<GpsFix | null>(null);
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setStatus("sin_soporte");
      return;
    }

    let latest: GeolocationPosition | null = null;
    let lastSent = 0;
    let inFlight = false;
    let stopped = false;
    let wakeLock: { release(): Promise<void> } | null = null;

    const send = async (pos: GeolocationPosition) => {
      if (inFlight || stopped) return;
      inFlight = true;
      try {
        const { latitude, longitude, accuracy, heading } = pos.coords;
        const { error } = await supabase.from("repartidor_ubicaciones").upsert(
          {
            user_id: userId,
            lat: latitude,
            lng: longitude,
            precision_m: Math.min(Math.max(accuracy, 0), 100_000),
            heading: heading != null && Number.isFinite(heading) ? ((heading % 360) + 360) % 360 : null,
            en_turno: true,
          },
          { onConflict: "user_id" },
        );
        if (stopped) return;
        lastSent = Date.now();
        if (error) {
          setSendError(error.message);
          return;
        }
        setSendError(null);
        setSentAt(lastSent);
      } finally {
        inFlight = false;
      }
    };

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        latest = pos;
        setStatus("activo");
        setFix({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy, at: pos.timestamp });
        if (Date.now() - lastSent >= LOCATION_SEND_INTERVAL_MS) void send(pos);
      },
      (err) => {
        // 1 = permission denied, 3 = timeout (no signal), 2 = position unavailable.
        if (err.code === err.PERMISSION_DENIED) setStatus("sin_permiso");
        else if (err.code === err.TIMEOUT) setStatus("sin_senal");
        else setStatus("error");
      },
      { enableHighAccuracy: true, maximumAge: 5_000, timeout: 30_000 },
    );

    const heartbeat = window.setInterval(() => {
      if (!latest) return;
      const age = Date.now() - latest.timestamp;
      if (age >= LOCATION_ADMIN_STALE_MS) {
        setStatus("sin_senal");
        return;
      }
      if (Date.now() - lastSent >= LOCATION_SEND_INTERVAL_MS) void send(latest);
    }, LOCATION_SEND_INTERVAL_MS);

    const requestWakeLock = async () => {
      const nav = navigator as WakeLockNavigator;
      if (!nav.wakeLock || document.visibilityState !== "visible") return;
      try {
        if (wakeLock) {
          await wakeLock.release().catch(() => undefined);
          wakeLock = null;
        }
        wakeLock = await nav.wakeLock.request("screen");
      } catch {
        // Denied or unsupported (older iOS): the warning in the UI covers it.
      }
    };
    void requestWakeLock();
    const onVisible = () => {
      if (document.visibilityState === "visible") void requestWakeLock();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      stopped = true;
      navigator.geolocation.clearWatch(watchId);
      window.clearInterval(heartbeat);
      document.removeEventListener("visibilitychange", onVisible);
      void wakeLock?.release().catch(() => undefined);
      setFix(null);
      setSentAt(null);
      setStatus("buscando");
    };
  }, [supabase, userId, enabled]);

  return { status, fix, sentAt, sendError };
}
