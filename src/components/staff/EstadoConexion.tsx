import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { mensajeSuscripcion, type EstadoSuscripcion } from "../../lib/suscripcion";

export type Conexion = "checking" | "online" | "offline";

export const EVENTO_CONEXION = "pos:conexion";

export function informarConexion(estado: "online" | "offline") {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(EVENTO_CONEXION, { detail: estado }));
  }
}

export function useConexion(onReconnect?: () => void) {
  const [conexion, setConexion] = useState<Conexion>("checking");
  const actual = useRef<Conexion>("checking");
  const reconnect = useRef(onReconnect);
  reconnect.current = onReconnect;
  const comprobarRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    let alive = true;
    let controller: AbortController | null = null;

    const cambiar = (next: Conexion) => {
      if (!alive) return;
      const prev = actual.current;
      actual.current = next;
      setConexion(next);
      if (next === "online" && prev === "offline") reconnect.current?.();
    };

    const comprobar = async () => {
      if (!navigator.onLine) {
        controller?.abort();
        cambiar("offline");
        return;
      }
      controller?.abort();
      const c = new AbortController();
      controller = c;
      const timer = window.setTimeout(() => c.abort(), 5000);
      try {
        const res = await fetch("/api/conexion", { cache: "no-store", signal: c.signal });
        if (controller === c) cambiar(res.ok && navigator.onLine ? "online" : "offline");
      } catch {
        if (controller === c) cambiar("offline");
      } finally {
        window.clearTimeout(timer);
      }
    };
    comprobarRef.current = comprobar;

    const offline = () => {
      controller?.abort();
      controller = null;
      cambiar("offline");
    };
    const online = () => { void comprobar(); };
    const report = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail === "offline") cambiar("offline");
      else if (detail === "online" && navigator.onLine) cambiar("online");
    };
    const visible = () => { if (!document.hidden) void comprobar(); };

    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    window.addEventListener(EVENTO_CONEXION, report);
    document.addEventListener("visibilitychange", visible);
    const timer = window.setInterval(() => {
      if (!document.hidden) void comprobar();
    }, 15_000);
    void comprobar();

    return () => {
      alive = false;
      controller?.abort();
      window.clearInterval(timer);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
      window.removeEventListener(EVENTO_CONEXION, report);
      document.removeEventListener("visibilitychange", visible);
    };
  }, []);

  const comprobar = useCallback(() => comprobarRef.current(), []);
  return { conexion, comprobar };
}

export function IndicadorConexion({ conexion, onCheck, mensaje }: { conexion: Conexion; onCheck: () => void; mensaje?: string }) {
  if (conexion !== "offline") return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex shrink-0 items-center justify-between gap-3 border border-[var(--color-orange)]/40 bg-[var(--color-orange)]/10 px-3 py-1.5 text-[12px] leading-snug text-white sm:text-[13px]"
    >
      <span className="flex min-w-0 items-center gap-2">
        <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 bg-[var(--color-orange)]" />
        {mensaje ?? "Sin conexión con el servidor. El borrador se conserva."}
      </span>
      <button
        type="button"
        onClick={onCheck}
        className="min-h-9 shrink-0 border border-white/15 px-3 text-[12px] font-semibold text-white hover:bg-white/5"
      >
        Reintentar
      </button>
    </div>
  );
}

export function AvisoSuscripcion({
  supabase,
  onOpen,
}: {
  supabase: SupabaseClient<Database>;
  onOpen?: () => void;
}) {
  const [estado, setEstado] = useState<EstadoSuscripcion | null>(null);

  useEffect(() => {
    let alive = true;
    const cargar = async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token) return;
        const res = await fetch("/api/suscripcion", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        if (!res.ok) return;
        const body = await res.json() as { estado?: EstadoSuscripcion };
        if (alive && body.estado) setEstado(body.estado);
      } catch {
        // El servidor y la base siguen aplicando las restricciones.
      }
    };
    void cargar();
    const timer = window.setInterval(() => { if (!document.hidden) void cargar(); }, 60_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [supabase]);

  if (!estado) return null;
  const mensaje = mensajeSuscripcion(estado);
  if (!mensaje) return null;
  return (
    <div role="alert" className="flex shrink-0 flex-wrap items-center justify-between gap-3 border border-[var(--color-orange)]/40 bg-[var(--color-orange)]/10 px-3 py-2 text-[13px] text-white">
      <span>{mensaje}</span>
      {onOpen && <button type="button" className="underline" onClick={onOpen}>Ver suscripción</button>}
    </div>
  );
}
