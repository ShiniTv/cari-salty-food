import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { formatPrice } from "../../data/menu";
import { useBrand } from "../../lib/useBrand";
import { Badge, EmptyState, Spinner } from "./ui";
import { StaffIconButton } from "../staff/StaffHeader";
import { StaffTotal } from "../staff/StaffTotal";
import { CariIcon } from "../ui/CariIcon";
import { GmSalesSkeleton } from "../ui/Skeletons";
import { useUsdVesRate } from "../../lib/useUsdVesRate";
import {
  esFechaValida,
  fetchExportacionVentas,
  fetchResumenVentas,
  TIPO_MOVIMIENTO_LABELS,
  type ReporteVentas,
} from "../../lib/reportes";
import { labelMetodoPago } from "../../lib/pos";
import { ConciliacionReportePanel } from "./ConciliacionReporte";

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

function money(n: number): string {
  return `${n < 0 ? "-" : ""}${formatPrice(Math.abs(n))}`;
}

export function SalesDashboard({
  supabase,
  onOpenPedido,
}: {
  supabase: SupabaseClient<Database>;
  onOpenPedido?: (codigo: string) => void;
}) {
  const [resumen, setResumen] = useState<ReporteVentas | null>(null);
  const requestSeq = useRef(0);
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

  const windowRange = useMemo(() => {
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
  }, [exportRange, desde, hasta]);

  const load = useCallback(async (silent = false) => {
    const seq = ++requestSeq.current;
    if (!silent) setRefreshing(true);
    setLoadError(null);
    try {
      if (!esFechaValida(windowRange.desde) || !esFechaValida(windowRange.hasta) || windowRange.desde > windowRange.hasta) {
        throw new Error("Rango de fechas inválido.");
      }
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error("Sesión expirada. Recargá el panel.");

      const [ventas, cajaRes] = await Promise.all([
        fetchResumenVentas(windowRange.desde, windowRange.hasta, token),
        supabase
          .from("caja_turnos")
          .select("*")
          .gte("abierto_at", `${windowRange.desde}T00:00:00-04:00`)
          .lte("abierto_at", `${windowRange.hasta}T23:59:59.999-04:00`)
          .order("abierto_at", { ascending: false })
          .limit(30),
      ]);
      if (seq !== requestSeq.current) return;
      setResumen(ventas);
      if (cajaRes.error) setLoadError(cajaRes.error.message);
      else setCierres((cajaRes.data as unknown as CajaTurnoRow[]) || []);
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setResumen(null);
      setLoadError(err instanceof Error ? err.message : "No pudimos cargar las ventas.");
    } finally {
      if (seq === requestSeq.current) {
        setRefreshing(false);
        setLoading(false);
      }
    }
  }, [supabase, windowRange.desde, windowRange.hasta]);

  useEffect(() => {
    void load();
    return () => {
      requestSeq.current += 1;
    };
  }, [load]);

  const cobrados = resumen?.recientes ?? [];

  const stats = useMemo(() => {
    const estados = (resumen?.por_estado ?? []).filter((e) => e.count > 0);
    return {
      usd: resumen?.total_usd ?? 0,
      bs: resumen?.total_bs ?? 0,
      count: resumen?.pedidos ?? 0,
      ticket: resumen?.ticket_promedio ?? 0,
      estados,
      estadoMax: Math.max(0, ...estados.map((e) => e.count)),
      top: resumen?.top_items ?? [],
    };
  }, [resumen]);

  const estados = stats.estados.map((e) => [e.estado, e.count] as [string, number]);

  async function runVentasExport(format: "excel" | "pdf") {
    setExporting(format);
    setExportError(null);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error("Sesión expirada. Recargá el panel.");

      const win = windowRange;
      const data = await fetchExportacionVentas<VentasExportPedido, VentasExportTurno>(
        win.desde,
        win.hasta,
        token,
      );
      const payload = {
        brand,
        periodoLabel: win.label,
        ...data,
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
            <p className="text-[13px] text-white/55">
              <span className="font-display text-xl tabular-nums leading-none text-white">{stats.count}</span>
              <span className="ml-1.5">cobrados</span>
              {stats.ticket > 0 && (
                <span className="ml-2 text-white/55">ticket {formatPrice(stats.ticket)}</span>
              )}
            </p>
            <p className="mt-1 text-[12px] text-white/55">
              {windowRange.label} · {money(stats.usd)} neto
              {resumen && (
                <span className="ml-2">
                  Cobros {money(resumen.cobros_usd)} · Devoluciones y ajustes{" "}
                  {money(resumen.devoluciones_usd + resumen.ajustes_historicos_usd)}
                </span>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <StaffTotal
              usdAmount={stats.usd}
              tasa={stats.bs ? usdVes : null}
              storedBs={stats.bs || null}
              usdClassName="font-display text-lg leading-none text-[var(--color-orange)] tabular-nums"
              bsClassName="mt-0.5 text-[12px] font-semibold tabular-nums text-white/70"
            />
            <button
              type="button"
              disabled={loading || exporting !== null || !resumen}
              onClick={() => void runVentasExport("excel")}
              className="inline-flex h-8 items-center gap-1.5 border border-[var(--color-orange)]/50 bg-[var(--color-orange)]/15 px-2.5 text-[11px] font-semibold text-white transition hover:bg-[var(--color-orange)]/25 disabled:opacity-40"
            >
              {exporting === "excel" ? <Spinner /> : null}
              Excel (.xlsx)
            </button>
            <button
              type="button"
              disabled={loading || exporting !== null || !resumen}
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
          <span className="text-white/55 uppercase tracking-wider">Período:</span>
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

      {!loading && resumen && (
        <div className="mb-2.5 shrink-0">
          <ConciliacionReportePanel conciliacion={resumen.conciliacion} />
          {resumen.por_metodo.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-white/70" aria-label="Ingresos por método de pago">
              {resumen.por_metodo.map((m) => (
                <li key={m.metodo}>
                  {labelMetodoPago(m.metodo)}: <span className="tabular-nums text-white">{money(m.total_usd)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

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
                        {estado === "eliminado" ? "Eliminado" : ESTADO_LABELS[estado as PedidoEstado] || estado}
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
              <Badge tone="neutral">{windowRange.label}</Badge>
            </div>
            {stats.top.length === 0 ? (
              <EmptyState
                icon="bag"
                title="Sin datos"
                description="Los platos más pedidos del período se listan acá."
                className="lg:min-h-0 lg:flex-1"
              />
            ) : (
              <ul className="lg:cari-scroll-ghost lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain lg:pr-1">
                {stats.top.map((t) => (
                  <li
                    key={t.clave}
                    className="flex items-baseline justify-between gap-3 border-b border-white/[0.06] py-2.5 text-[13px]"
                  >
                    <span className="min-w-0 truncate text-white/85">{t.title}</span>
                    <span className="shrink-0 tabular-nums text-white/70">
                      <span className="text-[var(--color-orange)]">{t.qty}×</span>
                      <span className="ml-2">{formatPrice(t.usd)}</span>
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
                        ? `+${formatPrice(diff)}`
                        : `-${formatPrice(Math.abs(diff))}`;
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
                            ? ` · ${formatPrice(Number(c.total_contado_usd))}`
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

      {cobrados.length > 0 && (
        <div className="shrink-0 border-t border-white/10 pt-2">
          <p className="mb-1 text-[11px] uppercase tracking-[0.14em] text-white/55">
            Últimos movimientos del período ({cobrados.length} de {resumen?.movimientos ?? 0})
          </p>
          <ul className="cari-scroll-ghost flex max-h-28 gap-2 overflow-x-auto pb-1">
            {cobrados.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => onOpenPedido?.(p.codigo)}
                  className="min-h-11 border border-white/10 px-2.5 text-left text-[12px] text-white/80 hover:border-[var(--color-orange)]/50"
                >
                  <span className="font-semibold text-white">{p.codigo}</span>
                  {p.tipo !== "cobro" && (
                    <span className="ml-2 text-white/55">{TIPO_MOVIMIENTO_LABELS[p.tipo] ?? p.tipo}</span>
                  )}
                  <span className="ml-2 tabular-nums text-[var(--color-orange)]">{money(Number(p.monto_usd))}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="shrink-0 pt-2 text-[11px] text-white/55">
        Totales del registro de pagos por fecha de movimiento · zona America/Caracas · incluye devoluciones.
      </p>
    </div>
  );
}
