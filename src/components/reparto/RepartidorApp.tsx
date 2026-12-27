import { useCallback, useEffect, useState } from "react";
import type { Database } from "../../lib/supabase/client";
import { StaffAuthGate, type StaffSession } from "../staff/StaffAuthGate";
import { CariIcon, StaffHeader, StaffIconButton, type StaffNavEntry } from "../staff/StaffHeader";
import { Badge, Card, EmptyState, Spinner } from "../gm/ui";
import { ConfirmDialog, type ConfirmRequest } from "../gm/ConfirmDialog";
import { ROLE_LABELS, ROUTE_LABELS, routesForRole } from "../../lib/roles";
import type { PedidoEstado } from "../../lib/orders";
import { formatPrice } from "../../data/menu";
import { formatVes, resolveBsTotal } from "../../lib/money";
import { useUsdVesRate } from "../../lib/useUsdVesRate";
import { useBrand } from "../../lib/useBrand";
import { RepartoListSkeleton } from "../ui/Skeletons";
import {
  isValidLatLng,
  mapsDirectionsUrl,
  mapsSearchUrl,
  wazeSearchUrl,
  wazeUrl,
} from "../../lib/geo";
import {
  ACTIVE_REPARTO_ESTADOS,
  COBRO_ENTREGA_LABELS,
  COBRO_ENTREGA_METODOS,
  MAX_PEDIDOS_POR_REPARTIDOR,
  entregaRequiereCobro,
  formatHace,
  type CobroEntregaMetodo,
} from "../../lib/reparto";
import { useGpsSharing, type GpsStatus } from "./useGpsSharing";

type PedidoPatch = Database["public"]["Tables"]["pedidos"]["Update"];

type RepartoPedido = {
  id: string;
  codigo: string;
  estado: PedidoEstado;
  tipo: string | null;
  nombre_cliente: string | null;
  telefono: string | null;
  direccion: string | null;
  referencia: string | null;
  notas: string | null;
  lat: number | null;
  lng: number | null;
  items_json: unknown;
  total_estimado: number;
  total_bs: number | null;
  tasa_usd_ves: number | null;
  metodo_pago: string | null;
  pagado_at: string | null;
  en_camino_at: string | null;
  entregado_at: string | null;
  reparto_modo?: string | null;
};

const SELECT_COLUMNS =
  "id, codigo, estado, tipo, nombre_cliente, telefono, direccion, referencia, notas, lat, lng, items_json, total_estimado, total_bs, tasa_usd_ves, metodo_pago, pagado_at, en_camino_at, entregado_at, reparto_modo";
const SELECT_COLUMNS_LEGACY =
  "id, codigo, estado, tipo, nombre_cliente, telefono, direccion, referencia, notas, lat, lng, items_json, total_estimado, total_bs, tasa_usd_ves, metodo_pago, pagado_at, en_camino_at, entregado_at";

const POLL_MS = 20_000;

/** Ready delivery nobody has taken yet. No phone or customer name until it is claimed. */
type Disponible = {
  id: string;
  codigo: string;
  direccion: string | null;
  referencia: string | null;
  lat: number | null;
  lng: number | null;
  total_estimado?: number;
  items: number;
  created_at: string;
  envio_cliente?: boolean;
};

const primaryBtn =
  "inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-[var(--radius-cta)] bg-[var(--color-orange)] px-4 text-[15px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]";
const ghostBtn =
  "inline-flex min-h-11 flex-1 items-center justify-center gap-2 border border-white/12 px-3 text-[13px] font-semibold text-white/75 transition hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]";
const outlineBlockBtn = `${ghostBtn.replace("flex-1", "w-full")} min-h-12`;

const SCREEN_HINTS: Partial<Record<string, string>> = {
  "/gm": "Menú, precios, ventas y equipo",
  "/pos": "Tomar pedidos y cobrar",
  "/salon": "Plano de mesas y rondas",
  "/cocina": "Tablero de preparación",
};

