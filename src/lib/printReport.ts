import { defaultOutputBrand } from "./brand";
import { ESTADO_LABELS, type PedidoEstado } from "./orders";
import { labelMetodoPago, TIPO_LABELS } from "./pos";
import { escapeHtml } from "./printTicket";
import { formatVes } from "./money";
import type { ContabilidadWorkbookInput, VentasWorkbookInput } from "./exportExcel";
import {
  lineasConciliacion,
  TIPO_MOVIMIENTO_LABELS,
  type ConciliacionReporte,
  type ReportePago,
} from "./reportes";

function conciliacionHtml(c?: ConciliacionReporte): string {
  if (!c) return "";
  const rows = lineasConciliacion(c)
    .map(
      (l) => `<tr${l.total ? ' class="total-row"' : ""}>
        <td>${escapeHtml(l.concepto)}</td>
        <td class="num">${fmtUsd(l.monto)}</td>
        <td>${escapeHtml(l.explicacion)}</td>
      </tr>`,
    )
    .join("");
  return `<h2>Conciliación con el reporte anterior</h2>
    <table>
      <thead><tr><th>Concepto</th><th class="num">USD</th><th>Explicación</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
}

const EXCLUDED_ESTADOS = new Set(["cancelado", "no_disponible"]);

function fmtUsd(n: number): string {
  return `$${n.toFixed(2)}`;
}

function fmtDateTimeVe(iso: string | null | undefined): string {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat("es-VE", {
      timeZone: "America/Caracas",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function reportShell(
  accentHex: string,
  razonSocial: string,
  rif: string,
  title: string,
  periodoLabel: string,
  bodyHtml: string,
): string {
  const safeAccent = /^#[0-9a-fA-F]{6}$/.test(accentHex) ? accentHex : "#e85d04";
  const generated = fmtDateTimeVe(new Date().toISOString());

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)} — ${escapeHtml(periodoLabel)}</title>
<style>
  @page { size: A4 portrait; margin: 14mm 12mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    font-size: 11px;
    line-height: 1.45;
    color: #18181b;
    background: #fff;
  }
  .header {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    border-bottom: 3px solid ${safeAccent};
    padding-bottom: 10px;
    margin-bottom: 16px;
  }
  .brand { font-size: 18px; font-weight: 800; letter-spacing: 0.02em; text-transform: uppercase; }
  .rif { font-size: 11px; color: #52525b; font-weight: 600; margin-top: 2px; }
  .doc-meta { text-align: right; }
  .doc-title { font-size: 14px; font-weight: 800; color: #111114; text-transform: uppercase; }
  .doc-sub { font-size: 10px; color: #52525b; margin-top: 2px; }
  .kpis {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 8px;
    margin-bottom: 16px;
  }
  .kpi {
    border: 1px solid #e4e4e7;
    background: #fafafa;
    padding: 9px 10px;
  }
  .kpi-label { font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #71717a; }
  .kpi-val { font-size: 17px; font-weight: 800; margin-top: 3px; font-variant-numeric: tabular-nums; color: #111114; }
  .kpi-sub { font-size: 9.5px; color: #71717a; margin-top: 2px; }
  h2 {
    font-size: 11px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: #111114;
    background: #f4f4f5;
    border-left: 3px solid ${safeAccent};
    padding: 5px 8px;
    margin: 16px 0 8px;
    page-break-after: avoid;
  }
  .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 8px; font-size: 10px; }
  th {
    text-align: left;
    background: #18181b;
    color: #fff;
    font-weight: 700;
    padding: 5px 6px;
    font-size: 9.5px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  td { padding: 5px 6px; border-bottom: 1px solid #e4e4e7; vertical-align: top; }
  tr:nth-child(even) td { background: #fafafa; }
  tr.total-row td {
    background: #ececef !important;
    font-weight: 800;
    border-top: 2px solid #18181b;
    border-bottom: 2px solid #18181b;
  }
  .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .pos { color: #15803d; font-weight: 700; }
  .neg { color: #b91c1c; font-weight: 700; }
  .footer {
    margin-top: 20px;
    padding-top: 8px;
    border-top: 1px solid #d4d4d8;
    font-size: 9px;
    color: #71717a;
    display: flex;
    justify-content: space-between;
  }
</style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">${escapeHtml(razonSocial)}</div>
      ${rif ? `<div class="rif">RIF: ${escapeHtml(rif)}</div>` : ""}
    </div>
    <div class="doc-meta">
      <div class="doc-title">${escapeHtml(title)}</div>
      <div class="doc-sub">Período: ${escapeHtml(periodoLabel)}</div>
      <div class="doc-sub">Emitido: ${escapeHtml(generated)}</div>
    </div>
  </div>
  ${bodyHtml}
  <div class="footer">
    <span>${escapeHtml(razonSocial)}${rif ? ` · RIF ${escapeHtml(rif)}` : ""}</span>
    <span>Reporte administrativo interno</span>
  </div>
</body>
</html>`;
}

