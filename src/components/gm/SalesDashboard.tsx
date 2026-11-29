import { useCallback, useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { ESTADO_LABELS, type PedidoEstado } from "../../lib/orders";
import type { CajaTurnoRow } from "../../lib/caja";
import { downloadCsv } from "../../lib/csv";
import { Badge, EmptyState, Spinner } from "./ui";
import { StaffIconButton } from "../staff/StaffHeader";
import { StaffTotal } from "../staff/StaffTotal";
import { CariIcon } from "../ui/CariIcon";
import { useUsdVesRate } from "../../lib/useUsdVesRate";

type PedidoRow = {
  id: string;
  codigo: string;
  items_json: unknown;
  total_estimado: number;
  total_bs: number | null;
  estado: string;
  created_at: string;
};

type PedidoLine = { id?: string; title?: string; price?: number; qty?: number };

function caracasDate(d: string | Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Caracas",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d instanceof Date ? d : new Date(d));
}

function daysAgoCaracas(n: number): string {
  return caracasDate(new Date(Date.now() - n * 86_400_000));
}

function parseLines(pedido: PedidoRow): PedidoLine[] {
  if (!Array.isArray(pedido.items_json)) return [];
  return pedido.items_json as PedidoLine[];
}

const COUNTED = new Set([
  "pagado",
  "en_preparacion",
  "listo",
  "entregado",
  "esperando_pago",
  "pago_en_revision",
  "disponible",
  "nuevo",
]);

export function SalesDashboard({ supabase }: { supabase: SupabaseClient<Database> }) {
  const [pedidos, setPedidos] = useState<PedidoRow[]>([]);
  const [cierres, setCierres] = useState<CajaTurnoRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const usdVes = useUsdVesRate();

  const load = useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true);
    const [pedRes, cajaRes] = await Promise.all([
      supabase
        .from("pedidos")
        .select("id, codigo, items_json, total_estimado, total_bs, estado, created_at")
        .order("created_at", { ascending: false })
        .limit(500),
      supabase
        .from("caja_turnos")
        .select("*")
        .order("abierto_at", { ascending: false })
        .limit(12),
    ]);
    setPedidos((pedRes.data as PedidoRow[]) || []);
    setCierres((cajaRes.data as unknown as CajaTurnoRow[]) || []);
    setRefreshing(false);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    void load();
  }, [load]);

  const stats = useMemo(() => {
    const today = caracasDate(new Date());
    const weekStart = daysAgoCaracas(6);
    let todayUsd = 0;
    let todayBs = 0;
    let todayCount = 0;
    let weekUsd = 0;
    let weekBs = 0;
    let weekCount = 0;
    const byEstado = new Map<string, number>();
    const topMap = new Map<string, { title: string; qty: number; usd: number }>();

    for (const p of pedidos) {
      byEstado.set(p.estado, (byEstado.get(p.estado) || 0) + 1);
      const day = caracasDate(p.created_at);
      const usd = Number(p.total_estimado) || 0;
      const counts = COUNTED.has(p.estado) && p.estado !== "cancelado" && p.estado !== "no_disponible";
      if (counts && day === today) {
        todayUsd += usd;
        todayBs += p.total_bs ?? 0;
        todayCount += 1;
      }
      if (counts && day >= weekStart) {
        weekUsd += usd;
        weekBs += p.total_bs ?? 0;
        weekCount += 1;
        for (const l of parseLines(p)) {
          const key = l.id || l.title || "?";
          const prev = topMap.get(key) || { title: l.title || key, qty: 0, usd: 0 };
          prev.qty += l.qty || 0;
          prev.usd += (l.price || 0) * (l.qty || 0);
          topMap.set(key, prev);
        }
      }
    }

    const top = [...topMap.values()].sort((a, b) => b.qty - a.qty).slice(0, 8);
    const ticket = todayCount > 0 ? todayUsd / todayCount : 0;
    const estadoMax = Math.max(0, ...byEstado.values());
    return {
      todayUsd: Math.round(todayUsd * 100) / 100,
      todayBs: Math.round(todayBs * 100) / 100,
      todayCount,
      weekUsd: Math.round(weekUsd * 100) / 100,
      weekBs: Math.round(weekBs * 100) / 100,
      weekCount,
      ticket: Math.round(ticket * 100) / 100,
      byEstado,
      estadoMax,
      top,
    };
  }, [pedidos]);

  const estados = [...stats.byEstado.entries()].sort((a, b) => b[1] - a[1]);

  function exportVentasCsv() {
    const today = caracasDate(new Date());
    downloadCsv(
      `ventas-${today}.csv`,
      ["Código", "Fecha", "Estado", "Total USD", "Total Bs", "Ítems"],
      pedidos.map((p) => [
        p.codigo,
        p.created_at,
        ESTADO_LABELS[p.estado as PedidoEstado] || p.estado,
        Number(p.total_estimado || 0).toFixed(2),
        p.total_bs != null ? Number(p.total_bs).toFixed(2) : "",
        parseLines(p)
          .map((l) => `${l.qty || 1}x ${l.title || l.id || ""}`)
          .join("; "),
      ]),
    );
  }

  function exportArqueosCsv() {
    const today = caracasDate(new Date());
    downloadCsv(
      `arqueos-caja-${today}.csv`,
      [
        "Apertura",
        "Cierre",
        "Estado",
        "Abrió",
        "Cerró",
        "Fondo USD",
        "Fondo Bs",
        "Esperado USD",
        "Contado USD",
        "Diferencia USD",
        "Tasa BCV",
        "Notas",
      ],
      cierres.map((c) => [
        c.abierto_at,
        c.cerrado_at ?? "",
        c.estado,
        c.abierto_por_nombre ?? "",
        c.cerrado_por_nombre ?? "",
        Number(c.fondo_usd || 0).toFixed(2),
        Number(c.fondo_ves || 0).toFixed(2),
        c.total_esperado_usd != null ? Number(c.total_esperado_usd).toFixed(2) : "",
        c.total_contado_usd != null ? Number(c.total_contado_usd).toFixed(2) : "",
        c.diferencia_usd != null ? Number(c.diferencia_usd).toFixed(2) : "",
        c.tasa_bcv != null ? Number(c.tasa_bcv).toFixed(2) : "",
        c.notas ?? "",
      ]),
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <header className="shrink-0 pb-2.5">
        <div className="flex flex-wrap items-end justify-between gap-2.5">
          <div className="min-w-0">
            <p className="text-[13px] text-white/45">
              <span className="font-display text-xl tabular-nums leading-none text-white">{stats.todayCount}</span>
              <span className="ml-1.5">hoy</span>
              {stats.ticket > 0 && (
                <span className="ml-2 text-white/35">ticket ${stats.ticket.toFixed(2)}</span>
              )}
            </p>
            <p className="mt-1 text-[12px] text-white/35">
              7 días · {stats.weekCount} pedidos · ${stats.weekUsd.toFixed(2)}
              <span className="ml-2">{pedidos.length} en muestra</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <StaffTotal
              usdAmount={stats.todayUsd}
              tasa={stats.todayBs ? usdVes : null}
              storedBs={stats.todayBs || null}
              usdClassName="font-display text-lg leading-none text-[var(--color-orange)] tabular-nums"
              bsClassName="mt-0.5 text-[12px] font-semibold tabular-nums text-white/70"
            />
            <button
              type="button"
              disabled={loading || pedidos.length === 0}
              onClick={exportVentasCsv}
              className="inline-flex h-8 items-center border border-white/12 bg-white/[0.03] px-2.5 text-[11px] font-medium text-white/75 transition hover:border-white/30 hover:text-white disabled:opacity-40"
            >
              CSV Ventas
            </button>
            <button
              type="button"
              disabled={loading || cierres.length === 0}
              onClick={exportArqueosCsv}
              className="inline-flex h-8 items-center border border-white/12 bg-white/[0.03] px-2.5 text-[11px] font-medium text-white/75 transition hover:border-white/30 hover:text-white disabled:opacity-40"
            >
              CSV Arqueos
            </button>
            <StaffIconButton
              label="Recargar ventas"
              disabled={refreshing || loading}
              onClick={() => void load()}
            >
              <CariIcon name="refresh" size={17} className={refreshing ? "animate-spin" : undefined} />
            </StaffIconButton>
          </div>
        </div>
      </header>

      {loading ? (
        <div className="flex min-h-0 flex-1 items-center justify-center gap-2 text-[13px] text-white/40">
          <Spinner /> Cargando ventas…
        </div>
      ) : (
        <div className="cari-scroll-ghost grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto overscroll-contain pr-1 md:grid-cols-2 lg:grid-cols-3 lg:gap-3 lg:overflow-hidden lg:pr-0">
          <section className="flex min-h-[12rem] min-w-0 flex-col lg:min-h-0 lg:overflow-hidden">
            <div className="flex shrink-0 items-center justify-between gap-2 pb-2">
              <h2 className="font-display text-[15px] uppercase leading-none tracking-tight">Por estado</h2>
              <Badge tone="neutral">{estados.length}</Badge>
            </div>
            {estados.length === 0 ? (
              <EmptyState
                icon="bag"
                title="Sin datos"
                description="Cuando entren pedidos, el recuento por estado aparece acá."
                className="min-h-0 flex-1"
              />
            ) : (
              <ul className="cari-scroll-ghost min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain pr-1">
                {estados.map(([estado, n]) => (
                  <li key={estado}>
                    <div className="flex items-center justify-between gap-3 py-1.5 text-[13px]">
                      <span className="min-w-0 truncate text-white/70">
                        {ESTADO_LABELS[estado as PedidoEstado] || estado}
                      </span>
                      <span className="shrink-0 tabular-nums text-white">{n}</span>
                    </div>
                    <div className="h-px bg-white/10">
                      <div
                        className="h-px bg-[var(--color-orange)]/70"
                        style={{ width: stats.estadoMax ? `${(n / stats.estadoMax) * 100}%` : "0%" }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="flex min-h-[12rem] min-w-0 flex-col lg:min-h-0 lg:overflow-hidden">
            <div className="flex shrink-0 items-center justify-between gap-2 pb-2">
              <h2 className="font-display text-[15px] uppercase leading-none tracking-tight">Top ítems</h2>
              <Badge tone="neutral">7 días</Badge>
            </div>
            {stats.top.length === 0 ? (
              <EmptyState
                icon="bag"
                title="Sin datos"
                description="Los platos más pedidos de la semana se listan acá."
                className="min-h-0 flex-1"
              />
            ) : (
              <ul className="cari-scroll-ghost min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1">
                {stats.top.map((t) => (
                  <li
                    key={t.title}
                    className="flex items-baseline justify-between gap-3 border-b border-white/[0.06] py-2.5 text-[13px]"
                  >
                    <span className="min-w-0 truncate text-white/80">{t.title}</span>
                    <span className="shrink-0 tabular-nums text-white/55">
                      <span className="text-[var(--color-orange)]">{t.qty}×</span>
                      <span className="ml-2">${t.usd.toFixed(2)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="flex min-h-[12rem] min-w-0 flex-col md:col-span-2 lg:col-span-1 lg:min-h-0 lg:overflow-hidden">
            <div className="flex shrink-0 items-center justify-between gap-2 pb-2">
              <h2 className="font-display text-[15px] uppercase leading-none tracking-tight">Cierres de caja</h2>
              <Badge tone="neutral">{cierres.length}</Badge>
            </div>
            {cierres.length === 0 ? (
              <EmptyState
                icon="bag"
                title="Sin arqueos"
                description="Los turnos abiertos y cerrados desde /pos aparecen acá."
                className="min-h-0 flex-1"
              />
            ) : (
              <ul className="cari-scroll-ghost min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1">
                {cierres.map((c) => {
                  const diff = Number(c.diferencia_usd ?? 0);
                  const isOpen = c.estado === "abierto";
                  const tone = isOpen
                    ? "orange"
                    : Math.abs(diff) < 0.01
                      ? "green"
                      : diff > 0
                        ? "orange"
                        : "red";
                  const label = isOpen
                    ? "Abierto"
                    : Math.abs(diff) < 0.01
                      ? "Cuadrado"
                      : diff > 0
                        ? `+$${diff.toFixed(2)}`
                        : `-$${Math.abs(diff).toFixed(2)}`;
                  const dt = new Intl.DateTimeFormat("es-VE", {
                    timeZone: "America/Caracas",
                    day: "2-digit",
                    month: "2-digit",
                    hour: "2-digit",
                    minute: "2-digit",
                  }).format(new Date(c.cerrado_at || c.abierto_at));
                  return (
                    <li
                      key={c.id}
                      className="flex items-center justify-between gap-3 border-b border-white/[0.06] py-2.5 text-[12px]"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-white/85">
                          {c.cerrado_por_nombre || c.abierto_por_nombre || "Staff"}
                        </p>
                        <p className="text-[11px] text-white/40">
                          {dt}
                          {!isOpen && c.total_contado_usd != null
                            ? ` · $${Number(c.total_contado_usd).toFixed(2)}`
                            : ""}
                        </p>
                      </div>
                      <Badge tone={tone}>{label}</Badge>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}

      <p className="shrink-0 pt-2 text-[11px] text-white/35">
        Totales en USD · zona America/Caracas · excluye cancelados / no disponibles.
      </p>
    </div>
  );
}
