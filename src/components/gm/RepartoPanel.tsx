import { useCallback, useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import type { PedidoEstado } from "../../lib/orders";
import { ESTADO_LABELS } from "../../lib/orders";
import { ROLE_LABELS } from "../../lib/roles";
import { isValidLatLng, mapsDirectionsUrl } from "../../lib/geo";
import {
  driverStatus,
  formatHace,
  hasDestinoPin,
  locationAgeMs,
  type DriverStatus,
} from "../../lib/reparto";
import { Badge, Card, EmptyState } from "./ui";
import { MenuSelect } from "./MenuSelect";
import { LiveMap, type MapMarker } from "../map/LiveMap";
import { StaffIconButton } from "../staff/StaffHeader";
import { CariIcon } from "../ui/CariIcon";
import { cajaAuthHeaders } from "../../lib/cajaPinClient";
import { alcanceDe } from "../../lib/entrega";
import { GmRepartoSkeleton } from "../ui/Skeletons";

type Profile = { user_id: string; display_name: string | null; alcance_reparto?: string | null };

type Ubicacion = {
  user_id: string;
  lat: number;
  lng: number;
  precision_m: number | null;
  en_turno: boolean;
  updated_at: string;
};

type Entrega = {
  id: string;
  codigo: string;
  estado: PedidoEstado;
  tipo: string | null;
  reparto_modo?: string | null;
  repartidor_id: string | null;
  direccion: string | null;
  referencia: string | null;
  lat: number | null;
  lng: number | null;
  total_estimado: number;
  created_at: string;
};

const POLL_MS = 20_000;
const TICK_MS = 15_000;

const STATUS_COPY: Record<DriverStatus, { label: string; tone: "green" | "orange" | "neutral" }> = {
  en_linea: { label: "En línea", tone: "green" },
  sin_senal: { label: "Sin señal", tone: "orange" },
  fuera_de_turno: { label: "Fuera de turno", tone: "neutral" },
};

const STATUS_ORDER: Record<DriverStatus, number> = { en_linea: 0, sin_senal: 1, fuera_de_turno: 2 };

/**
 * Live view of the couriers. Locations come from `repartidor_ubicaciones` (RLS lets gm
 * read every row) and orders from `pedidos`. Realtime keeps it moving; a short poll is
 * the safety net if the socket drops.
 */
export function RepartoPanel({
  supabase,
  onOpenPedido,
}: {
  supabase: SupabaseClient<Database>;
  onOpenPedido?: (codigo: string) => void;
}) {
  const [assigningId, setAssigningId] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [ubicaciones, setUbicaciones] = useState<Ubicacion[]>([]);
  const [entregas, setEntregas] = useState<Entrega[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [fail, setFail] = useState("");

  const loadProfiles = useCallback(async () => {
    const scoped = await supabase.from("profiles").select("user_id, display_name, alcance_reparto").eq("role", "repartidor");
    if (!scoped.error) {
      setProfiles(scoped.data ?? []);
      return;
    }
    const { data } = await supabase.from("profiles").select("user_id, display_name").eq("role", "repartidor");
    setProfiles(data ?? []);
  }, [supabase]);

  const loadUbicaciones = useCallback(async () => {
    const { data, error: err } = await supabase
      .from("repartidor_ubicaciones")
      .select("user_id, lat, lng, precision_m, en_turno, updated_at");
    if (err) {
      setFail(err.message);
      return;
    }
    setUbicaciones((data as Ubicacion[]) ?? []);
  }, [supabase]);

  const loadEntregas = useCallback(async () => {
    const [assigned, unassigned] = await Promise.all([
      supabase
        .from("pedidos")
        .select("id, codigo, estado, tipo, reparto_modo, repartidor_id, direccion, referencia, lat, lng, total_estimado, created_at")
        .not("repartidor_id", "is", null)
        .in("estado", ["listo", "en_camino"])
        .order("created_at", { ascending: true })
        .limit(100),
      supabase
        .from("pedidos")
        .select("id, codigo, estado, tipo, reparto_modo, repartidor_id, direccion, referencia, lat, lng, total_estimado, created_at")
        .eq("tipo", "delivery")
        .is("repartidor_id", null)
        .not("pagado_at", "is", null)
        .in("estado", ["pagado", "en_preparacion", "listo"])
        .order("created_at", { ascending: true })
        .limit(100),
    ]);
    let assignedRows = assigned.data;
    let unassignedRows = unassigned.data;
    if (assigned.error || unassigned.error) {
      const [assignedLegacy, unassignedLegacy] = await Promise.all([
        supabase
          .from("pedidos")
          .select("id, codigo, estado, tipo, repartidor_id, direccion, referencia, lat, lng, total_estimado, created_at")
          .not("repartidor_id", "is", null)
          .in("estado", ["listo", "en_camino"])
          .order("created_at", { ascending: true })
          .limit(100),
        supabase
          .from("pedidos")
          .select("id, codigo, estado, tipo, repartidor_id, direccion, referencia, lat, lng, total_estimado, created_at")
          .eq("tipo", "delivery")
          .is("repartidor_id", null)
          .not("pagado_at", "is", null)
          .in("estado", ["pagado", "en_preparacion", "listo"])
          .order("created_at", { ascending: true })
          .limit(100),
      ]);
      const legacyError = assignedLegacy.error || unassignedLegacy.error;
      if (legacyError) {
        setFail(legacyError.message);
        return;
      }
      assignedRows = assignedLegacy.data as typeof assignedRows;
      unassignedRows = unassignedLegacy.data as typeof unassignedRows;
    }
    setFail("");
    setEntregas([...((assignedRows as Entrega[]) ?? []), ...((unassignedRows as Entrega[]) ?? [])]);
  }, [supabase]);

  useEffect(() => {
    let cancelled = false;
    setFail("");
    void Promise.all([loadProfiles(), loadUbicaciones(), loadEntregas()]).then(() => {
      if (!cancelled) setLoading(false);
    });
    let entregasTimer: number | undefined;
    const scheduleEntregas = () => {
      window.clearTimeout(entregasTimer);
      entregasTimer = window.setTimeout(() => void loadEntregas(), 350);
    };
    const poll = window.setInterval(() => {
      if (!document.hidden) {
        void loadUbicaciones();
        void loadEntregas();
      }
    }, POLL_MS);
    const tick = window.setInterval(() => {
      if (!document.hidden) setNow(Date.now());
    }, TICK_MS);
    const onVis = () => {
      if (!document.hidden) {
        void loadUbicaciones();
        void loadEntregas();
      }
    };
    document.addEventListener("visibilitychange", onVis);

    const channel = supabase
      .channel("gm-reparto")
      .on("postgres_changes", { event: "*", schema: "public", table: "repartidor_ubicaciones" }, (payload) => {
        if (payload.eventType === "DELETE") {
          const old = payload.old as { user_id?: string };
          if (old.user_id) setUbicaciones((prev) => prev.filter((u) => u.user_id !== old.user_id));
          return;
        }
        const row = payload.new as Ubicacion;
        setUbicaciones((prev) => [row, ...prev.filter((u) => u.user_id !== row.user_id)]);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "pedidos" }, scheduleEntregas)
      .subscribe();

    return () => {
      cancelled = true;
      window.clearTimeout(entregasTimer);
      window.clearInterval(poll);
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", onVis);
      void supabase.removeChannel(channel);
    };
  }, [supabase, loadProfiles, loadUbicaciones, loadEntregas]);

  const nameOf = useCallback(
    (userId: string | null) => profiles.find((p) => p.user_id === userId)?.display_name || "Repartidor",
    [profiles],
  );

  const drivers = useMemo(() => {
    return profiles
      .map((pr) => {
        const u = ubicaciones.find((x) => x.user_id === pr.user_id) ?? null;
        const status: DriverStatus = u ? driverStatus(u, now) : "fuera_de_turno";
        const pedidos = entregas.filter((e) => e.repartidor_id === pr.user_id);
        return { ...pr, ubicacion: u, status, pedidos };
      })
      .sort(
        (a, b) =>
          STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
          (a.display_name || "").localeCompare(b.display_name || ""),
      );
  }, [profiles, ubicaciones, entregas, now]);

  const markers: MapMarker[] = useMemo(() => {
    const couriers = ubicaciones
      .filter((u) => u.en_turno && isValidLatLng(u))
      .map((u) => ({
        id: `rep-${u.user_id}`,
        lat: u.lat,
        lng: u.lng,
        variant: "repartidor" as const,
        title: nameOf(u.user_id),
      }));
    const destinos = entregas
      .filter((e) => e.repartidor_id && hasDestinoPin(e))
      .map((e) => ({
        id: `ped-${e.id}`,
        lat: e.lat as number,
        lng: e.lng as number,
        variant: "destino" as const,
        title: `${e.codigo} · ${nameOf(e.repartidor_id)}`,
      }));
    return [...couriers, ...destinos];
  }, [ubicaciones, entregas, nameOf]);

  const enTurno = drivers.filter((d) => d.status !== "fuera_de_turno").length;
  const sinSenal = drivers.filter((d) => d.status === "sin_senal").length;
  const enCurso = entregas.filter((e) => e.repartidor_id).length;
  const sinAsignar = entregas.filter((e) => !e.repartidor_id).length;

  async function asignar(pedidoId: string, repartidorId: string | null) {
    setAssigningId(pedidoId);
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) {
      setFail("Sesión expirada. Volvé a entrar.");
      setAssigningId(null);
      return;
    }
    try {
      const res = await fetch("/api/pos/repartidores", {
        method: "PATCH",
        headers: cajaAuthHeaders(token, true),
        body: JSON.stringify({ pedido_id: pedidoId, repartidor_id: repartidorId }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !json?.ok) setFail(json?.error || "No pudimos asignar el repartidor");
      else await loadEntregas();
    } catch {
      setFail("Sin conexión al asignar el repartidor");
    }
    setAssigningId(null);
  }

  const refreshAll = useCallback(async () => {
    setRefreshing(true);
    setFail("");
    await Promise.all([loadProfiles(), loadUbicaciones(), loadEntregas()]);
    setNow(Date.now());
    setRefreshing(false);
  }, [loadProfiles, loadUbicaciones, loadEntregas]);

  if (loading) {
    return <GmRepartoSkeleton />;
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col gap-3 overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5 text-[13px] text-white/50">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
          <span>
            <span className="font-display text-xl tabular-nums text-white">{enTurno}</span>
            <span className="ml-1.5">en turno</span>
          </span>
          <span>
            <span className="font-display text-xl tabular-nums text-white">{enCurso}</span>
            <span className="ml-1.5">entregas en curso</span>
          </span>
          {sinSenal > 0 && <span className="text-[var(--color-orange)]">{sinSenal} sin señal</span>}
          {sinAsignar > 0 && <span className="text-white/60">{sinAsignar} sin repartidor</span>}
        </div>
        <StaffIconButton label="Recargar reparto" disabled={refreshing} onClick={() => void refreshAll()}>
          <CariIcon name="refresh" size={16} className={refreshing ? "animate-spin" : undefined} />
        </StaffIconButton>
      </header>

      {fail && (
        <p className="shrink-0 border border-red-400/30 bg-red-500/10 px-3 py-2 text-[13px] text-red-200" role="alert">
          {fail}{" "}
          <button type="button" onClick={() => void refreshAll()} className="font-semibold text-white underline underline-offset-4">
            Reintentar
          </button>
        </p>
      )}

      <div className="cari-scroll-ghost grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto overscroll-contain pr-1 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden">
        <div className="shrink-0 lg:flex lg:h-full lg:min-h-0 lg:shrink lg:flex-col">
          <LiveMap
            markers={markers}
            label="Mapa de repartidores y entregas en vivo"
            className="h-[320px] sm:h-[380px] lg:h-full lg:min-h-0 lg:flex-1"
          />
        </div>

        <div className="cari-scroll-ghost min-w-0 space-y-2 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:pr-1">
          <h2 className="font-display text-[13px] uppercase tracking-tight text-white">Repartidores</h2>
          {drivers.length === 0 ? (
            <EmptyState
              icon="info"
              title="Sin repartidores"
              description={`Creá una cuenta con el rol ${ROLE_LABELS.repartidor} en Equipo.`}
            />
          ) : (
            <ul className="space-y-2">
              {drivers.map((d) => {
                const copy = STATUS_COPY[d.status];
                const ageMs = d.ubicacion ? locationAgeMs(d.ubicacion.updated_at, now) : null;
                return (
                  <li key={d.user_id}>
                    <Card className="space-y-2 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-[14px] font-semibold text-white">
                          {d.display_name || "Repartidor"}
                          {alcanceDe(d.alcance_reparto) === "externo" ? " · externo" : ""}
                        </p>
                        <Badge tone={copy.tone}>{copy.label}</Badge>
                      </div>
                      <p className="flex items-center gap-1 text-[11px] tabular-nums text-white/40">
                        <CariIcon name="clock" size={12} />
                        {ageMs != null ? `Última ubicación ${formatHace(ageMs)}` : "Sin ubicación todavía"}
                        {d.ubicacion?.precision_m != null && d.status === "en_linea" && (
                          <span className="ml-1">· ±{Math.round(d.ubicacion.precision_m)} m</span>
                        )}
                      </p>
                      {d.pedidos.length === 0 ? (
                        <p className="text-[12px] text-white/35">Sin entregas asignadas.</p>
                      ) : (
                        <ul className="divide-y divide-white/[0.06] border-t border-white/10">
                          {d.pedidos.map((p) => (
                            <li key={p.id} className="flex items-center justify-between gap-2 py-2 text-[12px]">
                              <div className="min-w-0">
                                <p className="font-semibold text-white/85">
                                  {p.codigo} · {ESTADO_LABELS[p.estado]}
                                </p>
                                <p className="truncate text-white/45">{p.direccion || "Sin dirección"}</p>
                              </div>
                              <span className="flex shrink-0 items-center gap-2">
                                {onOpenPedido && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenPedido(p.codigo)}
                                    className="text-white/70 underline underline-offset-4 hover:text-white"
                                  >
                                    Abrir
                                  </button>
                                )}
                                {hasDestinoPin(p) && (
                                  <a
                                    href={mapsDirectionsUrl({ lat: p.lat as number, lng: p.lng as number })}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-sky-300 underline underline-offset-4 hover:opacity-70"
                                  >
                                    Pin
                                  </a>
                                )}
                              </span>
                            </li>
                          ))}
                        <li className="py-2">
                          <MenuSelect
                            label={`Reasignar entregas de ${d.display_name || "repartidor"}`}
                            value=""
                            disabled={assigningId != null}
                            onChange={(pedidoId) => {
                              if (pedidoId) void asignar(pedidoId, d.user_id);
                            }}
                            options={[
                              { value: "", label: "Reasignar un pedido a esta cuenta" },
                              ...entregas
                                .filter(
                                  (e) =>
                                    e.repartidor_id &&
                                    e.repartidor_id !== d.user_id &&
                                    (e.reparto_modo === "externo" ? "externo" : "local") === alcanceDe(d.alcance_reparto),
                                )
                                .map((e) => ({ value: e.id, label: e.codigo })),
                            ]}
                          />
                        </li>
                        </ul>
                      )}
                    </Card>
                  </li>
                );
              })}
            </ul>
          )}

          {sinAsignar > 0 && (
            <div className="space-y-2 pt-2">
              <h2 className="font-display text-[13px] uppercase tracking-tight text-white">Sin repartidor</h2>
              <ul className="divide-y divide-white/[0.06] border border-white/10">
                {entregas
                  .filter((e) => !e.repartidor_id)
                  .map((p) => (
                    <li key={p.id} className="space-y-2 px-3 py-2 text-[12px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-white/80">
                          {p.codigo}
                          {p.reparto_modo === "externo" ? " · externo" : ""}
                        </span>
                        <span className="truncate text-white/45">
                          {p.reparto_modo === "externo" && p.estado !== "listo"
                            ? "Sin motorizado"
                            : p.direccion || "Sin dirección"}
                        </span>
                        <Badge tone="orange">{ESTADO_LABELS[p.estado]}</Badge>
                      </div>
                      <div className="flex items-center gap-2">
                        <MenuSelect
                          label={`Asignar repartidor a ${p.codigo}`}
                          value=""
                          disabled={assigningId === p.id || profiles.length === 0}
                          onChange={(id) => {
                            if (id) void asignar(p.id, id);
                          }}
                          className="min-w-0 flex-1"
                          options={[
                            { value: "", label: "Asignar repartidor" },
                            ...profiles
                              .filter((r) => alcanceDe(r.alcance_reparto) === (p.reparto_modo === "externo" ? "externo" : "local"))
                              .map((r) => ({
                                value: r.user_id,
                                label: `${r.display_name || "Repartidor"}${alcanceDe(r.alcance_reparto) === "externo" ? " · externo" : ""}`,
                              })),
                          ]}
                        />
                        {onOpenPedido && (
                          <button
                            type="button"
                            onClick={() => onOpenPedido(p.codigo)}
                            className="min-h-11 px-2 text-white/70 underline underline-offset-4"
                          >
                            Abrir
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