function pagosHtml(pagos?: ReportePago[], total?: number): string {
  if (!pagos) return "";
  const rows = pagos
    .map(
      (p) => `<tr>
        <td>${escapeHtml(fmtDateTimeVe(p.created_at))}</td>
        <td>${escapeHtml(p.pedido_codigo)}</td>
        <td>${escapeHtml(TIPO_MOVIMIENTO_LABELS[p.tipo] || p.tipo)}</td>
        <td>${escapeHtml(p.metodo_pago ? labelMetodoPago(p.metodo_pago) : "Sin método")}</td>
        <td>${escapeHtml(p.referencia || "—")}</td>
        <td class="num">${fmtUsd(Number(p.monto_usd))}</td>
      </tr>`,
    )
    .join("");
  return `<h2>Registro de Pagos (${pagos.length})</h2>
    <table>
      <thead><tr><th>Fecha (VE)</th><th>Pedido</th><th>Movimiento</th><th>Método</th><th>Referencia</th><th class="num">USD</th></tr></thead>
      <tbody>${rows || `<tr><td colspan="6">Sin movimientos</td></tr>`}
      ${total !== undefined ? `<tr class="total-row"><td colspan="5">TOTAL NETO</td><td class="num">${fmtUsd(total)}</td></tr>` : ""}
      </tbody>
    </table>`;
}

