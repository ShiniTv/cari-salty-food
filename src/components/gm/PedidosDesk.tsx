import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PortalLinkActions } from "../staff/PortalLinkActions";
import { fetchIdempotente } from "../../lib/idempotenciaClient";
import type { OpcionesAnulacion } from "../staff/ConfirmDeletePedido";
import type { PartePago } from "../pos/CobroPanel";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { ESTADO_LABELS, PEDIDO_ESTADOS, type PedidoEstado } from "../../lib/orders";
import { cobrarStaffPedidos, deleteStaffPedido, labelMetodoPago, nextPosStep, type MetodoPago } from "../../lib/pos";
import { cajaAuthHeaders } from "../../lib/cajaPinClient";
import { isValidPedidoCodigo } from "../../lib/portalPrivacy";
import { CobroPanel } from "../pos/CobroPanel";
import { printPedidoTicket } from "../../lib/printTicket";
import { orderUsdtAmount } from "../pos/types";
import { mapsDirectionsUrl } from "../../lib/geo";
import { hasDestinoPin } from "../../lib/reparto";
import { formatPrice } from "../../data/menu";
import { formatVes, resolveBsTotal } from "../../lib/money";
import { Badge, Card, EmptyState, Spinner } from "./ui";
import { MenuSelect, menuSelectCompactClass } from "./MenuSelect";
import { etiquetaEntrega } from "../../lib/entrega";
import { ConfirmDeletePedido } from "../staff/ConfirmDeletePedido";
import { ProofModal, type ProofModalData } from "../staff/ProofModal";
import { StaffIconButton } from "../staff/StaffHeader";
import { StaffTotal } from "../staff/StaffTotal";
import { CariIcon, CariMorphIcon } from "../ui/CariIcon";
import { GmPedidosSkeleton } from "../ui/Skeletons";
import { useUsdVesRate } from "../../lib/useUsdVesRate";
import { useBrand } from "../../lib/useBrand";
import { useModalLock } from "../../lib/useModalLock";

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
  pagado_at?: string | null;
  canal?: string | null;
  metodo_pago_id?: string | null;
  tasa_usdt_ves?: number | null;
  motivo: string | null;
  repartidor_id: string | null;
  asignado_at: string | null;
  lat: number | null;
  lng: number | null;
  referencia: string | null;
  retiro_tercero?: boolean | null;
  reparto_modo?: string | null;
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

function etiquetaPedido(p: Pick<PedidoRow, "tipo" | "retiro_tercero" | "reparto_modo">) {
  return etiquetaEntrega(p) || TIPO_LABELS[p.tipo ?? ""] || "Delivery";
}

