import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { distanceMeters, etaMinutes, type LatLng } from "../../lib/geo";
import { firstName, formatHace, locationAgeMs, type PublicTrackingState } from "../../lib/reparto";
import type { MapMarker } from "../map/LiveMap";
import { CariIcon } from "../ui/CariIcon";
import { DeliveryMapSkeleton } from "../ui/Skeletons";

const LiveMap = lazy(() => import("../map/LiveMap").then((m) => ({ default: m.LiveMap })));

type TrackingPayload = {
  state: PublicTrackingState;
  repartidor: { nombre: string | null } | null;
  position: LatLng | null;
  updated_at: string | null;
  destino: LatLng | null;
};

const POLL_MS = 10_000;

/**
 * Live map for the customer while the order is on the road. Polls the server endpoint,
 * which only returns a rounded courier position, so the exact location is never exposed.
 */
export function DeliveryTracker({ codigo }: { codigo: string }) {
  const [tracking, setTracking] = useState<TrackingPayload | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/pedidos/${encodeURIComponent(codigo)}/ubicacion`, { cache: "no-store" });
      const data = await res.json();
      if (res.ok && data.ok) setTracking(data.tracking as TrackingPayload);
    } catch {
      /* red caída: se reintenta en el próximo ciclo */
    } finally {
      setLoaded(true);
    }
  }, [codigo]);

  useEffect(() => {
    void load();
    const poll = window.setInterval(() => {
      if (!document.hidden) void load();
    }, POLL_MS);
    const tick = window.setInterval(() => {
      if (!document.hidden) setNow(Date.now());
    }, 5_000);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(tick);
    };
  }, [load]);

  const markers: MapMarker[] = useMemo(() => {
    const list: MapMarker[] = [];
    if (tracking?.state === "en_ruta" && tracking.position) {
      list.push({
        id: "repartidor",
        lat: tracking.position.lat,
        lng: tracking.position.lng,
        variant: "repartidor",
        title: "Repartidor",
      });
    }
    if (tracking?.destino) {
      list.push({
        id: "destino",
        lat: tracking.destino.lat,
        lng: tracking.destino.lng,
        variant: "destino",
        title: "Tu dirección",
      });
    }
    return list;
  }, [tracking]);

  if (!loaded) return <DeliveryMapSkeleton />;
  if (!tracking || tracking.state === "no_disponible") return null;

  const nombre = firstName(tracking.repartidor?.nombre) ?? "Tu repartidor";
  const enRuta = tracking.state === "en_ruta" && !!tracking.position;
  const eta =
    enRuta && tracking.destino && tracking.position
      ? etaMinutes(distanceMeters(tracking.position, tracking.destino))
      : null;
  const ageMs = tracking.updated_at ? locationAgeMs(tracking.updated_at, now) : null;

  return (
    <section
      aria-label="Seguimiento del delivery"
      className="border border-white/[0.08] bg-white/[0.02] p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[14px] font-semibold text-white">
            <CariIcon name="truck" size={16} />
            {enRuta ? `${nombre} va en camino` : `${nombre}: sin señal por ahora`}
          </p>
          <p className="mt-1 text-[12px] text-white/50" aria-live="polite">
            {enRuta && eta != null
              ? `Llegada aproximada en ${eta} min`
              : "Seguimos esperando la ubicación. Si tarda, el local te avisa."}
          </p>
        </div>
        {ageMs != null && (
          <p className="shrink-0 text-[11px] tabular-nums text-white/40">Actualizado {formatHace(ageMs)}</p>
        )}
      </div>

      <div className="mt-4">
        <Suspense
          fallback={<div className="h-[260px] w-full bg-white/[0.05] motion-safe:animate-pulse" />}
        >
          <LiveMap markers={markers} label="Mapa de tu delivery" height={260} />
        </Suspense>
      </div>

      <p className="mt-3 text-[11px] leading-relaxed text-white/40">
        La ubicación del repartidor se muestra aproximada para proteger su privacidad.
      </p>
    </section>
  );
}