/** Builds an A4 executive HTML report for Sales & Cash Shifts (ready for Save as PDF). */
export function buildVentasReportHtml(input: VentasWorkbookInput): string {
  const brand = { ...defaultOutputBrand(), ...(input.brand ?? {}) };
  const sql = input.resumen;
  const effective = input.pedidos.filter((p) => !EXCLUDED_ESTADOS.has(p.estado));
  const cancelled = sql ? sql.pedidos_cancelados : input.pedidos.length - effective.length;
  const effectiveCount = sql ? sql.pedidos : effective.length;
  const totalUsd = sql ? sql.total_usd : effective.reduce((s, p) => s + Number(p.total_estimado || 0), 0);
  const totalBs = sql ? sql.total_bs : effective.reduce((s, p) => s + Number(p.total_bs || 0), 0);
  const avg = sql ? sql.ticket_promedio : effective.length > 0 ? totalUsd / effective.length : 0;

  const byChannel = new Map<string, { count: number; usd: number }>();
  const byMethod = new Map<string, { count: number; usd: number }>();
  const prodMap = new Map<string, { qty: number; rev: number }>();

  const ORIGEN: Record<string, string> = {
    web: "Web",
    pos: "Caja POS",
    salon: "Salón",
    eliminado: "Pedido eliminado",
  };
  if (sql) {
    for (const c of sql.por_canal) byChannel.set(ORIGEN[c.clave] || c.clave, { count: c.count, usd: c.usd });
    for (const m of sql.por_metodo) {
      byMethod.set(m.metodo === "sin_especificar" ? "Sin método" : labelMetodoPago(m.metodo), {
        count: m.count,
        usd: m.total_usd,
      });
    }
    for (const p of sql.productos) prodMap.set(p.title, { qty: p.qty, rev: p.usd });
  }
  for (const p of sql ? [] : effective) {
    const u = Number(p.total_estimado || 0);
    const ch = ORIGEN[p.origen || "web"] || p.origen || "Web";
    const mt = p.metodo_pago ? labelMetodoPago(p.metodo_pago) : "Sin método";
    byChannel.set(ch, { count: (byChannel.get(ch)?.count ?? 0) + 1, usd: (byChannel.get(ch)?.usd ?? 0) + u });
    byMethod.set(mt, { count: (byMethod.get(mt)?.count ?? 0) + 1, usd: (byMethod.get(mt)?.usd ?? 0) + u });
    if (Array.isArray(p.items_json)) {
      for (const raw of p.items_json) {
        const l = raw as Record<string, unknown>;
        const title = String(l.title || l.id || "Ítem");
        const qty = Number(l.qty) || 1;
        const rev = qty * (Number(l.price) || 0);
        const cur = prodMap.get(title) ?? { qty: 0, rev: 0 };
        cur.qty += qty;
        cur.rev += rev;
        prodMap.set(title, cur);
      }
    }
  }

  const segTable = (map: Map<string, { count: number; usd: number }>) => {
    const rows = [...map.entries()]
      .sort((a, b) => b[1].usd - a[1].usd)
      .map(
        ([k, v]) => `<tr>
          <td>${escapeHtml(k)}</td>
          <td class="num">${v.count}</td>
          <td class="num">${fmtUsd(v.usd)}</td>
          <td class="num">${totalUsd > 0 ? `${((v.usd / totalUsd) * 100).toFixed(1)}%` : "0%"}</td>
        </tr>`,
      )
      .join("");
    return `<table>
      <thead><tr><th>Segmento</th><th class="num">Ped.</th><th class="num">USD</th><th class="num">%</th></tr></thead>
      <tbody>${rows || `<tr><td colspan="4">Sin datos</td></tr>`}</tbody>
    </table>`;
  };

  const topProducts = [...prodMap.entries()]
    .sort((a, b) => b[1].rev - a[1].rev)
    .slice(0, 15)
    .map(
      ([title, v], i) => `<tr>
        <td>${i + 1}</td>
        <td>${escapeHtml(title)}</td>
        <td class="num">${v.qty}</td>
        <td class="num">${fmtUsd(v.rev)}</td>
      </tr>`,
    )
    .join("");

  const turnosRows = (input.turnos ?? [])
    .slice(0, 15)
    .map(
      (t) => `<tr>
        <td>${escapeHtml(fmtDateTimeVe(t.abierto_at))}</td>
        <td>${escapeHtml(t.cerrado_at ? fmtDateTimeVe(t.cerrado_at) : "Abierto")}</td>
        <td class="num">${t.esperado_usd != null ? fmtUsd(Number(t.esperado_usd)) : "—"}</td>
        <td class="num">${t.contado_usd != null ? fmtUsd(Number(t.contado_usd)) : "—"}</td>
        <td class="num ${t.diferencia_usd != null && Number(t.diferencia_usd) < 0 ? "neg" : "pos"}">${
          t.diferencia_usd != null ? fmtUsd(Number(t.diferencia_usd)) : "—"
        }</td>
        <td>${escapeHtml(t.notas_cierre || "")}</td>
      </tr>`,
    )
    .join("");

  const recentPedidos = input.pedidos
    .slice(0, 40)
    .map(
      (p) => `<tr>
        <td><strong>${escapeHtml(p.codigo)}</strong></td>
        <td>${escapeHtml(fmtDateTimeVe(p.created_at))}</td>
        <td>${escapeHtml(p.tipo ? TIPO_LABELS[p.tipo as keyof typeof TIPO_LABELS] ?? p.tipo : "")}</td>
        <td>${escapeHtml(p.nombre_cliente || "—")}</td>
        <td>${escapeHtml(ESTADO_LABELS[p.estado as PedidoEstado] ?? p.estado)}</td>
        <td>${escapeHtml(p.metodo_pago ? labelMetodoPago(p.metodo_pago) : "—")}</td>
        <td class="num">${fmtUsd(Number(p.total_estimado || 0))}</td>
      </tr>`,
    )
    .join("");

  const body = `
    <div class="kpis">
      <div class="kpi">
        <div class="kpi-label">Ingresos (USD)</div>
        <div class="kpi-val">${fmtUsd(totalUsd)}</div>
        <div class="kpi-sub">${effectiveCount} pedidos efectivos${sql ? " · neto de devoluciones" : ""}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Ingresos (Bs)</div>
        <div class="kpi-val">Bs ${formatVes(totalBs)}</div>
        <div class="kpi-sub">Total registrado en bolívares</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Ticket Promedio</div>
        <div class="kpi-val">${fmtUsd(avg)}</div>
        <div class="kpi-sub">Por pedido efectivo</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Cancelados / N.D.</div>
        <div class="kpi-val">${cancelled}</div>
        <div class="kpi-sub">${sql ? "Cobrados en el período" : `De ${input.pedidos.length} recibidos`}</div>
      </div>
    </div>

    <div class="grid-2">
      <div>
        <h2>Ventas por Canal</h2>
        ${segTable(byChannel)}
      </div>
      <div>
        <h2>Ventas por Método de Pago</h2>
        ${segTable(byMethod)}
      </div>
    </div>

    <h2>Top Productos Vendidos</h2>
    <table>
      <thead><tr><th>#</th><th>Producto</th><th class="num">Unidades</th><th class="num">Ingresos USD</th></tr></thead>
      <tbody>${topProducts || `<tr><td colspan="4">Sin ventas en el período</td></tr>`}</tbody>
    </table>

    ${
      turnosRows
        ? `<h2>Arqueos de Caja del Período</h2>
           <table>
             <thead><tr><th>Apertura</th><th>Cierre</th><th class="num">Esp. USD</th><th class="num">Cont. USD</th><th class="num">Dif. USD</th><th>Notas</th></tr></thead>
             <tbody>${turnosRows}</tbody>
           </table>`
        : ""
    }

    <h2>Detalle de Pedidos ${input.pedidos.length > 40 ? `(últimos 40 de ${input.pedidos.length})` : `(${input.pedidos.length})`}</h2>
    <table>
      <thead><tr><th>Código</th><th>Fecha (VE)</th><th>Tipo</th><th>Cliente</th><th>Estado</th><th>Pago</th><th class="num">Total USD</th></tr></thead>
      <tbody>${recentPedidos || `<tr><td colspan="7">Sin pedidos</td></tr>`}</tbody>
    </table>
    ${conciliacionHtml(sql?.conciliacion)}
    ${pagosHtml(input.pagos, sql?.total_usd)}
  `;

  return reportShell(
    brand.colorPrimario,
    brand.razonSocial || brand.nombre,
    brand.rif,
    "Reporte Ejecutivo de Ventas y Caja",
    input.periodoLabel,
    body,
  );
}