function ridersFor(p: Pick<PedidoRow, "reparto_modo">, riders: { user_id: string; display_name: string | null; alcance_reparto?: string | null }[]) {
  const modo = p.reparto_modo === "externo" ? "externo" : "local";
  return riders.filter((r) => (r.alcance_reparto === "externo" ? "externo" : "local") === modo);
}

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
    .map((l) => `• ${l.qty}× ${l.title || l.id} — ${formatPrice((l.price || 0) * (l.qty || 0))}`)
    .join("\n");
  const total = `Total: ${formatPrice(pedidoTotalUsd(p))}`;
  const bs = p.total_bs != null ? ` (≈ ${formatVes(p.total_bs)} Bs)` : "";
  const tipo = etiquetaPedido(p);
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
  focusCodigo,
}: {
  supabase: SupabaseClient<Database>;
  success: (msg: string) => void;
  error: (msg: string) => void;
  focusCodigo?: string | null;
}) {
  const [pedidos, setPedidos] = useState<PedidoRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [fail, setFail] = useState("");
  const [estadoFilter, setEstadoFilter] = useState<string>("todos");
  const [soloHoy, setSoloHoy] = useState(false);
  const [onlyPending, setOnlyPending] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [limitPedidos, setLimitPedidos] = useState(250);
  const [capped, setCapped] = useState(false);
  const [cobrandoId, setCobrandoId] = useState<string | null>(null);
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
  const [activeProof, setActiveProof] = useState<ProofModalData | null>(null);
  const [repartidores, setRepartidores] = useState<
    { user_id: string; display_name: string | null; alcance_reparto?: string | null }[]
  >([]);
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
        .limit(limitPedidos);
      setRefreshing(false);
      setLoading(false);
      if (err) {
        setFail("No pudimos cargar los pedidos. Reintentá.");
        return;
      }
      setFail("");
      const fresh = (data as PedidoRow[]) || [];
      setCapped(fresh.length >= limitPedidos);
      announceNew(fresh);
      setPedidos(fresh);
    },
    [supabase, announceNew, limitPedidos],
  );

  useEffect(() => {
    let cancelled = false;
    void supabase
      .from("profiles")
      .select("user_id, display_name, alcance_reparto")
      .eq("role", "repartidor")
      .then(async ({ data, error }) => {
        if (cancelled) return;
        if (!error && data) {
          setRepartidores(data);
          return;
        }
        const fallback = await supabase.from("profiles").select("user_id, display_name").eq("role", "repartidor");
        if (!cancelled && fallback.data) setRepartidores(fallback.data);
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

  useModalLock({
    open: filterOpen,
    containerRef: filterDialogRef,
    onClose: () => setFilterOpen(false),
  });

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
      const q = query.trim().toLowerCase();
      if (q) {
        const hay = `${p.codigo} ${p.nombre_cliente ?? ""} ${p.telefono ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [pedidos, estadoFilter, soloHoy, onlyPending, query]);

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

  useEffect(() => {
    if (focusCodigo) setQuery(focusCodigo);
  }, [focusCodigo]);

  useEffect(() => {
    const codigo = query.trim().toUpperCase();
    if (!isValidPedidoCodigo(codigo)) return;
    const local = pedidos.find((p) => p.codigo === codigo);
    if (local) {
      setOpenId(local.id);
      return;
    }
    let cancelled = false;
    void supabase
      .from("pedidos")
      .select("*")
      .eq("codigo", codigo)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled || !data) return;
        const row = data as PedidoRow;
        setPedidos((prev) => (prev.some((p) => p.id === row.id) ? prev : [row, ...prev]));
        setOpenId(row.id);
      });
    return () => {
      cancelled = true;
    };
  }, [query, pedidos, supabase]);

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
    if (estado === "en_camino" && !p.repartidor_id) {
      error("Asigná un repartidor antes de marcar En camino.");
      return;
    }
    if (estado === "pagado" && !p.pagado_at) {
      setOpenId(p.id);
      setCobrandoId(p.id);
      return;
    }
    const devolver =
      needsMotivo && p.pagado_at && p.estado !== "cancelado" && p.estado !== "no_disponible"
        ? window.confirm(
            `${p.codigo} ya está cobrado. ¿Se devuelve el dinero al cliente?\n\nAceptar registra la devolución. Cancelar conserva el cobro original.`,
          )
        : false;
    setChangingId(p.id);
    const patch: { estado: PedidoEstado; motivo?: string | null } = { estado };
    if (needsMotivo) patch.motivo = motivo;
    else if (p.motivo) patch.motivo = null;
    setPedidos((prev) => prev.map((x) => (x.id === p.id ? { ...x, ...patch } : x)));
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) {
      setChangingId(null);
      error("Sesión expirada. Volvé a entrar.");
      setPedidos((prev) => prev.map((x) => (x.id === p.id ? { ...p } : x)));
      return;
    }
    const res = await fetchIdempotente("/api/pos/pedidos/estado", {
      method: "PATCH",
      headers: cajaAuthHeaders(token, true),
      body: JSON.stringify({ id: p.id, estado, ...(needsMotivo ? { motivo } : {}), ...(devolver ? { devolver: true } : {}) }),
    });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    setChangingId(null);
    if (!res.ok || !json?.ok) {
      error(json?.error || `No se pudo actualizar ${p.codigo}. Reintentá.`);
      setPedidos((prev) => prev.map((x) => (x.id === p.id ? { ...p } : x)));
      return;
    }
    success(`${p.codigo} → ${ESTADO_LABELS[estado]}`);
  }

  async function asignarRepartidor(p: PedidoRow, repartidorId: string | null) {
    setChangingId(p.id);
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) {
      setChangingId(null);
      error("Sesión expirada. Volvé a entrar.");
      return;
    }
    try {
      const res = await fetch("/api/pos/repartidores", {
        method: "PATCH",
        headers: cajaAuthHeaders(token, true),
        body: JSON.stringify({ pedido_id: p.id, repartidor_id: repartidorId }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !json?.ok) {
        error(json?.error || `No se pudo asignar ${p.codigo}.`);
        return;
      }
      setPedidos((prev) => prev.map((x) => (x.id === p.id ? { ...x, repartidor_id: repartidorId } : x)));
      const nombre = repartidores.find((r) => r.user_id === repartidorId)?.display_name || "repartidor";
      success(repartidorId ? `${p.codigo} asignado a ${nombre}` : `${p.codigo} sin repartidor`);
    } catch {
      error("Sin conexión al asignar el repartidor");
    } finally {
      setChangingId(null);
    }
  }

  async function pasarARetiro(p: PedidoRow) {
    setChangingId(p.id);
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) {
      setChangingId(null);
      error("Sesión expirada. Volvé a entrar.");
      return;
    }
    try {
      const res = await fetchIdempotente("/api/pos/pedidos/retiro", {
        method: "POST",
        headers: cajaAuthHeaders(token, true),
        body: JSON.stringify({ pedido_id: p.id }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !json?.ok) {
        error(json?.error || `No se pudo pasar ${p.codigo} a retiro.`);
        return;
      }
      setPedidos((prev) =>
        prev.map((x) =>
          x.id === p.id ? { ...x, tipo: "pickup", retiro_tercero: true, reparto_modo: null, repartidor_id: null } : x,
        ),
      );
      success(`${p.codigo} pasó a retiro`);
    } catch {
      error("Sin conexión al pasar el pedido a retiro");
    } finally {
      setChangingId(null);
    }
  }

  async function cobrar(p: PedidoRow, metodo: MetodoPago, partes?: PartePago[]) {
    setChangingId(p.id);
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) {
      setChangingId(null);
      error("Sesión expirada. Volvé a entrar.");
      return;
    }
    const result = await cobrarStaffPedidos(token, [p.id], metodo, {
      total_esperado: Number(p.total_estimado),
      ...(partes ? { partes } : {}),
    });
    setChangingId(null);
    setCobrandoId(null);
    if (!result.ok) {
      error(result.error);
      return;
    }
    const cobrado = result.cobrados[0];
    if (cobrado) {
      setPedidos((prev) =>
        prev.map((x) =>
          x.id === p.id
            ? { ...x, estado: cobrado.estado, metodo_pago: cobrado.metodo_pago, pagado_at: cobrado.pagado_at }
            : x,
        ),
      );
    }
    success(`${p.codigo} cobrado`);
  }

  async function borrar(p: PedidoRow, opciones?: OpcionesAnulacion) {
    setChangingId(p.id);
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) {
      setChangingId(null);
      error("Sesión expirada. Volvé a entrar.");
      return;
    }
    const result = await deleteStaffPedido(token, p.codigo, opciones);
    setChangingId(null);
    if (!result.ok) {
      error(`No se pudo anular ${p.codigo}: ${result.error}`);
      return;
    }
    setPedidos((prev) => prev.filter((x) => x.id !== p.id));
    if (openId === p.id) setOpenId(null);
    success(`${p.codigo} anulado`);
  }

  async function openComprobante(p: PedidoRow) {
    if (!p.comprobante_url) return;
    const { data } = await supabase.storage.from("payment-proofs").createSignedUrl(p.comprobante_url, 300);
    const url = data?.signedUrl;
    if (!url) {
      error("No se pudo generar el enlace del comprobante");
      return;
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

        <label className="mt-2 block">
          <span className="sr-only">Buscar pedido</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Código, nombre o teléfono"
            aria-label="Buscar pedido por código, nombre o teléfono"
            className="h-11 w-full border border-white/15 bg-black/40 px-3 text-base text-white placeholder:text-white/35 focus:border-[var(--color-orange)]/60 focus:outline-none sm:h-9 sm:text-[13px]"
          />
        </label>
        {capped && (
          <p className="mt-2 text-[12px] text-amber-200">
            Se muestran los {limitPedidos} pedidos más recientes.{" "}
            <button
              type="button"
              className="font-semibold underline underline-offset-4"
              onClick={() => setLimitPedidos((n) => n + 250)}
            >
              Ver más
            </button>
          </p>
        )}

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

      <div className="flex min-h-0 flex-1 gap-3 overflow-hidden">
      <div className="cari-scroll-ghost min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain pr-1">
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
                    <div className="flex flex-col gap-2 p-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3 sm:p-3">
                      <button
                        type="button"
                        onClick={() => setOpenId(open ? null : p.id)}
                        aria-expanded={open}
                        aria-controls={`pedido-${p.id}`}
                        className="flex min-w-0 flex-1 items-start justify-between gap-3 text-left sm:items-center"
                      >
                        <span className="min-w-0">
                          <span className="block whitespace-nowrap font-display text-[15px] uppercase leading-none tracking-tight text-white">
                            {p.codigo}
                          </span>
                          <span className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                            <Badge tone={ESTADO_TONE[p.estado] || "neutral"}>
                              {ESTADO_CHIP[p.estado as PedidoEstado] || p.estado}
                            </Badge>
                            <span className="text-[12px] text-white/55">{etiquetaPedido(p)}</span>
                            <span className="inline-flex items-center gap-1 text-[12px] tabular-nums text-white/45">
                              <CariIcon name="clock" size={13} />
                              {formatPedidoWhen(p.created_at)}
                            </span>
                          </span>
                        </span>
                        <StaffTotal
                          usdAmount={usdTotal}
                          tasa={usdVes}
                          storedBs={p.total_bs}
                          usdClassName="font-display text-[15px] leading-none text-[var(--color-orange)] tabular-nums"
                          bsClassName="mt-0.5 text-[11px] font-semibold tabular-nums text-white/65"
                        />
                      </button>
                      <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto sm:flex-nowrap">
                        {p.telefono && (
                          <a
                            href={wa(p)}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`WhatsApp ${p.codigo}`}
                            title="WhatsApp"
                            className="inline-flex h-9 w-9 items-center justify-center text-[var(--color-muted)] transition hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-8 sm:w-8"
                          >
                            <CariIcon name="chat" size={16} />
                          </a>
                        )}
                        {changingId === p.id && <Spinner />}
                        {(() => {
                          const step = nextPosStep(p.estado as PedidoEstado, p.tipo);
                          if (!step) return null;
                          const blocked = step.estado === "en_camino" && !p.repartidor_id;
                          return (
                            <button
                              type="button"
                              disabled={changingId === p.id || blocked}
                              onClick={() => {
                                if (step.estado === "pagado") {
                                  setOpenId(p.id);
                                  setCobrandoId(p.id);
                                } else void setEstado(p, step.estado);
                              }}
                              className="min-h-9 bg-[var(--color-orange)] px-2.5 text-[12px] font-bold text-black disabled:opacity-40 sm:min-h-8"
                            >
                              {blocked ? "Asigná repartidor" : step.label}
                            </button>
                          );
                        })()}
                        <MenuSelect
                          label={`Estado de ${p.codigo}`}
                          value={p.estado}
                          disabled={changingId === p.id}
                          onChange={(next) => void setEstado(p, next as PedidoEstado)}
                          options={PEDIDO_ESTADOS.map((estado) => ({ value: estado, label: ESTADO_LABELS[estado] }))}
                          className="min-w-[11.5rem] flex-1 sm:w-[12.5rem] sm:flex-none"
                          buttonClassName={menuSelectCompactClass}
                        />
                      </div>
                    </div>

                    {open && (
                      <div className="border-t border-white/10 bg-black/20 p-3.5 lg:hidden">
                        {cobrandoId === p.id && (
                          <div className="mb-3">
                            <CobroPanel
                              totalUsd={Number(p.total_estimado)}
                              totalBs={p.total_bs}
                              tasa={usdVes}
                              busy={changingId === p.id}
                              ariaPrefix={`Cobrar ${p.codigo} con`}
                              onConfirm={(metodo, partes) => void cobrar(p, metodo, partes)}
                              onCancel={() => setCobrandoId(null)}
                            />
                          </div>
                        )}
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
                                {formatPrice((l.price || 0) * (l.qty || 0))}
                              </span>
                            </li>
                          ))}
                        </ul>
                        <PortalLinkActions key={p.id} codigo={p.codigo} telefono={p.telefono} />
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
                          {p.notas && <p className="whitespace-pre-wrap">Notas: {p.notas}</p>}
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
                        {p.tipo === "delivery" && p.reparto_modo === "externo" && !p.repartidor_id && p.pagado_at && (
                          <p className="mt-3 text-[12px] text-amber-200">Sin motorizado</p>
                        )}
                        {p.tipo === "delivery" && p.reparto_modo === "externo" && !p.repartidor_id && p.estado !== "entregado" && p.estado !== "cancelado" && (
                          <button
                            type="button"
                            onClick={() => void pasarARetiro(p)}
                            className="mt-2 min-h-9 border border-white/15 px-3 text-[12px] font-medium text-white/80"
                          >
                            Pasar a retiro
                          </button>
                        )}
                        {p.tipo === "delivery" && (
                          <label className="mt-3 block max-w-md">
                            <span className="text-[11px] uppercase tracking-[0.12em] text-white/60">Repartidor</span>
                            <div className="mt-1.5">
                              <MenuSelect
                                label={`Repartidor de ${p.codigo}`}
                                value={p.repartidor_id ?? ""}
                                disabled={
                                  changingId === p.id ||
                                  !p.pagado_at ||
                                  p.estado === "entregado" ||
                                  p.estado === "cancelado"
                                }
                                onChange={(next) => void asignarRepartidor(p, next || null)}
                                options={[
                                  { value: "", label: "Sin asignar" },
                                  ...ridersFor(p, repartidores).map((r) => ({
                                    value: r.user_id,
                                    label: r.display_name || "Repartidor",
                                  })),
                                ]}
                                buttonClassName={menuSelectCompactClass}
                              />
                            </div>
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
                            className="mt-1.5 w-full border border-white/15 bg-black/40 px-3 py-2.5 text-base text-white placeholder:text-white/45 focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:py-2 sm:text-[13px]"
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
                                  retiroTercero: p.retiro_tercero,
                                  repartoModo: p.reparto_modo,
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
                                    modificadoresLabels: l.modificadoresLabels,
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
                                  retiroTercero: p.retiro_tercero,
                                  repartoModo: p.reparto_modo,
                                  cliente: p.nombre_cliente,
                                  notas: p.notas,
                                  lines: lines.map((l) => ({
                                    title: l.title || l.id || "Ítem",
                                    qty: l.qty || 1,
                                    notes: l.notes,
                                    modificadoresLabels: l.modificadoresLabels,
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
                            onDelete={(opciones) => void borrar(p, opciones)}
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
      {(() => {
        const abierto = filtered.find((p) => p.id === openId) ?? pedidos.find((p) => p.id === openId);
        if (!abierto) return null;
        const step = nextPosStep(abierto.estado as PedidoEstado, abierto.tipo);
        return (
          <aside id={`pedido-${abierto.id}`} className="cari-scroll-ghost hidden min-h-0 w-[min(28rem,46%)] shrink-0 overflow-y-auto border border-white/10 bg-[var(--color-panel)] p-3.5 lg:block">
            <p className="font-display text-lg uppercase tracking-tight">{abierto.codigo}</p>
            <p className="mt-1 text-[13px] text-white/55">
              {ESTADO_LABELS[abierto.estado as PedidoEstado] ?? abierto.estado}
              {abierto.nombre_cliente ? ` · ${abierto.nombre_cliente}` : ""}
            </p>
            {abierto.telefono && <p className="text-[13px] text-white/45">{abierto.telefono}</p>}
            <PortalLinkActions key={abierto.id} codigo={abierto.codigo} telefono={abierto.telefono} />
            <ul className="mt-3 space-y-1 text-[13px]">
              {parseLines(abierto).map((l, i) => (
                <li key={`${abierto.id}-${i}`} className="flex justify-between gap-3 text-white/75">
                  <span>
                    <span className="text-[var(--color-orange)]">{l.qty ?? 1}×</span> {l.title || l.id}
                  </span>
                  <span className="tabular-nums text-white/45">{formatPrice((l.price || 0) * (l.qty || 0))}</span>
                </li>
              ))}
            </ul>
            {abierto.notas && <p className="mt-2 whitespace-pre-wrap text-[13px] text-amber-100/90">{abierto.notas}</p>}
            {cobrandoId === abierto.id ? (
              <div className="mt-3">
                <CobroPanel
                  totalUsd={Number(abierto.total_estimado)}
                  totalBs={abierto.total_bs}
                  tasa={usdVes}
                  busy={changingId === abierto.id}
                  ariaPrefix={`Cobrar ${abierto.codigo} con`}
                  onConfirm={(metodo, partes) => void cobrar(abierto, metodo, partes)}
                  onCancel={() => setCobrandoId(null)}
                />
              </div>
            ) : (
              step && (
                <button
                  type="button"
                  disabled={changingId === abierto.id || (step.estado === "en_camino" && !abierto.repartidor_id)}
                  onClick={() => {
                    if (step.estado === "pagado") setCobrandoId(abierto.id);
                    else void setEstado(abierto, step.estado);
                  }}
                  className="mt-3 min-h-11 w-full bg-[var(--color-orange)] text-[14px] font-bold text-black disabled:opacity-40"
                >
                  {step.estado === "en_camino" && !abierto.repartidor_id ? "Asigná repartidor" : step.label}
                </button>
              )
            )}
            {abierto.tipo === "delivery" && abierto.pagado_at && (
              <label className="mt-3 block">
                <span className="text-[11px] uppercase tracking-[0.12em] text-white/60">Repartidor</span>
                <div className="mt-1.5">
                  <MenuSelect
                    label={`Repartidor de ${abierto.codigo}`}
                    value={abierto.repartidor_id ?? ""}
                    disabled={changingId === abierto.id || abierto.estado === "entregado" || abierto.estado === "cancelado"}
                    onChange={(next) => void asignarRepartidor(abierto, next || null)}
                    options={[
                      { value: "", label: "Sin asignar" },
                      ...ridersFor(abierto, repartidores).map((r) => ({
                        value: r.user_id,
                        label: r.display_name || "Repartidor",
                      })),
                    ]}
                    buttonClassName={menuSelectCompactClass}
                  />
                </div>
              </label>
            )}
          </aside>
        );
      })()}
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