const GPS_COPY: Record<GpsStatus, { tone: "ok" | "warn" | "muted"; text: string }> = {
  buscando: { tone: "muted", text: "Buscando señal GPS…" },
  activo: { tone: "ok", text: "GPS activo" },
  sin_permiso: {
    tone: "warn",
    text: "Permiso de ubicación denegado. Activalo en los ajustes del navegador y reiniciá el turno.",
  },
  sin_senal: { tone: "warn", text: "Sin señal GPS. Movete a un lugar abierto." },
  sin_soporte: { tone: "warn", text: "Este navegador no comparte GPS. Usá Chrome (Android) o Safari (iPhone)." },
  error: { tone: "warn", text: "No pudimos leer tu ubicación." },
};

function isIosDevice(): boolean {
  return typeof navigator !== "undefined" && /iPhone|iPad|iPod/.test(navigator.userAgent);
}

function waNumber(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (/^0\d{10}$/.test(digits)) return `58${digits.slice(1)}`;
  return digits;
}

function itemCount(items: unknown): number {
  if (!Array.isArray(items)) return 0;
  return items.reduce((n: number, l: { qty?: number }) => n + (l.qty || 0), 0);
}

function readCurrentFix(): Promise<{ lat: number; lng: number; accuracy: number; heading: number | null }> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(Object.assign(new Error("sin_soporte"), { code: 0 }));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        if (!isValidLatLng({ lat, lng })) {
          reject(Object.assign(new Error("fix_invalido"), { code: 2 }));
          return;
        }
        resolve({
          lat,
          lng,
          accuracy: pos.coords.accuracy,
          heading:
            pos.coords.heading != null && Number.isFinite(pos.coords.heading)
              ? ((pos.coords.heading % 360) + 360) % 360
              : null,
        });
      },
      (err) => reject(err),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  });
}

export function RepartidorApp({ session }: { session?: StaffSession } = {}) {
  if (session) return <RepartidorDesk session={session} />;
  return <StaffAuthGate route="/reparto">{(s) => <RepartidorDesk session={s} />}</StaffAuthGate>;
}