/** Builds an A4 executive HTML report for Accounting (ready for Save as PDF). */
export function buildContabilidadReportHtml(input: ContabilidadWorkbookInput): string {
  const brand = { ...defaultOutputBrand(), ...(input.brand ?? {}) };
  const margen = input.ingresosUsd > 0 ? (input.resultadoNetoUsd / input.ingresosUsd) * 100 : 0;

  const metodoRows = (input.porMetodo ?? [])
    .slice()
    .sort((a, b) => b.total_usd - a.total_usd)
    .map((m) => `<tr><td>${escapeHtml(labelMetodoPago(m.metodo))}</td><td class="num">${m.count}</td><td class="num">${fmtUsd(m.total_usd)}</td></tr>`)
    .join("");

  const catRows = Object.entries(input.gastosPorCategoria)
    .sort((a, b) => b[1] - a[1])
    .map(([cat, amount]) => {
      const pct = input.gastosUsd > 0 ? `${((amount / input.gastosUsd) * 100).toFixed(1)}%` : "0%";
      return `<tr><td>${escapeHtml(cat)}</td><td class="num">${fmtUsd(amount)}</td><td class="num">${pct}</td></tr>`;
    })
    .join("");

  const gastoRows = input.gastos
    .slice(0, 50)
    .map(
      (g) => `<tr>
        <td>${escapeHtml(g.fecha)}</td>
        <td>${escapeHtml(g.categoria)}</td>
        <td>${escapeHtml(g.concepto)}</td>
        <td>${escapeHtml(g.metodo_pago)}</td>
        <td class="num">${fmtUsd(Number(g.monto_usd || 0))}</td>
      </tr>`,
    )
    .join("");

  const facRows = input.facturas
    .slice(0, 30)
    .map((f) => {
      const total = Number(f.monto_usd || 0);
      const pagado = Number(f.monto_pagado_usd || 0);
      return `<tr>
        <td>${escapeHtml(f.proveedores?.nombre || "Proveedor")}</td>
        <td>${escapeHtml(f.numero || "S/N")}</td>
        <td>${escapeHtml(f.fecha_emision)}</td>
        <td>${escapeHtml(f.estado)}</td>
        <td class="num">${fmtUsd(total)}</td>
        <td class="num">${fmtUsd(Math.max(0, total - pagado))}</td>
      </tr>`;
    })
    .join("");

  const body = `
    <div class="kpis">
      <div class="kpi">
        <div class="kpi-label">Ingresos</div>
        <div class="kpi-val pos">${fmtUsd(input.ingresosUsd)}</div>
        <div class="kpi-sub">${input.ingresosPedidos} pedidos cobrados</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Gastos</div>
        <div class="kpi-val neg">${fmtUsd(input.gastosUsd)}</div>
        <div class="kpi-sub">${input.egresosCount ?? input.gastos.length} egresos registrados</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Resultado Neto</div>
        <div class="kpi-val ${input.resultadoNetoUsd >= 0 ? "pos" : "neg"}">${fmtUsd(input.resultadoNetoUsd)}</div>
        <div class="kpi-sub">Margen operativo: ${margen.toFixed(1)}%</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Por Pagar</div>
        <div class="kpi-val">${fmtUsd(input.porPagarUsd)}</div>
        <div class="kpi-sub">${input.porPagarFacturas} facturas pendientes</div>
      </div>
    </div>

    ${
      metodoRows
        ? `<h2>Ingresos por Método de Pago</h2>
           <table>
             <thead><tr><th>Método</th><th class="num">Mov.</th><th class="num">Neto USD</th></tr></thead>
             <tbody>${metodoRows}</tbody>
           </table>`
        : ""
    }

    <h2>Gastos por Categoría</h2>
    <table>
      <thead><tr><th>Categoría</th><th class="num">Monto USD</th><th class="num">% del Gasto</th></tr></thead>
      <tbody>
        ${catRows || `<tr><td colspan="3">Sin gastos en el período</td></tr>`}
        <tr class="total-row"><td>TOTAL GASTOS</td><td class="num">${fmtUsd(input.gastosUsd)}</td><td class="num">${input.gastosUsd > 0 ? "100.0%" : "0%"}</td></tr>
      </tbody>
    </table>

    <h2>Libro de Gastos ${input.gastos.length > 50 ? `(primeros 50 de ${input.gastos.length})` : `(${input.gastos.length})`}</h2>
    <table>
      <thead><tr><th>Fecha</th><th>Categoría</th><th>Concepto</th><th>Método</th><th class="num">USD</th></tr></thead>
      <tbody>${gastoRows || `<tr><td colspan="5">Sin registros</td></tr>`}</tbody>
    </table>

    ${
      facRows
        ? `<h2>Facturas de Proveedores (${input.facturas.length})</h2>
           <table>
             <thead><tr><th>Proveedor</th><th>N°</th><th>Emisión</th><th>Estado</th><th class="num">Total</th><th class="num">Saldo</th></tr></thead>
             <tbody>${facRows}</tbody>
           </table>`
        : ""
    }
    ${conciliacionHtml(input.conciliacion)}
    ${pagosHtml(input.pagos, input.ingresosUsd)}
  `;

  return reportShell(
    brand.colorPrimario,
    brand.razonSocial || brand.nombre,
    brand.rif,
    "Estado de Resultados y Contabilidad",
    input.periodoLabel,
    body,
  );
}

/** Opens the browser print / Save-as-PDF dialog via a hidden iframe (no popup blockers). */
export function printExecutiveReport(html: string): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.setAttribute("aria-hidden", "true");

  const cleanup = () => {
    window.setTimeout(() => iframe.remove(), 500);
  };

  iframe.onload = () => {
    const win = iframe.contentWindow;
    if (!win) {
      cleanup();
      return;
    }
    win.onafterprint = cleanup;
    win.focus();
    win.print();
    window.setTimeout(cleanup, 20_000);
  };

  iframe.srcdoc = html;
  document.body.appendChild(iframe);
}
