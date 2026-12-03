import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { ESTADO_LABELS, PEDIDO_ESTADOS, type PedidoEstado } from "../../lib/orders";
import { deleteStaffPedido, labelMetodoPago } from "../../lib/pos";
import { printPedidoTicket } from "../../lib/printTicket";
import { orderUsdtAmount } from "../pos/types";
import { mapsDirectionsUrl } from "../../lib/geo";
import { hasDestinoPin } from "../../lib/reparto";
import { formatVes, resolveBsTotal } from "../../lib/money";
import { Badge, Card, EmptyState, Spinner } from "./ui";
import { ConfirmDeletePedido } from "../staff/ConfirmDeletePedido";
import { ProofModal, type ProofModalData } from "../staff/ProofModal";
import { StaffIconButton } from "../staff/StaffHeader";
import { StaffTotal } from "../staff/StaffTotal";
import { CariIcon, CariMorphIcon } from "../ui/CariIcon";
import { GmPedidosSkeleton } from "../ui/Skeletons";
import { useUsdVesRate } from "../../lib/useUsdVesRate";
import { useBrand } from "../../lib/useBrand";

type PedidoRow = {
  id: string;
  codigo: string;
  items_json: unknown;
  total_estimado: number;
  total_bs: number | null;
  tasa_usd_ves: number | null;
  nombre_cliente: string | null;
  telefono: string | null;
  notas: string | null;
  tipo: string | null;
  direccion: string | null;
  estado: string;
  comprobante_url: string | null;
  comprobante_at: string | null;
  pago_referencia: string | null;
  metodo_pago?: string | null;
  metodo_pago_id?: string | null;
  tasa_usdt_ves?: number | null;
  motivo: string | null;
  repartidor_id: string | null;
  asignado_at: string | null;
  lat: number | null;
  lng: number | null;
  referencia: string | null;
  created_at: string;
};

type PedidoLine = {
  id?: string;
  title?: string;
  price?: number;
  qty?: number;
  notes?: string;
  image?: string | null;
  modificadoresLabels?: string[];
};

const ESTADO_TONE: Record<string, "neutral" | "orange" | "green" | "red" | "blue"> = {
  nuevo: "orange",
  disponible: "blue",
  no_disponible: "red",
  ajuste_pendiente: "blue",
  esperando_pago: "neutral",
  pago_en_revision: "blue",
  pagado: "green",
  en_preparacion: "blue",
  listo: "green",
  en_camino: "blue",
  entregado: "green",
  cancelado: "red",
};

/** Counter orders introduced `local`, which used to fall through to "Delivery". */
const TIPO_LABELS: Record<string, string> = {
  delivery: "Delivery",
  pickup: "Pickup",
  local: "En local",
};

/** Short labels for order-row badges; full `ESTADO_LABELS` stay in the filter sheet and toasts. */
const ESTADO_CHIP: Record<PedidoEstado, string> = {
  nuevo: "Nuevo",
  disponible: "Disponible",
  no_disponible: "No disp.",
  ajuste_pendiente: "Ajuste",
  esperando_pago: "Por pagar",
  pago_en_revision: "Comprobante",
  pagado: "Pagado",
  en_preparacion: "Cocina",
  listo: "Listo",
  en_camino: "En camino",
  entregado: "Entregado",
  cancelado: "Cancelado",
};

function caracasDate(d: string | Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Caracas",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d instanceof Date ? d : new Date(d));
}

function parseLines(pedido: PedidoRow): PedidoLine[] {
  if (!Array.isArray(pedido.items_json)) return [];
  return pedido.items_json as PedidoLine[];
}

function pedidoTotalUsd(pedido: PedidoRow): number {
  if (typeof pedido.total_estimado === "number" && Number.isFinite(pedido.total_estimado)) {
    return pedido.total_estimado;
  }
  const parsed = Number(pedido.total_estimado);
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  return parseLines(pedido).reduce((acc, l) => acc + (l.price || 0) * (l.qty || 0), 0);
}

function waNumber(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (/^58\d{10}$/.test(digits)) return digits;
  if (/^0\d{10}$/.test(digits)) return `58${digits.slice(1)}`;
  return digits;
}