function RepartidorDesk({ session }: { session: StaffSession }) {
  const { supabase, user, role, displayName, logout } = session;
  const usdVes = useUsdVesRate();
  const brand = useBrand();
  const [pedidos, setPedidos] = useState<RepartoPedido[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [enTurno, setEnTurno] = useState(false);
  const [turnoBusy, setTurnoBusy] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cobroId, setCobroId] = useState<string | null>(null);
  const [cobroMetodo, setCobroMetodo] = useState<CobroEntregaMetodo | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [isIOS, setIsIOS] = useState(false);
  const [disponibles, setDisponibles] = useState<Disponible[]>([]);
  const [tomandoId, setTomandoId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

  const gps = useGpsSharing(supabase, user.id, enTurno);

  useEffect(() => {
    setIsIOS(isIosDevice());
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (!document.hidden) setNow(Date.now());
    }, 10_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void supabase
      .from("repartidor_ubicaciones")
      .select("en_turno")
      .eq("user_id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled) setEnTurno(Boolean(data?.en_turno));
      });
    return () => {
      cancelled = true;
    };
  }, [supabase, user.id]);

  const showNotice = useCallback((tone: "ok" | "error", text: string) => {
    setNotice({ tone, text });
    if (tone === "ok") {
      window.setTimeout(() => setNotice((n) => (n?.text === text ? null : n)), 4000);
    }
  }, []);

  const fetchPedidos = useCallback(async () => {
    let { data, error } = await supabase
      .from("pedidos")
      .select(SELECT_COLUMNS)
      .eq("repartidor_id", user.id)
      .in("estado", ["listo", "en_camino", "entregado"])
      .order("created_at", { ascending: false })
      .limit(60);
    if (error) {
      const fallback = await supabase
        .from("pedidos")
        .select(SELECT_COLUMNS_LEGACY)
        .eq("repartidor_id", user.id)
        .in("estado", ["listo", "en_camino", "entregado"])
        .order("created_at", { ascending: false })
        .limit(60);
      data = fallback.data as typeof data;
      error = fallback.error;
    }
    setLoading(false);
    if (error) {
      setLoadError("Reintentá en unos segundos.");
      return;
    }
    setLoadError("");
    setPedidos((data as RepartoPedido[]) ?? []);
  }, [supabase, user.id]);

  useEffect(() => {
    void fetchPedidos();
    let timer: number | undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void fetchPedidos(), 350);
    };
    const poll = window.setInterval(() => {
      if (!document.hidden) void fetchPedidos();
    }, POLL_MS);
    const onVis = () => {
      if (!document.hidden) void fetchPedidos();
    };
    document.addEventListener("visibilitychange", onVis);
    // RLS already limits the stream to this courier's orders.
    const channel = supabase
      .channel(`reparto-${user.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "pedidos" }, schedule)
      .subscribe();
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(poll);
      document.removeEventListener("visibilitychange", onVis);
      void supabase.removeChannel(channel);
    };
  }, [supabase, user.id, fetchPedidos]);

  const fetchDisponibles = useCallback(async () => {
    const { data: sess } = await supabase.auth.getSession();
    const token = sess.session?.access_token;
    if (!token) return;
    try {
      const res = await fetch("/api/reparto/disponibles", { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (res.ok && data.ok) setDisponibles(data.disponibles as Disponible[]);
    } catch {
      /* red caída: se reintenta en el próximo ciclo */
    }
  }, [supabase]);

  useEffect(() => {
    if (!enTurno) {
      setDisponibles([]);
      return;
    }
    void fetchDisponibles();
    const timer = window.setInterval(() => {
      if (!document.hidden) void fetchDisponibles();
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [enTurno, fetchDisponibles]);

  async function tomarPedido(d: Disponible) {
    setTomandoId(d.id);
    const { data: sess } = await supabase.auth.getSession();
    const token = sess.session?.access_token;
    let data: { ok: boolean; error?: string } | null = null;
    try {
      const res = await fetch("/api/reparto/tomar", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` },
        body: JSON.stringify({ pedido_id: d.id }),
      });
      data = await res.json();
    } catch {
      data = { ok: false, error: "Error de red. Reintentá." };
    }
    setTomandoId(null);
    if (!data?.ok) {
      showNotice("error", data?.error || "No pudimos tomar el pedido");
      void fetchDisponibles();
      return;
    }
    showNotice("ok", `${d.codigo} es tuyo. Ya lo podés ver en "Por entregar".`);
    setDisponibles((prev) => prev.filter((x) => x.id !== d.id));
    void fetchPedidos();
    void fetchDisponibles();
  }

  async function closeTurno() {
    setTurnoBusy(true);
    const { error } = await supabase
      .from("repartidor_ubicaciones")
      .update({ en_turno: false })
      .eq("user_id", user.id);
    setTurnoBusy(false);
    if (error) {
      showNotice("error", "No pudimos cerrar el turno. Reintentá.");
      throw new Error("confirm-failed");
    }
    setEnTurno(false);
    showNotice("ok", "Turno cerrado. Ya no compartimos tu ubicación.");
  }

  async function startTurno() {
    setTurnoBusy(true);
    try {
      const { data: existing, error: readErr } = await supabase
        .from("repartidor_ubicaciones")
        .select("user_id")
        .eq("user_id", user.id)
        .maybeSingle();
      if (readErr) {
        showNotice("error", "No pudimos iniciar el turno. Reintentá.");
        return;
      }
      if (existing) {
        const { error } = await supabase
          .from("repartidor_ubicaciones")
          .update({ en_turno: true })
          .eq("user_id", user.id);
        if (error) {
          showNotice("error", "No pudimos iniciar el turno. Reintentá.");
          return;
        }
      } else {
        let fix: { lat: number; lng: number; accuracy: number; heading: number | null };
        try {
          fix = await readCurrentFix();
        } catch (err) {
          const code = typeof err === "object" && err && "code" in err ? Number((err as { code: number }).code) : 0;
          if (code === 1) {
            showNotice("error", "Necesitamos tu ubicación para abrir el turno. Activá el permiso de GPS.");
          } else if (code === 0) {
            showNotice("error", "Este navegador no comparte GPS. Usá Chrome o Safari.");
          } else {
            showNotice("error", "No pudimos leer tu ubicación. Probá de nuevo en un lugar abierto.");
          }
          return;
        }
        const { error } = await supabase.from("repartidor_ubicaciones").upsert(
          {
            user_id: user.id,
            lat: fix.lat,
            lng: fix.lng,
            precision_m: Math.min(Math.max(fix.accuracy, 0), 100_000),
            heading: fix.heading,
            en_turno: true,
          },
          { onConflict: "user_id" },
        );
        if (error) {
          showNotice("error", "No pudimos iniciar el turno. Reintentá.");
          return;
        }
      }
      setEnTurno(true);
      showNotice("ok", "Turno iniciado. Ya podés ver y tomar pedidos listos.");
    } finally {
      setTurnoBusy(false);
    }
  }

  function toggleTurno() {
    if (enTurno) {
      const activosAhora = pedidos.filter((p) => ACTIVE_REPARTO_ESTADOS.includes(p.estado));
      if (activosAhora.length > 0) {
        setConfirmReq({
          title: "Cerrar turno",
          message: `Tenés ${activosAhora.length} ${activosAhora.length === 1 ? "entrega activa" : "entregas activas"}. Si cerrás el turno, dejamos de compartir tu ubicación.`,
          confirmLabel: "Cerrar turno",
          danger: true,
          onConfirm: () => closeTurno(),
        });
        return;
      }
      void closeTurno().catch(() => undefined);
      return;
    }
    void startTurno();
  }

  async function patchPedido(p: RepartoPedido, patch: PedidoPatch, okText: string): Promise<boolean> {
    setBusyId(p.id);
    const { data, error } = await supabase.from("pedidos").update(patch).eq("id", p.id).select("id");
    setBusyId(null);
    if (error || !data?.length) {
      showNotice("error", `No pudimos actualizar ${p.codigo}. Reintentá.`);
      return false;
    }
    setPedidos((prev) => prev.map((x) => (x.id === p.id ? ({ ...x, ...patch } as RepartoPedido) : x)));
    showNotice("ok", okText);
    return true;
  }

  async function salirEnCamino(p: RepartoPedido) {
    await patchPedido(p, { estado: "en_camino" }, `${p.codigo} en camino`);
  }

  async function entregar(p: RepartoPedido) {
    const needsCobro = p.reparto_modo !== "externo" && entregaRequiereCobro(p.estado, p.pagado_at);
    if (needsCobro && !cobroMetodo) {
      showNotice("error", "Elegí cómo cobraste el pedido");
      return;
    }
    const patch: PedidoPatch = needsCobro
      ? { estado: "entregado", metodo_pago: cobroMetodo }
      : { estado: "entregado" };
    const ok = await patchPedido(p, patch, `${p.codigo} entregado`);
    if (ok) {
      setCobroId(null);
      setCobroMetodo(null);
    }
  }

  const activos = pedidos
    .filter((p) => ACTIVE_REPARTO_ESTADOS.includes(p.estado))
    .sort((a, b) => (a.estado === b.estado ? 0 : a.estado === "en_camino" ? -1 : 1));
  const entregados = pedidos.filter((p) => p.estado === "entregado").slice(0, 8);
  const gpsCopy = GPS_COPY[gps.status];

  const otherScreens = routesForRole(role).filter((r) => r !== "/reparto");
  const navEntries: StaffNavEntry[] = otherScreens.length
    ? [
        {
          kind: "group",
          id: "pantallas",
          label: "Pantallas",
          items: otherScreens.map((route) => ({
            id: route,
            label: ROUTE_LABELS[route],
            description: SCREEN_HINTS[route],
            href: route,
          })),
        },
      ]
    : [];

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-[var(--color-bg)] text-white">
      <StaffHeader
        homeHref="/reparto"
        eyebrow="Reparto"
        nav={navEntries}
        user={{ email: user.email ?? "", name: displayName, roleLabel: ROLE_LABELS[role] }}
        actions={
          <div className="flex items-center gap-1">
            <StaffIconButton
              label="Actualizar entregas"
              onClick={() => {
                void fetchPedidos();
                if (enTurno) void fetchDisponibles();
              }}
            >
              <CariIcon name="refresh" size={16} />
            </StaffIconButton>
            <StaffIconButton label="Salir" onClick={() => void logout()}>
              <CariIcon name="logout" size={17} />
            </StaffIconButton>
          </div>
        }
      />

      <div className="cari-scroll-ghost mx-auto flex min-h-0 w-full max-w-xl flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-4 pt-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <h1 className="sr-only">Mis entregas, {activos.length} activas</h1>

        {notice && (
          <p
            role="status"
            className={`border px-3 py-2 text-[13px] ${
              notice.tone === "ok"
                ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-100"
                : "border-red-400/40 bg-red-500/10 text-red-200"
            }`}
          >
            {notice.text}
          </p>
        )}

        <Card className="space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] uppercase tracking-[0.16em] text-white/40">Turno</p>
              <p className="font-display text-xl uppercase leading-none">
                {enTurno ? "En turno" : "Fuera de turno"}
              </p>
            </div>
            <Badge
              tone={
                !enTurno
                  ? "neutral"
                  : gps.status === "activo"
                    ? "green"
                    : gps.status === "buscando"
                      ? "orange"
                      : "red"
              }
            >
              {!enTurno
                ? "Sin GPS"
                : gps.status === "activo"
                  ? "Compartiendo GPS"
                  : gps.status === "buscando"
                    ? "Buscando GPS"
                    : gps.status === "sin_permiso"
                      ? "Sin permiso GPS"
                      : "GPS sin señal"}
            </Badge>
          </div>

          <button
            type="button"
            onClick={() => toggleTurno()}
            disabled={turnoBusy}
            className={enTurno ? outlineBlockBtn : primaryBtn}
          >
            {turnoBusy ? <Spinner /> : null}
            {enTurno ? "Terminar turno" : "Iniciar turno"}
          </button>

          {enTurno && (
            <div className="space-y-1.5 border-t border-white/10 pt-3 text-[13px]">
              <p className={gpsCopy.tone === "ok" ? "text-emerald-200" : gpsCopy.tone === "warn" ? "text-amber-200" : "text-white/55"}>
                {gpsCopy.text}
                {gps.status === "activo" && gps.fix && ` · precisión ${Math.round(gps.fix.accuracy)} m`}
              </p>
              {gps.sentAt && <p className="text-[12px] text-white/40">Última ubicación enviada {formatHace(now - gps.sentAt)}</p>}
              {gps.sendError && <p className="text-[12px] text-red-300">No se envía la ubicación. Reintentá.</p>}
              {isIOS && (
                <p className="text-[12px] leading-relaxed text-amber-200/90">
                  En iPhone dejá esta pantalla abierta y el celular encendido. Si se bloquea, el GPS se pausa.
                </p>
              )}
            </div>
          )}
        </Card>

        {loadError && (
          <p className="border border-red-400/40 bg-red-500/10 px-3 py-2 text-[13px] text-red-200" role="alert">
            No pudimos cargar tus entregas: {loadError}
          </p>
        )}

        {enTurno && disponibles.length > 0 && (
          <section aria-label="Pedidos disponibles" className="space-y-3">
            <div className="flex items-baseline justify-between">
              <h2 className="font-display text-[15px] uppercase tracking-tight">Disponibles</h2>
              <Badge tone="blue">{disponibles.length}</Badge>
            </div>
            <ul className="space-y-3">
              {disponibles.map((d) => {
                const pin = isValidLatLng({ lat: d.lat ?? undefined, lng: d.lng ?? undefined });
                const busy = tomandoId === d.id;
                const bloqueado = activos.length >= MAX_PEDIDOS_POR_REPARTIDOR;
                return (
                  <li key={d.id}>
                    <Card className="space-y-3 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-display text-lg uppercase leading-none">{d.codigo}</p>
                          <p className="mt-1 line-clamp-2 text-[14px] leading-snug text-white/90">
                            {d.direccion || d.referencia || "Dirección al tomar el pedido"}
                          </p>
                          {d.direccion && d.referencia && <p className="mt-0.5 text-[12px] text-white/50">Ref: {d.referencia}</p>}
                          {d.envio_cliente && (
                            <p className="mt-0.5 text-[12px] text-white/50">El envío lo paga el cliente</p>
                          )}
                        </div>
                        <Badge tone="neutral">{d.items === 1 ? "1 ítem" : `${d.items} ítems`}</Badge>
                      </div>
                      {pin && (
                        <div className="flex gap-2">
                          <a href={mapsDirectionsUrl({ lat: d.lat as number, lng: d.lng as number })} target="_blank" rel="noopener noreferrer" className={ghostBtn}>
                            <CariIcon name="pin" size={14} />
                            Mapa
                          </a>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => void tomarPedido(d)}
                        disabled={busy || bloqueado || tomandoId !== null}
                        className={primaryBtn}
                      >
                        {busy ? "Tomando…" : bloqueado ? `Máximo ${MAX_PEDIDOS_POR_REPARTIDOR} entregas activas` : "Tomar pedido"}
                      </button>
                    </Card>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <section aria-label="Entregas activas" className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 className="font-display text-[15px] uppercase tracking-tight">Por entregar</h2>
            <Badge tone="orange">{activos.length}</Badge>
          </div>

          {loading ? (
            <RepartoListSkeleton />
          ) : activos.length === 0 ? (
            <EmptyState
              icon="clock"
              title="Sin entregas por ahora"
              description="Cuando caja o GM te asignen un pedido, o tomes uno listo, aparece acá."
            />
          ) : (
            <ul className="space-y-3">
              {activos.map((p) => {
                const usd = p.total_estimado;
                const bs = resolveBsTotal(usd, usdVes, p.total_bs);
                const needsCobro = p.reparto_modo !== "externo" && entregaRequiereCobro(p.estado, p.pagado_at);
                const pin = isValidLatLng({ lat: p.lat ?? undefined, lng: p.lng ?? undefined });
                const busy = busyId === p.id;
                const citySuffix = [brand.ciudad, brand.estado, "Venezuela"].filter(Boolean).join(", ");
                const address = [p.direccion, citySuffix].filter(Boolean).join(", ");
                const telDigits = p.telefono ? waNumber(p.telefono) : null;
                const open = cobroId === p.id;
                return (
                  <li key={p.id}>
                    <Card className="space-y-3 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-display text-lg uppercase leading-none">{p.codigo}</p>
                          <p className="mt-1 text-[14px] text-white/85">{p.nombre_cliente || "Cliente"}</p>
                        </div>
                        <Badge tone={p.estado === "en_camino" ? "blue" : "green"}>
                          {p.estado === "en_camino" ? "En camino" : "Listo para salir"}
                        </Badge>
                      </div>

                      <div className="space-y-1">
                        <p className="text-[14px] leading-snug text-white">{p.direccion || "Sin dirección escrita"}</p>
                        {p.referencia && <p className="text-[13px] text-white/60">Ref: {p.referencia}</p>}
                        {p.notas && <p className="text-[13px] text-amber-200/80">Nota: {p.notas}</p>}
                        <p className="text-[12px] text-white/40">
                          {pin ? "Pin marcado por el cliente" : "Sin pin: usá la búsqueda por dirección"} ·{" "}
                          {itemCount(p.items_json) === 1 ? "1 ítem" : `${itemCount(p.items_json)} ítems`}
                        </p>
                      </div>

                      <div className="flex items-end justify-between gap-3 border-t border-white/10 pt-3">
                        <div>
                          <p className="font-display text-xl tabular-nums text-[var(--color-orange)]">
                            {formatPrice(usd)}
                          </p>
                          {bs != null && <p className="text-[13px] tabular-nums text-white/70">Bs {formatVes(bs)}</p>}
                        </div>
                        {needsCobro ? (
                          <Badge tone="orange">Cobrar al entregar</Badge>
                        ) : (
                          <Badge tone="green">Pagado</Badge>
                        )}
                      </div>

                      <div className={`grid gap-2 ${telDigits ? "grid-cols-3" : "grid-cols-2"}`}>
                        <a
                          href={pin ? mapsDirectionsUrl({ lat: p.lat as number, lng: p.lng as number }) : mapsSearchUrl(address)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={ghostBtn}
                        >
                          <CariIcon name="pin" size={15} /> Maps
                        </a>
                        <a
                          href={pin ? wazeUrl({ lat: p.lat as number, lng: p.lng as number }) : wazeSearchUrl(address)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={ghostBtn}
                        >
                          Waze
                        </a>
                        {telDigits && (
                          <a href={`tel:+${telDigits}`} className={ghostBtn}>
                            <CariIcon name="phone" size={15} /> Llamar
                          </a>
                        )}
                      </div>

                      {p.estado === "listo" && (
                        <button type="button" onClick={() => void salirEnCamino(p)} disabled={busy} className={primaryBtn}>
                          {busy ? <Spinner /> : null}
                          Salir en camino
                        </button>
                      )}

                      {p.estado === "en_camino" && !open && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            if (needsCobro) {
                              setCobroId(p.id);
                              setCobroMetodo(null);
                            } else {
                              void entregar(p);
                            }
                          }}
                          className={primaryBtn}
                        >
                          {busy ? <Spinner /> : null}
                          {needsCobro ? "Cobrar y marcar entregado" : "Marcar entregado"}
                        </button>
                      )}

                      {open && (
                        <div className="space-y-3 border-t border-white/10 pt-3">
                          <p className="text-[12px] uppercase tracking-[0.14em] text-white/45">¿Cómo te pagaron?</p>
                          <div className="grid grid-cols-2 gap-2">
                            {COBRO_ENTREGA_METODOS.map((m) => {
                              const selected = cobroMetodo === m;
                              return (
                                <button
                                  key={m}
                                  type="button"
                                  aria-pressed={selected}
                                  onClick={() => setCobroMetodo(m)}
                                  className={`min-h-11 border px-3 text-[13px] font-semibold transition ${
                                    selected
                                      ? "border-[var(--color-orange)] bg-[var(--color-orange)] text-black"
                                      : "border-white/12 text-white/75 hover:text-white"
                                  }`}
                                >
                                  {COBRO_ENTREGA_LABELS[m]}
                                </button>
                              );
                            })}
                          </div>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setCobroId(null);
                                setCobroMetodo(null);
                              }}
                              className={`${ghostBtn} flex-1`}
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              onClick={() => void entregar(p)}
                              disabled={busy || !cobroMetodo}
                              className={`${primaryBtn} flex-[2]`}
                            >
                              {busy ? <Spinner /> : null}
                              Confirmar entrega
                            </button>
                          </div>
                        </div>
                      )}
                    </Card>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {entregados.length > 0 && (
          <section aria-label="Entregados recientemente" className="space-y-2">
            <h2 className="text-[11px] uppercase tracking-[0.16em] text-white/40">Entregados</h2>
            <ul className="divide-y divide-white/[0.06] border border-white/10">
              {entregados.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2.5 text-[13px]">
                  <span className="font-semibold text-white/80">{p.codigo}</span>
                  <span className="text-white/45">{p.metodo_pago ? COBRO_ENTREGA_LABELS[p.metodo_pago as CobroEntregaMetodo] ?? p.metodo_pago : "Pagado"}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <ConfirmDialog request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}
