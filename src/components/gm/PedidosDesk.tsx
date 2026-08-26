import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { ESTADO_LABELS, PEDIDO_ESTADOS, type PedidoEstado } from "../../lib/orders";
import { deleteStaffPedido } from "../../lib/pos";
import { formatVes, resolveBsTotal } from "../../lib/money";
import { Badge, Card, EmptyState, Icon, IconButton, Spinner } from "./ui";
import { ConfirmDeletePedido } from "../staff/ConfirmDeletePedido";
import { useUsdVesRate } from "../../lib/useUsdVesRate";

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
  motivo: string | null;
  created_at: string;
};

type PedidoLine = {
  id?: string;
  title?: string;
  price?: number;
  qty?: number;
  notes?: string;
  image?: string | null;
};

const ESTADO_TONE: Record<string, "neutral" | "orange" | "green" | "red" | "blue"> = {
  nuevo: "orange",
  disponible: "blue",
  no_disponible: "red",
  esperando_pago: "neutral",
  pago_en_revision: "blue",
  pagado: "green",
  en_preparacion: "blue",
  listo: "green",
  entregado: "green",
  cancelado: "red",
};

/** Counter orders introduced `local`, which used to fall through to "Delivery". */
const TIPO_LABELS: Record<string, string> = {
  delivery: "Delivery",
  pickup: "Pickup",
  local: "En local",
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
  return parseLines(pedido).reduce((acc, l) => acc + (l.price || 0) * (l.qty || 0), 0) || Number(pedido.total_estimado);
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
  const tipo = p.tipo === "pickup" ? "Pickup" : "Delivery";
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
  return fecha === caracasDate(new Date());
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
  const [soundOn, setSoundOn] = useState(() => {
    if (typeof window === "undefined") return true;
    return localStorage.getItem("cari-gm-sound") !== "0";
  });
  const [signed, setSigned] = useState<Record<string, string>>({});
  const usdVes = useUsdVesRate();
  const idsRef = useRef<Set<string>>(new Set());
  const timerRef = useRef<number | null>(null);

  const playPing = useCallback(() => {
    if (!soundOn) return;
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
  }, [soundOn]);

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
    void fetchPedidos();
    timerRef.current = window.setInterval(() => void fetchPedidos(true), 20_000);
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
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

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of pedidos) map.set(p.estado, (map.get(p.estado) || 0) + 1);
    return map;
  }, [pedidos]);

  const filtered = useMemo(() => {
    return pedidos.filter((p) => {
      if (estadoFilter !== "todos" && p.estado !== estadoFilter) return false;
      if (onlyPending && !["nuevo", "disponible", "no_disponible", "esperando_pago", "pago_en_revision", "en_preparacion"].includes(p.estado)) return false;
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
    if (signed[p.id]) {
      window.open(signed[p.id], "_blank", "noopener,noreferrer");
      return;
    }
    const { data } = await supabase.storage.from("payment-proofs").createSignedUrl(p.comprobante_url, 3600);
    if (!data?.signedUrl) {
      error("No se pudo generar el enlace del comprobante");
      return;
    }
    setSigned((prev) => ({ ...prev, [p.id]: data.signedUrl }));
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }

  const wa = (p: PedidoRow) =>
    `https://wa.me/${waNumber(p.telefono || "")}?text=${encodeURIComponent(buildWaText(p))}`;

  return (
    <div className="space-y-5">
      {/* Summary (A2) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-[10px] uppercase tracking-[0.16em] text-white/35">Visibles</p>
          <p className="mt-1 font-display text-2xl text-white">{totals.count}</p>
        </Card>
        <Card className="p-4">
          <p className="text-[10px] uppercase tracking-[0.16em] text-white/35">Nuevos</p>
          <p className={`mt-1 font-display text-2xl ${nuevos ? "text-[var(--color-orange)]" : "text-white"}`}>{nuevos}</p>
        </Card>
        <Card className="p-4">
          <p className="text-[10px] uppercase tracking-[0.16em] text-white/35">Total USD</p>
          <p className="mt-1 font-display text-2xl text-white">{totals.usd.toFixed(2)}$</p>
        </Card>
        <Card className="p-4">
          <p className="text-[10px] uppercase tracking-[0.16em] text-white/35">Total Bs</p>
          <p className="mt-1 font-display text-2xl text-white">{totals.vef ? `${formatVes(totals.vef)} Bs` : "—"}</p>
        </Card>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1.5">
          {[{ id: "todos", label: `Todos` }, ...PEDIDO_ESTADOS.map((s) => ({ id: s, label: s }))].map((opt) => {
            const active = estadoFilter === opt.id;
            const n = opt.id === "todos" ? pedidos.length : counts.get(opt.id) || 0;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setEstadoFilter(opt.id)}
                className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-[12px] font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] ${
                  active ? "border-[var(--color-orange)]/60 bg-[var(--color-orange)]/15 text-white" : "border-white/10 bg-white/[0.03] text-white/55 hover:border-white/25 hover:text-white"
                }`}
              >
                {opt.id === "todos" ? "Todos" : ESTADO_LABELS[opt.id as PedidoEstado]}
                <span className={`text-[10px] ${active ? "text-[var(--color-orange)]" : "text-white/30"}`}>{n}</span>
              </button>
            );
          })}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            aria-pressed={soundOn}
            onClick={() => {
              const next = !soundOn;
              setSoundOn(next);
              localStorage.setItem("cari-gm-sound", next ? "1" : "0");
            }}
            className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-[12px] font-medium transition ${
              soundOn
                ? "border-[var(--color-orange)]/60 bg-[var(--color-orange)]/15 text-white"
                : "border-white/10 bg-white/[0.03] text-white/55"
            }`}
          >
            Sonido {soundOn ? "on" : "off"}
          </button>
          {refreshing && <Spinner />}
          <IconButton label="Recargar pedidos" onClick={() => void fetchPedidos()}>
            <Icon name="refresh" className="h-4 w-4" />
          </IconButton>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setSoloHoy((v) => !v)}
          aria-pressed={soloHoy}
          className={`inline-flex items-center gap-2 border px-3 py-1.5 text-[12px] font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] ${
            soloHoy ? "border-[var(--color-orange)]/60 bg-[var(--color-orange)]/15 text-white" : "border-white/10 bg-white/[0.03] text-white/55 hover:border-white/25 hover:text-white"
          }`}
        >
          <span
            className={`h-3 w-3 rounded-full border ${soloHoy ? "border-[var(--color-orange)] bg-[var(--color-orange)]" : "border-white/30"}`}
            aria-hidden="true"
          />
          Solo hoy
        </button>
        <button
          type="button"
          onClick={() => setOnlyPending((v) => !v)}
          aria-pressed={onlyPending}
          className={`inline-flex items-center gap-2 border px-3 py-1.5 text-[12px] font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] ${
            onlyPending ? "border-[var(--color-orange)]/60 bg-[var(--color-orange)]/15 text-white" : "border-white/10 bg-white/[0.03] text-white/55 hover:border-white/25 hover:text-white"
          }`}
        >
          <span
            className={`h-3 w-3 rounded-full border ${onlyPending ? "border-[var(--color-orange)] bg-[var(--color-orange)]" : "border-white/30"}`}
            aria-hidden="true"
          />
          Solo en curso
        </button>
      </div>

      {fail && (
        <div className="border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200" role="alert">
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

      {/* List */}
      {loading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-white/40">
          <Spinner /> Cargando pedidos…
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon="info"
          title="Sin pedidos"
          description={estadoFilter !== "todos" || soloHoy ? "No hay pedidos con los filtros actuales." : "Todavía no hay pedidos."}
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((p) => {
            const open = openId === p.id;
            const lines = parseLines(p);
            const usdTotal = pedidoTotalUsd(p);
            const bsTotal = resolveBsTotal(usdTotal, usdVes, p.total_bs);
            const isNuevo = p.estado === "nuevo";
            return (
              <Card key={p.id} className={`overflow-hidden ${isNuevo && !open ? "border-[var(--color-orange)]/30" : ""}`}>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4 sm:p-5">
                  <button
                    type="button"
                    onClick={() => setOpenId(open ? null : p.id)}
                    aria-expanded={open}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <span className="font-display text-base text-white">{p.codigo}</span>
                    <Badge tone={ESTADO_TONE[p.estado] || "neutral"}>{ESTADO_LABELS[p.estado as PedidoEstado] || p.estado}</Badge>
                    <span className="text-[12px] text-white/40">{TIPO_LABELS[p.tipo ?? ""] ?? "Delivery"}</span>
                  </button>
                  <span className="text-[12px] text-white/45">
                    {new Date(p.created_at).toLocaleString("es-VE", { timeZone: "America/Caracas" })}
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block font-semibold tabular-nums text-white">{usdTotal.toFixed(2)}$</span>
                    {bsTotal != null && (
                      <span className="mt-0.5 block text-[13px] font-semibold tabular-nums text-[var(--color-orange)]">
                        Bs {formatVes(bsTotal)}
                      </span>
                    )}
                  </span>
                  <div className="flex items-center gap-2">
                    {p.telefono && (
                      <a
                        href={wa(p)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 border border-emerald-400/30 bg-emerald-500/10 px-3 py-1.5 text-[12px] font-semibold text-emerald-200 transition hover:bg-emerald-500/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                      >
                        <Icon name="check" className="h-3.5 w-3.5" />
                        WhatsApp
                      </a>
                    )}
                    {changingId === p.id && <Spinner />}
                    <select
                      aria-label={`Estado de ${p.codigo}`}
                      value={p.estado}
                      onChange={(e) => void setEstado(p, e.target.value as PedidoEstado)}
                      className="border border-white/10 bg-black/40 px-2 py-1.5 text-[12px] text-white focus:border-[var(--color-orange)]/60 focus:outline-none"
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
                  <div className="border-t border-white/10 bg-black/20 p-4 sm:p-5">
                    {p.nombre_cliente && (
                      <p className="text-sm text-white">
                        <span className="text-white/40">Cliente: </span>
                        {p.nombre_cliente}
                        {p.telefono && <span className="ml-2 text-white/50">{p.telefono}</span>}
                      </p>
                    )}
                    <ul className="mt-3 space-y-1.5">
                      {lines.map((l, i) => (
                        <li key={i} className="flex items-baseline justify-between gap-3 text-sm">
                          <span className="text-white/80">
                            {l.qty}× {l.title || l.id}
                            {l.notes && <span className="ml-2 text-[12px] text-white/40">({l.notes})</span>}
                          </span>
                          <span className="shrink-0 text-white/70">{((l.price || 0) * (l.qty || 0)).toFixed(2)}$</span>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-3 grid gap-2 text-[12px] text-white/50 sm:grid-cols-2">
                      {p.tipo === "delivery" && p.direccion && <p>Dirección: {p.direccion}</p>}
                      {p.notas && <p>Notas: {p.notas}</p>}
                      {p.pago_referencia && <p>Referencia: {p.pago_referencia}</p>}
                      {p.motivo && <p className="text-amber-300">Motivo: {p.motivo}</p>}
                      {bsTotal != null && (
                        <p>
                          Total a cobrar: Bs {formatVes(bsTotal)}
                          {usdVes != null ? ` · BCV ${formatVes(usdVes)} Bs/USD` : p.tasa_usd_ves != null ? ` · BCV ${formatVes(p.tasa_usd_ves)} Bs/USD` : ""}
                        </p>
                      )}
                    </div>
                    <label className="mt-3 block max-w-md">
                      <span className="text-[11px] uppercase tracking-[0.14em] text-white/35">
                        Motivo (no disponible / cancelado)
                      </span>
                      <input
                        value={motivoDraft[p.id] ?? p.motivo ?? ""}
                        onChange={(e) => setMotivoDraft((m) => ({ ...m, [p.id]: e.target.value }))}
                        placeholder="Ej. se agotó el pan…"
                        className="mt-1.5 w-full border border-white/10 bg-black/40 px-3 py-2 text-[13px] text-white placeholder:text-white/30 focus:border-[var(--color-orange)]/60 focus:outline-none"
                      />
                    </label>
                    {p.comprobante_url && (
                      <button
                        type="button"
                        onClick={() => void openComprobante(p)}
                        className="mt-3 inline-flex items-center gap-1.5 text-[12px] font-semibold text-sky-300 underline underline-offset-4 hover:opacity-70"
                      >
                        <Icon name="image" className="h-3.5 w-3.5" />
                        Ver comprobante
                      </button>
                    )}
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
            );
          })}
        </div>
      )}
    </div>
  );
}