function buildWaText(p: PedidoRow): string {
  const lines = parseLines(p)
    .map((l) => `• ${l.qty}× ${l.title || l.id} — ${((l.price || 0) * (l.qty || 0)).toFixed(2)}$`)
    .join("\n");
  const total = `Total: ${pedidoTotalUsd(p).toFixed(2)}$`;
  const bs = p.total_bs != null ? ` (≈ ${formatVes(p.total_bs)} Bs)` : "";
  const tipo = TIPO_LABELS[p.tipo ?? ""] ?? "Delivery";
  const extra = [
    p.tipo === "delivery" && p.direccion ? `Dirección: ${p.direccion}` : "",
    p.notas ? `Notas: ${p.notas}` : "",
    p.pago_referencia ? `Referencia: ${p.pago_referencia}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  return [`Hola ${p.nombre_cliente}, tu pedido ${p.codigo}:`, lines, `${total}${bs}`, tipo, extra].filter(Boolean).join("\n");
}

function todayCaracasEquals(fecha: string): boolean {
  return caracasDate(fecha) === caracasDate(new Date());
}

function formatPedidoWhen(iso: string): string {
  const d = new Date(iso);
  const sameDay = todayCaracasEquals(iso);
  return d.toLocaleString("es-VE", {
    timeZone: "America/Caracas",
    ...(sameDay ? {} : { day: "2-digit" as const, month: "short" as const }),
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function PedidosDesk({
  supabase,
  success,
  error,
}: {
  supabase: SupabaseClient<Database>;
  success: (msg: string) => void;
  error: (msg: string) => void;
}) {
  const [pedidos, setPedidos] = useState<PedidoRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [fail, setFail] = useState("");
  const [estadoFilter, setEstadoFilter] = useState<string>("todos");
  const [soloHoy, setSoloHoy] = useState(false);
  const [onlyPending, setOnlyPending] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [changingId, setChangingId] = useState<string | null>(null);
  const [motivoDraft, setMotivoDraft] = useState<Record<string, string>>({});
  const [filterOpen, setFilterOpen] = useState(false);
  const filterTriggerRef = useRef<HTMLButtonElement | null>(null);
  const filterDialogRef = useRef<HTMLDivElement | null>(null);
  const [soundOn, setSoundOn] = useState(() => {
    if (typeof window === "undefined") return true;
    return localStorage.getItem("cari-gm-sound") !== "0";
  });
  const soundOnRef = useRef(soundOn);
  soundOnRef.current = soundOn;
  const [signed, setSigned] = useState<Record<string, string>>({});
  const [activeProof, setActiveProof] = useState<ProofModalData | null>(null);
  const [repartidores, setRepartidores] = useState<{ user_id: string; display_name: string | null }[]>([]);
  const [metodoNames, setMetodoNames] = useState<Record<string, string>>({});
  const usdVes = useUsdVesRate();
  const brand = useBrand();
  const idsRef = useRef<Set<string>>(new Set());
  const timerRef = useRef<number | null>(null);

  const playPing = useCallback(() => {
    if (!soundOnRef.current) return;
    try {
      const ctx = new AudioContext();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = 880;
      g.gain.value = 0.04;
      o.connect(g);
      g.connect(ctx.destination);
      o.start();
      o.stop(ctx.currentTime + 0.12);
      window.setTimeout(() => void ctx.close(), 300);
    } catch {
      /* ignore */
    }
  }, []);

  const announceNew = useCallback(
    (rows: PedidoRow[]) => {
      for (const n of rows) {
        if (idsRef.current.has(n.id)) continue;
        idsRef.current.add(n.id);
        if (n.estado === "nuevo") {
          success(`Nuevo pedido ${n.codigo}`);
          playPing();
        }
      }
    },
    [success, playPing],
  );

  const fetchPedidos = useCallback(
    async (silent = false) => {
      if (!silent) setRefreshing(true);
      const { data, error: err } = await supabase
        .from("pedidos")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(250);
      setRefreshing(false);
      setLoading(false);
      if (err) {
        setFail(err.message);
        return;
      }
      setFail("");
      const fresh = (data as PedidoRow[]) || [];
      announceNew(fresh);
      setPedidos(fresh);
    },
    [supabase, announceNew],
  );

  useEffect(() => {
    let cancelled = false;
    void supabase
      .from("profiles")
      .select("user_id, display_name")
      .eq("role", "repartidor")
      .then(({ data }) => {
        if (!cancelled && data) setRepartidores(data);
      });
    supabase
      .from("metodos_pago")
      .select("id, nombre")
      .then(({ data }) => {
        if (cancelled || !data) return;
        const map: Record<string, string> = {};
        for (const m of data) map[m.id] = m.nombre;
        setMetodoNames(map);
      });
    return () => {
      cancelled = true;
    };
  }, [supabase]);

  useEffect(() => {
    void fetchPedidos();
    timerRef.current = window.setInterval(() => {
      if (!document.hidden) void fetchPedidos(true);
    }, 20_000);
    const onVis = () => {
      if (!document.hidden) void fetchPedidos(true);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [fetchPedidos]);

  useEffect(() => {
    const channel = supabase
      .channel("gm-pedidos-live")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "pedidos" },
        (payload) => {
          const row = payload.new as PedidoRow;
          if (!row) return;
          announceNew([row]);
          setPedidos((prev) => (prev.some((p) => p.id === row.id) ? prev : [row, ...prev]));
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "pedidos" },
        (payload) => {
          const row = payload.new as PedidoRow;
          if (!row) return;
          setPedidos((prev) => {
            const prevRow = prev.find((p) => p.id === row.id);
            if (
              prevRow &&
              !prevRow.comprobante_url &&
              row.comprobante_url &&
              row.estado === "pago_en_revision"
            ) {
              success(`Comprobante en ${row.codigo}`);
              playPing();
            }
            return prev.map((p) => (p.id === row.id ? { ...p, ...row } : p));
          });
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [supabase, announceNew, playPing, success]);

  useEffect(() => {
    if (!filterOpen) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFilterOpen(false);
    };
    document.addEventListener("keydown", onKey);
    requestAnimationFrame(() => {
      const selected = filterDialogRef.current?.querySelector<HTMLElement>("button[aria-current]");
      const first = filterDialogRef.current?.querySelector<HTMLElement>("ul button");
      (selected ?? first)?.focus();
    });
    return () => {
      document.removeEventListener("keydown", onKey);
      (previous ?? filterTriggerRef.current)?.focus();
    };
  }, [filterOpen]);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of pedidos) map.set(p.estado, (map.get(p.estado) || 0) + 1);
    return map;
  }, [pedidos]);

  const filtered = useMemo(() => {
    return pedidos.filter((p) => {
      if (estadoFilter !== "todos" && p.estado !== estadoFilter) return false;
      if (onlyPending && !["nuevo", "disponible", "no_disponible", "esperando_pago", "pago_en_revision", "en_preparacion", "listo", "en_camino"].includes(p.estado)) return false;
      if (soloHoy && !todayCaracasEquals(p.created_at)) return false;
      return true;
    });
  }, [pedidos, estadoFilter, soloHoy, onlyPending]);

  const totals = useMemo(() => {
    let usd = 0;
    let vef = 0;
    const count = filtered.length;
    for (const p of filtered) {
      usd += p.total_estimado ?? pedidoTotalUsd(p);
      vef += p.total_bs ?? 0;
    }
    return { usd: Math.round(usd * 100) / 100, vef: Math.round(vef * 100) / 100, count };
  }, [filtered]);

  const nuevos = counts.get("nuevo") || 0;
  const filtersActive = estadoFilter !== "todos" || soloHoy || onlyPending;
  const filterHint = [
    estadoFilter === "todos" ? null : ESTADO_CHIP[estadoFilter as PedidoEstado] ?? estadoFilter,
    soloHoy ? "hoy" : null,
    onlyPending ? "en curso" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  async function setEstado(p: PedidoRow, estado: PedidoEstado) {
    if (estado === p.estado) return;
    const needsMotivo = estado === "no_disponible" || estado === "cancelado";
    const motivo = (motivoDraft[p.id] ?? p.motivo ?? "").trim();
    if (needsMotivo && !motivo) {
      error(`Indicá un motivo para ${ESTADO_LABELS[estado]}`);
      setOpenId(p.id);
      return;
    }
    setChangingId(p.id);
    const patch: { estado: PedidoEstado; motivo?: string | null } = { estado };
    if (needsMotivo) patch.motivo = motivo;
    else if (p.motivo) patch.motivo = null;
    setPedidos((prev) => prev.map((x) => (x.id === p.id ? { ...x, ...patch } : x)));
    const { error: err } = await supabase.from("pedidos").update(patch).eq("id", p.id);
    setChangingId(null);
    if (err) {
      error(`No se pudo actualizar ${p.codigo}: ${err.message}`);
      setPedidos((prev) => prev.map((x) => (x.id === p.id ? { ...p } : x)));
      return;
    }
    success(`${p.codigo} → ${ESTADO_LABELS[estado]}`);
  }

  async function asignarRepartidor(p: PedidoRow, repartidorId: string | null) {
    setChangingId(p.id);
    const patch = {
      repartidor_id: repartidorId,
      asignado_at: repartidorId ? new Date().toISOString() : null,
    };
    const { error: err } = await supabase.from("pedidos").update(patch).eq("id", p.id);
    setChangingId(null);
    if (err) {
      error(`No se pudo asignar ${p.codigo}: ${err.message}`);
      return;
    }
    setPedidos((prev) => prev.map((x) => (x.id === p.id ? { ...x, ...patch } : x)));
    const nombre = repartidores.find((r) => r.user_id === repartidorId)?.display_name || "repartidor";
    success(repartidorId ? `${p.codigo} asignado a ${nombre}` : `${p.codigo} sin repartidor`);
  }

  async function borrar(p: PedidoRow) {
    setChangingId(p.id);
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) {
      setChangingId(null);
      error("Sesión expirada. Volvé a entrar.");
      return;
    }
    const result = await deleteStaffPedido(token, p.codigo);
    setChangingId(null);
    if (!result.ok) {
      error(`No se pudo eliminar ${p.codigo}: ${result.error}`);
      return;
    }
    setPedidos((prev) => prev.filter((x) => x.id !== p.id));
    if (openId === p.id) setOpenId(null);
    success(`${p.codigo} eliminado`);
  }

  async function openComprobante(p: PedidoRow) {
    if (!p.comprobante_url) return;
    let url = signed[p.id];
    if (!url) {
      const { data } = await supabase.storage.from("payment-proofs").createSignedUrl(p.comprobante_url, 3600);
      if (!data?.signedUrl) {
        error("No se pudo generar el enlace del comprobante");
        return;
      }
      url = data.signedUrl;
      setSigned((prev) => ({ ...prev, [p.id]: url }));
    }
    const cuentaNombre = (p.metodo_pago_id && metodoNames[p.metodo_pago_id]) || null;
    const usdtAmount = orderUsdtAmount(p.total_bs, p.tasa_usdt_ves, p.metodo_pago);
    setActiveProof({
      url,
      path: p.comprobante_url,
      codigo: p.codigo,
      cliente: p.nombre_cliente,
      totalUsd: Number(p.total_estimado),
      totalBs: p.total_bs,
      usdtAmount,
      referencia: p.pago_referencia,
      metodoPago: p.metodo_pago,
      cuentaNombre,
    });
  }

  const wa = (p: PedidoRow) =>
    `https://wa.me/${waNumber(p.telefono || "")}?text=${encodeURIComponent(buildWaText(p))}`;

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <header className="shrink-0 pb-2.5">
        <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1.5">
          <p className="min-w-0 text-[13px] text-white/65">
            <span className="font-display text-xl tabular-nums leading-none text-white">{totals.count}</span>
            <span className="ml-1.5">visibles</span>
            {nuevos > 0 && (
              <span className="ml-2 text-[var(--color-orange)]">
                {nuevos} {nuevos === 1 ? "nuevo" : "nuevos"}
              </span>
            )}
            {filterHint && <span className="ml-2 text-white/55">{filterHint}</span>}
          </p>
          <div className="flex shrink-0 items-center gap-1">
            <StaffTotal
              usdAmount={totals.usd}
              tasa={totals.vef ? usdVes : null}
              storedBs={totals.vef || null}
              usdClassName="font-display text-lg leading-none text-[var(--color-orange)] tabular-nums"
              bsClassName="mt-0.5 text-[12px] font-semibold tabular-nums text-white/70"
            />
            <StaffIconButton
              ref={filterTriggerRef}
              label={filterHint ? `Filtros: ${filterHint}` : "Filtros"}
              pressed={filtersActive}
              expanded={filterOpen}
              hasPopup="dialog"
              onClick={() => setFilterOpen(!filterOpen)}
            >
              <CariMorphIcon from="grid" to="x" active={filterOpen} size={17} />
            </StaffIconButton>
            <StaffIconButton
              label={soundOn ? "Silenciar avisos" : "Activar avisos"}
              pressed={soundOn}
              onClick={() => {
                const next = !soundOn;
                setSoundOn(next);
                localStorage.setItem("cari-gm-sound", next ? "1" : "0");
              }}
            >
              <CariMorphIcon from="volume" to="volumeOff" active={!soundOn} size={17} />
            </StaffIconButton>
            <StaffIconButton
              label="Recargar pedidos"
              disabled={refreshing}
              onClick={() => void fetchPedidos()}
            >
              <CariIcon name="refresh" size={17} className={refreshing ? "animate-spin" : undefined} />
            </StaffIconButton>
          </div>
        </div>

        {fail && (
          <div className="mt-2.5 border border-red-400/30 bg-red-500/10 px-3 py-2 text-[13px] text-red-200" role="alert">
            {fail} ·{" "}
            <button
              type="button"
              onClick={() => void fetchPedidos()}
              className="font-semibold text-white underline underline-offset-4 hover:opacity-70"
            >
              Reintentar
            </button>
          </div>
        )}
      </header>

      <div className="cari-scroll-ghost min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1">
        {loading ? (
          <GmPedidosSkeleton />
        ) : filtered.length === 0 ? (
          <div className="flex h-full min-h-[12rem] items-center justify-center">
            <EmptyState
              icon="bag"
              title="Sin pedidos"
              description={
                estadoFilter !== "todos" || soloHoy || onlyPending
                  ? "No hay pedidos con los filtros actuales."
                  : "Todavía no hay pedidos."
              }
              className="w-full max-w-md"
            />
          </div>
        ) : (
          <ul className="space-y-2">
            {filtered.map((p) => {
              const open = openId === p.id;
              const lines = parseLines(p);
              const usdTotal = pedidoTotalUsd(p);
              const bsTotal = resolveBsTotal(usdTotal, usdVes, p.total_bs);
              const isNuevo = p.estado === "nuevo";
              return (
                <li key={p.id}>
                  <Card className={`overflow-hidden ${isNuevo && !open ? "border-[var(--color-orange)]/30" : ""}`}>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3">
                      <button
                        type="button"
                        onClick={() => setOpenId(open ? null : p.id)}
                        aria-expanded={open}
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        <span className="font-display text-[15px] uppercase leading-none tracking-tight text-white">
                          {p.codigo}
                        </span>
                        <Badge tone={ESTADO_TONE[p.estado] || "neutral"}>
                          {ESTADO_CHIP[p.estado as PedidoEstado] || p.estado}
                        </Badge>
                        <span className="text-[12px] text-white/40">{TIPO_LABELS[p.tipo ?? ""] ?? "Delivery"}</span>
                      </button>
                      <span className="inline-flex items-center gap-1 text-[12px] tabular-nums text-white/40">
                        <CariIcon name="clock" size={13} />
                        {formatPedidoWhen(p.created_at)}
                      </span>
                      <StaffTotal
                        usdAmount={usdTotal}
                        tasa={usdVes}
                        storedBs={p.total_bs}
                        usdClassName="font-display text-base leading-none text-[var(--color-orange)] tabular-nums"
                        bsClassName="mt-0.5 text-[12px] font-semibold tabular-nums text-white/70"
                      />
                      <div className="flex items-center gap-1">
                        {p.telefono && (
                          <a
                            href={wa(p)}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`WhatsApp ${p.codigo}`}
                            title="WhatsApp"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--color-muted)] transition hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                          >
                            <CariIcon name="chat" size={16} />
                          </a>
                        )}
                        {changingId === p.id && <Spinner />}
                        <select
                          aria-label={`Estado de ${p.codigo}`}
                          value={p.estado}
                          onChange={(e) => void setEstado(p, e.target.value as PedidoEstado)}
                          className="h-10 max-w-[10.5rem] border border-white/15 bg-black/40 px-2 text-base text-white focus:border-[var(--color-orange)]/60 focus:outline-none sm:h-8 sm:text-[12px]"
                        >
                          {PEDIDO_ESTADOS.map((s) => (
                            <option key={s} value={s}>
                              {ESTADO_LABELS[s]}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {open && (
                      <div className="border-t border-white/10 bg-black/20 p-3.5">
                        {p.nombre_cliente && (
                          <p className="text-[14px] text-white">
                            {p.nombre_cliente}
                            {p.telefono && <span className="ml-2 text-white/50">{p.telefono}</span>}
                          </p>
                        )}
                        <ul className="mt-2.5 space-y-1 text-[13px]">
                          {lines.map((l, i) => (
                            <li key={i} className="flex items-baseline justify-between gap-3">
                              <span className="min-w-0 text-white/70">
                                <span className="text-[var(--color-orange)]">{l.qty}×</span> {l.title || l.id}
                                {l.modificadoresLabels && l.modificadoresLabels.length > 0 && (
                                  <span className="block text-[11px] text-white/45">
                                    {l.modificadoresLabels.join(" · ")}
                                  </span>
                                )}
                                {l.notes && <span className="ml-2 text-[12px] text-amber-300/80">({l.notes})</span>}
                              </span>
                              <span className="shrink-0 tabular-nums text-white/50">
                                ${((l.price || 0) * (l.qty || 0)).toFixed(2)}
                              </span>
                            </li>
                          ))}
                        </ul>
                        <div className="mt-3 grid gap-1.5 text-[12px] text-white/50 sm:grid-cols-2">
                          {(p.metodo_pago_id || p.metodo_pago || p.pago_referencia) && (
                            <p className="flex flex-wrap items-center gap-1.5 sm:col-span-2">
                              <span className="text-white/35">Pago:</span>
                              <span className="border border-white/12 bg-white/[0.04] px-2 py-0.5 text-[11px] text-white/80">
                                {(p.metodo_pago_id && metodoNames[p.metodo_pago_id]) ||
                                  labelMetodoPago(p.metodo_pago)}
                              </span>
                              {(() => {
                                const usdt = orderUsdtAmount(p.total_bs, p.tasa_usdt_ves, p.metodo_pago);
                                return usdt != null ? (
                                  <span className="border border-emerald-400/35 bg-emerald-500/12 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-emerald-300">
                                    {usdt.toFixed(2)} USDT
                                  </span>
                                ) : null;
                              })()}
                              {p.pago_referencia && (
                                <span className="font-mono text-white/70">Ref: {p.pago_referencia}</span>
                              )}
                            </p>
                          )}
                          {p.tipo === "delivery" && p.direccion && <p>Dirección: {p.direccion}</p>}
                          {p.tipo === "delivery" && p.referencia && <p>Referencia: {p.referencia}</p>}
                          {p.tipo === "delivery" && hasDestinoPin(p) && (
                            <a
                              href={mapsDirectionsUrl({ lat: p.lat as number, lng: p.lng as number })}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 text-sky-300 underline underline-offset-4 hover:opacity-70"
                            >
                              <CariIcon name="pin" size={13} />
                              Ver pin en Google Maps
                            </a>
                          )}
                          {p.notas && <p>Notas: {p.notas}</p>}
                          {p.pago_referencia && <p>Referencia: {p.pago_referencia}</p>}
                          {p.motivo && <p className="text-amber-300">Motivo: {p.motivo}</p>}
                          {bsTotal != null && (
                            <p>
                              Total a cobrar: Bs {formatVes(bsTotal)}
                              {usdVes != null
                                ? ` · BCV ${formatVes(usdVes)} Bs/USD`
                                : p.tasa_usd_ves != null
                                  ? ` · BCV ${formatVes(p.tasa_usd_ves)} Bs/USD`
                                  : ""}
                            </p>
                          )}
                        </div>
                        {p.tipo === "delivery" && (
                          <label className="mt-3 block max-w-md">
                            <span className="text-[11px] uppercase tracking-[0.12em] text-white/60">Repartidor</span>
                            <select
                              value={p.repartidor_id ?? ""}
                              disabled={changingId === p.id || p.estado === "entregado" || p.estado === "cancelado"}
                              onChange={(e) => void asignarRepartidor(p, e.target.value || null)}
                              className="mt-1.5 h-11 w-full border border-white/15 bg-black/40 px-3 text-base text-white focus:border-[var(--color-orange)]/60 focus:outline-none disabled:opacity-40 sm:h-9 sm:text-[13px]"
                            >
                              <option value="">Sin asignar</option>
                              {repartidores.map((r) => (
                                <option key={r.user_id} value={r.user_id}>
                                  {r.display_name || "Repartidor"}
                                </option>
                              ))}
                            </select>
                            {repartidores.length === 0 && (
                              <span className="mt-1 block text-[11px] text-white/55">
                                Todavía no hay cuentas de repartidor. Creá una en Equipo.
                              </span>
                            )}
                          </label>
                        )}
                        <label className="mt-3 block max-w-md">
                          <span className="text-[11px] uppercase tracking-[0.12em] text-white/60">
                            Motivo (no disponible / cancelado)
                          </span>
                          <input
                            value={motivoDraft[p.id] ?? p.motivo ?? ""}
                            onChange={(e) => setMotivoDraft((m) => ({ ...m, [p.id]: e.target.value }))}
                            placeholder="Ej. se agotó el pan…"
                            className="mt-1.5 w-full border border-white/15 bg-black/40 px-3 py-2.5 text-base text-white placeholder:text-white/45 focus:border-[var(--color-orange)]/60 focus:outline-none sm:py-2 sm:text-[13px]"
                          />
                        </label>
                        <div className="mt-3 flex flex-wrap items-center gap-3">
                          {p.comprobante_url && (
                            <button
                              type="button"
                              onClick={() => void openComprobante(p)}
                              className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-sky-300 underline underline-offset-4 hover:opacity-70"
                            >
                              <CariIcon name="image" size={14} />
                              Ver comprobante
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              printPedidoTicket(
                                {
                                  brand,
                                  codigo: p.codigo,
                                  createdAt: p.created_at,
                                  tipo: p.tipo,
                                  estado: p.estado,
                                  cliente: p.nombre_cliente,
                                  telefono: p.telefono,
                                  direccion: p.direccion,
                                  referencia: p.referencia,
                                  notas: p.notas,
                                  lines: lines.map((l) => ({
                                    title: l.title || l.id || "Ítem",
                                    qty: l.qty || 1,
                                    price: l.price,
                                    notes: l.notes,
                                  })),
                                  totalUsd: usdTotal,
                                  totalBs: bsTotal,
                                  tasaBcv: p.tasa_usd_ves ?? usdVes,
                                  usdtAmount: orderUsdtAmount(p.total_bs, p.tasa_usdt_ves, p.metodo_pago),
                                  metodoLabel: (p.metodo_pago_id && metodoNames[p.metodo_pago_id]) || null,
                                  metodoPago: p.metodo_pago,
                                  pagoReferencia: p.pago_referencia,
                                },
                                "ticket",
                              )
                            }
                            className="inline-flex items-center gap-1.5 border border-white/15 bg-white/[0.04] px-2.5 py-1 text-[12px] font-medium text-white/80 transition hover:border-white/35 hover:text-white"
                          >
                            Imprimir ticket
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              printPedidoTicket(
                                {
                                  brand,
                                  codigo: p.codigo,
                                  createdAt: p.created_at,
                                  tipo: p.tipo,
                                  cliente: p.nombre_cliente,
                                  notas: p.notas,
                                  lines: lines.map((l) => ({
                                    title: l.title || l.id || "Ítem",
                                    qty: l.qty || 1,
                                    notes: l.notes,
                                  })),
                                  totalUsd: usdTotal,
                                },
                                "comanda",
                              )
                            }
                            className="inline-flex items-center gap-1.5 border border-white/15 bg-white/[0.04] px-2.5 py-1 text-[12px] font-medium text-white/70 transition hover:border-white/35 hover:text-white"
                          >
                            Comanda cocina
                          </button>
                        </div>
                        <div className="mt-4 max-w-md">
                          <ConfirmDeletePedido
                            codigo={p.codigo}
                            busy={changingId === p.id}
                            onDelete={() => void borrar(p)}
                          />
                        </div>
                      </div>
                    )}
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {filterOpen && (
        <div
          ref={filterDialogRef}
          className="fixed inset-0 z-[90] flex items-end justify-center p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Filtros de pedidos"
        >
          <button
            type="button"
            tabIndex={-1}
            aria-label="Cerrar filtros"
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setFilterOpen(false)}
          />
          <div className="relative w-full max-w-sm border border-white/10 bg-[var(--color-panel)] shadow-[var(--shadow-lift)] sm:w-[22rem]">
            <header className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              <p className="text-[13px] font-semibold">Filtros</p>
              <div className="flex items-center gap-1">
                {filtersActive && (
                  <button
                    type="button"
                    onClick={() => {
                      setEstadoFilter("todos");
                      setSoloHoy(false);
                      setOnlyPending(false);
                    }}
                    className="px-2 text-[12px] font-semibold text-white/50 transition hover:text-white"
                  >
                    Limpiar
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setFilterOpen(false)}
                  aria-label="Cerrar"
                  className="inline-flex h-9 w-9 items-center justify-center text-white/50 transition hover:text-white"
                >
                  <CariIcon name="x" size={16} />
                </button>
              </div>
            </header>
            <ul className="cari-scroll-ghost max-h-[min(28rem,70svh)] overflow-y-auto overscroll-contain">
              {[{ id: "todos" as const }, ...PEDIDO_ESTADOS.map((id) => ({ id }))].map((opt) => {
                const selected = estadoFilter === opt.id;
                const n = opt.id === "todos" ? pedidos.length : counts.get(opt.id) || 0;
                const label = opt.id === "todos" ? "Todos" : ESTADO_LABELS[opt.id];
                return (
                  <li key={opt.id}>
                    <button
                      type="button"
                      aria-current={selected ? "true" : undefined}
                      onClick={() => setEstadoFilter(opt.id)}
                      className={`flex w-full items-center gap-3 border-b border-white/[0.06] px-4 py-3.5 text-left transition hover:bg-white/[0.04] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-orange)] ${
                        selected ? "text-[var(--color-orange)]" : "text-white/85"
                      }`}
                    >
                      <span className="min-w-0 flex-1 text-[15px] font-semibold">{label}</span>
                      <span className="text-[12px] tabular-nums text-white/35">{n}</span>
                      {selected ? <CariIcon name="check" size={16} /> : <span className="w-4" aria-hidden="true" />}
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="grid grid-cols-2 gap-1.5 border-t border-white/10 p-3">
              <button
                type="button"
                aria-pressed={soloHoy}
                onClick={() => setSoloHoy((v) => !v)}
                className={`flex h-10 items-center justify-center gap-1.5 text-[12px] font-semibold transition ${
                  soloHoy
                    ? "bg-[var(--color-orange)] text-black"
                    : "border border-white/12 bg-white/[0.03] text-white/60 hover:text-white"
                }`}
              >
                <CariIcon name="calendar" size={15} />
                Hoy
              </button>
              <button
                type="button"
                aria-pressed={onlyPending}
                onClick={() => setOnlyPending((v) => !v)}
                className={`flex h-10 items-center justify-center gap-1.5 text-[12px] font-semibold transition ${
                  onlyPending
                    ? "bg-[var(--color-orange)] text-black"
                    : "border border-white/12 bg-white/[0.03] text-white/60 hover:text-white"
                }`}
              >
                <CariIcon name="clock" size={15} />
                En curso
              </button>
            </div>
          </div>
        </div>
      )}

      <ProofModal proof={activeProof} onClose={() => setActiveProof(null)} />
    </div>
  );
}