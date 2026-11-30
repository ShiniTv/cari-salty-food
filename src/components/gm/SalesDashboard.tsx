import { useCallback, useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { ESTADO_LABELS, type PedidoEstado } from "../../lib/orders";
import type { CajaTurnoRow } from "../../lib/caja";
import {
  buildVentasWorkbook,
  downloadWorkbook,
  type VentasExportPedido,
  type VentasExportTurno,
} from "../../lib/exportExcel";
import { buildVentasReportHtml, printExecutiveReport } from "../../lib/printReport";
import { useBrand } from "../../lib/useBrand";
import { Badge, EmptyState, Spinner } from "./ui";
import { StaffIconButton } from "../staff/StaffHeader";
import { StaffTotal } from "../staff/StaffTotal";
import { CariIcon } from "../ui/CariIcon";
import { GmSalesSkeleton } from "../ui/Skeletons";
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
  const [exportRange, setExportRange] = useState<"hoy" | "7d" | "mes" | "custom">("mes");
  const [desde, setDesde] = useState<string>(() => `${caracasDate(new Date()).slice(0, 7)}-01`);
  const [hasta, setHasta] = useState<string>(() => caracasDate(new Date()));
  const [exporting, setExporting] = useState<"excel" | "pdf" | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const usdVes = useUsdVesRate();
  const brand = useBrand();

  const load = useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true);
    setLoadError(null);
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
    const firstErr = pedRes.error || cajaRes.error;
    if (firstErr) {
      setLoadError(firstErr.message);
    }
    if (!pedRes.error) setPedidos((pedRes.data as PedidoRow[]) || []);
    if (!cajaRes.error) setCierres((cajaRes.data as unknown as CajaTurnoRow[]) || []);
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

  function resolveExportWindow(): { desde: string; hasta: string; label: string } {
    const today = caracasDate(new Date());
    if (exportRange === "hoy") return { desde: today, hasta: today, label: `Hoy (${today})` };
    if (exportRange === "7d") {
      const start = daysAgoCaracas(6);
      return { desde: start, hasta: today, label: `${start} al ${today}` };
    }
    if (exportRange === "mes") {
      const start = `${today.slice(0, 7)}-01`;
      return { desde: start, hasta: today, label: `${start} al ${today}` };
    }
    return { desde, hasta, label: `${desde} al ${hasta}` };
  }

  async function runVentasExport(format: "excel" | "pdf") {
    setExporting(format);
    setExportError(null);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error("Sesión expirada. Recargá el panel.");

      const win = resolveExportWindow();
      const res = await fetch(
        `/api/gm/reportes/ventas?desde=${encodeURIComponent(win.desde)}&hasta=${encodeURIComponent(win.hasta)}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const json = (await res.json().catch(() => null)) as {
        pedidos?: VentasExportPedido[];
        turnos?: VentasExportTurno[];
        error?: string;
      } | null;
      if (!res.ok || !json) throw new Error(json?.error || "No pudimos generar el reporte.");

      const payload = {
        brand,
        periodoLabel: win.label,
        pedidos: json.pedidos ?? [],
        turnos: json.turnos ?? [],
      };

      if (format === "excel") {
        const wb = await buildVentasWorkbook(payload);
        await downloadWorkbook(wb, `reporte-ventas-${win.desde}_a_${win.hasta}.xlsx`);
      } else {
        const html = buildVentasReportHtml(payload);
        printExecutiveReport(html);
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : "Error exportando reporte");
    } finally {
      setExporting(null);
    }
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
              disabled={loading || exporting !== null}
              onClick={() => void runVentasExport("excel")}
              className="inline-flex h-8 items-center gap-1.5 border border-[var(--color-orange)]/50 bg-[var(--color-orange)]/15 px-2.5 text-[11px] font-semibold text-white transition hover:bg-[var(--color-orange)]/25 disabled:opacity-40"
            >
              {exporting === "excel" ? <Spinner /> : null}
              Excel (.xlsx)
            </button>
            <button
              type="button"
              disabled={loading || exporting !== null}
              onClick={() => void runVentasExport("pdf")}
              className="inline-flex h-8 items-center gap-1.5 border border-white/15 bg-white/[0.04] px-2.5 text-[11px] font-semibold text-white/85 transition hover:border-white/35 hover:text-white disabled:opacity-40"
            >
              {exporting === "pdf" ? <Spinner /> : null}
              PDF / Imprimir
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
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-white/40 uppercase tracking-wider">Período reporte:</span>
          {(
            [
              ["hoy", "Hoy"],
              ["7d", "7 días"],
              ["mes", "Este mes"],
              ["custom", "Personalizado"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setExportRange(id)}
              className={`h-7 border px-2 transition ${
                exportRange === id
                  ? "border-[var(--color-orange)] bg-[var(--color-orange)]/15 font-semibold text-white"
                  : "border-white/10 bg-white/[0.02] text-white/55 hover:text-white"
              }`}
            >
              {label}
            </button>
          ))}
          {exportRange === "custom" && (
            <>
              <input
                type="date"
                value={desde}
                onChange={(e) => setDesde(e.target.value)}
                aria-label="Desde"
                className="h-9 border border-white/15 bg-black/40 px-2 text-base text-white sm:h-7 sm:text-[11px]"
              />
              <span className="text-white/35">a</span>
              <input
                type="date"
                value={hasta}
                onChange={(e) => setHasta(e.target.value)}
                aria-label="Hasta"
                className="h-9 border border-white/15 bg-black/40 px-2 text-base text-white sm:h-7 sm:text-[11px]"
              />
            </>
          )}
          {exportError && <span className="text-red-300">{exportError}</span>}
        </div>
        {loadError && (
          <div className="mt-2 flex items-center justify-between gap-2 border border-red-400/35 bg-red-500/10 px-3 py-1.5 text-[12px] text-red-200" role="alert">
            <span>{loadError}</span>
            <button type="button" onClick={() => void load()} className="font-semibold underline hover:text-white">
              Reintentar
            </button>
          </div>
        )}
      </header>

      {loading ? (
        <GmSalesSkeleton />
      ) : (
        <div className="cari-scroll-ghost grid min-h-0 flex-1 grid-cols-1 gap-5 overflow-y-auto overscroll-contain pb-[max(1.25rem,env(safe-area-inset-bottom))] md:grid-cols-2 lg:grid-cols-3 lg:gap-3 lg:overflow-hidden lg:pb-0">
          <section className="flex min-w-0 flex-col lg:min-h-0 lg:overflow-hidden">
            <div className="flex shrink-0 items-center justify-between gap-2 pb-2">
              <h2 className="font-display text-[15px] uppercase leading-none tracking-tight">Por estado</h2>
              <Badge tone="neutral">{estados.length}</Badge>
            </div>
            {estados.length === 0 ? (
              <EmptyState
                icon="bag"
                title="Sin datos"
                description="Cuando entren pedidos, el recuento por estado aparece acá."
                className="lg:min-h-0 lg:flex-1"
              />
            ) : (
              <ul className="space-y-1 lg:cari-scroll-ghost lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain lg:pr-1">
                {estados.map(([estado, n]) => (
                  <li key={estado}>
                    <div className="flex items-center justify-between gap-3 py-1.5 text-[13px]">
                      <span className="min-w-0 truncate text-white/80">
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

          <section className="flex min-w-0 flex-col lg:min-h-0 lg:overflow-hidden">
            <div className="flex shrink-0 items-center justify-between gap-2 pb-2">
              <h2 className="font-display text-[15px] uppercase leading-none tracking-tight">Top ítems</h2>
              <Badge tone="neutral">7 días</Badge>
            </div>
            {stats.top.length === 0 ? (
              <EmptyState
                icon="bag"
                title="Sin datos"
                description="Los platos más pedidos de la semana se listan acá."
                className="lg:min-h-0 lg:flex-1"
              />
            ) : (
              <ul className="lg:cari-scroll-ghost lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain lg:pr-1">
                {stats.top.map((t) => (
                  <li
                    key={t.title}
                    className="flex items-baseline justify-between gap-3 border-b border-white/[0.06] py-2.5 text-[13px]"
                  >
                    <span className="min-w-0 truncate text-white/85">{t.title}</span>
                    <span className="shrink-0 tabular-nums text-white/70">
                      <span className="text-[var(--color-orange)]">{t.qty}×</span>
                      <span className="ml-2">${t.usd.toFixed(2)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="flex min-w-0 flex-col md:col-span-2 lg:col-span-1 lg:min-h-0 lg:overflow-hidden">
            <div className="flex shrink-0 items-center justify-between gap-2 pb-2">
              <h2 className="font-display text-[15px] uppercase leading-none tracking-tight">Cierres de caja</h2>
              <Badge tone="neutral">{cierres.length}</Badge>
            </div>
            {cierres.length === 0 ? (
              <EmptyState
                icon="bag"
                title="Sin arqueos"
                description="Los turnos abiertos y cerrados desde /pos aparecen acá."
                className="lg:min-h-0 lg:flex-1"
              />
            ) : (
              <ul className="lg:cari-scroll-ghost lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain lg:pr-1">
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
