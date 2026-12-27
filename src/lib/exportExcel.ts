import type ExcelJS from "exceljs";
import { defaultOutputBrand, type BrandConfig } from "./brand";
import { ESTADO_LABELS, type PedidoEstado } from "./orders";
import { labelMetodoPago, TIPO_LABELS } from "./pos";
import {
  lineasConciliacion,
  TIPO_MOVIMIENTO_LABELS,
  type ConciliacionReporte,
  type ReportePago,
  type ReporteVentas,
} from "./reportes";

export type VentasExportPedido = {
  codigo: string;
  created_at: string;
  origen?: string | null;
  tipo?: string | null;
  mesa?: string | null;
  nombre_cliente?: string | null;
  telefono?: string | null;
  estado: string;
  subtotal?: number | null;
  descuento?: number | null;
  cupon_codigo?: string | null;
  costo_envio?: number | null;
  total_estimado: number;
  tasa_usd_ves?: number | null;
  total_bs?: number | null;
  metodo_pago?: string | null;
  pago_referencia?: string | null;
  items_json: unknown;
  neto_periodo_usd?: number | null;
  neto_periodo_bs?: number | null;
  metodos_libro?: string | null;
};

export type VentasExportTurno = {
  abierto_at: string;
  cerrado_at: string | null;
  estado: string;
  abierto_por_email: string | null;
  cerrado_por_email: string | null;
  fondo_inicial_usd: number;
  fondo_inicial_bs: number;
  esperado_usd: number | null;
  esperado_bs: number | null;
  contado_usd: number | null;
  contado_bs: number | null;
  diferencia_usd: number | null;
  diferencia_bs: number | null;
  notas_cierre: string | null;
};

export type VentasWorkbookInput = {
  brand?: Partial<BrandConfig>;
  periodoLabel: string;
  pedidos: VentasExportPedido[];
  turnos?: VentasExportTurno[];
  pagos?: ReportePago[];
  resumen?: ReporteVentas;
};

export type ContabilidadExportGasto = {
  fecha: string;
  categoria: string;
  concepto: string;
  moneda: string;
  monto_original: number;
  tasa_ves: number | null;
  monto_usd: number;
  metodo_pago: string;
  referencia: string | null;
  notas: string | null;
};

export type ContabilidadExportFactura = {
  numero: string | null;
  fecha_emision: string;
  fecha_vencimiento: string | null;
  monto_usd: number;
  monto_pagado_usd: number;
  estado: string;
  proveedores?: { nombre?: string | null } | null;
};

export type ContabilidadExportProveedor = {
  nombre: string;
  rif: string | null;
  telefono: string | null;
  categoria: string;
  notas: string | null;
};

export type ContabilidadWorkbookInput = {
  brand?: Partial<BrandConfig>;
  periodoLabel: string;
  ingresosUsd: number;
  ingresosPedidos: number;
  gastosUsd: number;
  resultadoNetoUsd: number;
  porPagarUsd: number;
  porPagarFacturas: number;
  gastosPorCategoria: Record<string, number>;
  gastos: ContabilidadExportGasto[];
  facturas: ContabilidadExportFactura[];
  proveedores: ContabilidadExportProveedor[];
  pagos?: ReportePago[];
  conciliacion?: ConciliacionReporte;
  egresosCount?: number;
  porMetodo?: { metodo: string; total_usd: number; count: number }[];
};

const DARK_BG = "FF111114";
const HEADER_BG = "FF1E1E24";
const ZEBRA_BG = "FFF7F7F9";
const TOTAL_BG = "FFECECEF";
const BORDER_COLOR = "FFD4D4D8";
const FMT_USD = "$#,##0.00";
const FMT_BS = '"Bs "#,##0.00';
const FMT_PCT = "0.0%";
const EXCLUDED_ESTADOS = new Set(["cancelado", "no_disponible"]);

function toArgb(hex: string): string {
  const clean = hex.replace("#", "").trim();
  if (/^[0-9a-fA-F]{6}$/.test(clean)) return `FF${clean.toUpperCase()}`;
  return "FFE85D04";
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

function parseLines(raw: unknown): Array<{ title: string; qty: number; price: number }> {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    const r = item as Record<string, unknown>;
    return {
      title: String(r.title || r.id || "Ítem"),
      qty: Number(r.qty) || 1,
      price: Number(r.price) || 0,
    };
  });
}

function addBrandBanner(
  ws: ExcelJS.Worksheet,
  brand: BrandConfig,
  title: string,
  periodoLabel: string,
  colCount: number,
) {
  const accentArgb = toArgb(brand.colorPrimario);
  const lastCol = Math.max(colCount, 4);

  ws.mergeCells(1, 1, 1, lastCol);
  const r1 = ws.getCell(1, 1);
  r1.value = `${brand.razonSocial || brand.nombre}${brand.rif ? `  ·  RIF: ${brand.rif}` : ""}`;
  r1.font = { name: "Calibri", size: 14, bold: true, color: { argb: "FFFFFFFF" } };
  r1.fill = { type: "pattern", pattern: "solid", fgColor: { argb: DARK_BG } };
  r1.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  ws.getRow(1).height = 28;

  ws.mergeCells(2, 1, 2, lastCol);
  const r2 = ws.getCell(2, 1);
  r2.value = `${title}  —  Período: ${periodoLabel}  ·  Generado: ${fmtDateTimeVe(new Date().toISOString())}`;
  r2.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
  r2.fill = { type: "pattern", pattern: "solid", fgColor: { argb: accentArgb } };
  r2.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  ws.getRow(2).height = 20;

  ws.getRow(3).height = 8;
}

function styleTableHeader(row: ExcelJS.Row, colCount: number) {
  row.height = 22;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEADER_BG } };
    cell.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
    cell.border = {
      top: { style: "thin", color: { argb: HEADER_BG } },
      bottom: { style: "medium", color: { argb: DARK_BG } },
      left: { style: "thin", color: { argb: BORDER_COLOR } },
      right: { style: "thin", color: { argb: BORDER_COLOR } },
    };
  }
}

function styleDataRow(row: ExcelJS.Row, colCount: number, isEven: boolean) {
  row.height = 19;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.font = { name: "Calibri", size: 10, color: { argb: "FF18181B" } };
    if (isEven) {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: ZEBRA_BG } };
    }
    cell.border = {
      top: { style: "thin", color: { argb: BORDER_COLOR } },
      bottom: { style: "thin", color: { argb: BORDER_COLOR } },
      left: { style: "thin", color: { argb: BORDER_COLOR } },
      right: { style: "thin", color: { argb: BORDER_COLOR } },
    };
  }
}

function styleTotalRow(row: ExcelJS.Row, colCount: number) {
  row.height = 22;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FF111114" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: TOTAL_BG } };
    cell.border = {
      top: { style: "medium", color: { argb: DARK_BG } },
      bottom: { style: "double", color: { argb: DARK_BG } },
      left: { style: "thin", color: { argb: BORDER_COLOR } },
      right: { style: "thin", color: { argb: BORDER_COLOR } },
    };
  }
}

function setColumnWidths(ws: ExcelJS.Worksheet, widths: number[]) {
  widths.forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });
}

function addSectionTitle(ws: ExcelJS.Worksheet, rowIdx: number, title: string, colSpan: number) {
  ws.mergeCells(rowIdx, 1, rowIdx, colSpan);
  const cell = ws.getCell(rowIdx, 1);
  cell.value = title;
  cell.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FF111114" } };
  cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE4E4E7" } };
  cell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  ws.getRow(rowIdx).height = 21;
}

/**
 * Builds a styled 4-sheet Excel workbook for Sales & Cash Shifts:
 * 1. Resumen Ejecutivo  2. Detalle de Pedidos  3. Ranking de Productos  4. Arqueos de Caja
 */
export async function buildVentasWorkbook(input: VentasWorkbookInput): Promise<ExcelJS.Workbook> {
  const Excel = (await import("exceljs")).default;
  const wb = new Excel.Workbook();
  const brand = { ...defaultOutputBrand(), ...(input.brand ?? {}) };
  wb.creator = brand.nombre;
  wb.created = new Date();

  const effective = input.pedidos.filter((p) => !EXCLUDED_ESTADOS.has(p.estado));
  const sql = input.resumen;
  const cancelled = sql ? sql.pedidos_cancelados : input.pedidos.length - effective.length;
  const effectiveCount = sql ? sql.pedidos : effective.length;
  const totalUsd = sql ? sql.total_usd : effective.reduce((s, p) => s + Number(p.total_estimado || 0), 0);
  const totalBs = sql ? sql.total_bs : effective.reduce((s, p) => s + Number(p.total_bs || 0), 0);
  const avgTicket = sql ? sql.ticket_promedio : effective.length > 0 ? totalUsd / effective.length : 0;

  // ── Sheet 1: Resumen Ejecutivo ──────────────────────────────────────────
  const wsRes = wb.addWorksheet("Resumen Ejecutivo", { views: [{ showGridLines: true }] });
  addBrandBanner(wsRes, brand, "REPORTE EJECUTIVO DE VENTAS Y CAJA", input.periodoLabel, 5);

  addSectionTitle(wsRes, 4, "1. INDICADORES CLAVE DEL PERÍODO", 5);
  const kpiHeader = wsRes.getRow(5);
  kpiHeader.values = ["Indicador", "Valor", "Detalle", "", ""];
  styleTableHeader(kpiHeader, 5);

  const kpis: Array<[string, number, string, string]> = [
    [
      "Ingresos Totales (USD)",
      totalUsd,
      FMT_USD,
      sql ? "Registro de pagos: cobros menos devoluciones y ajustes" : `${effective.length} pedidos efectivos`,
    ],
    [
      "Ingresos Totales (Bs)",
      totalBs,
      FMT_BS,
      sql ? "Según moneda y tasa registradas en cada pago" : "Según tasa BCV registrada por pedido",
    ],
    ["Ticket Promedio (USD)", avgTicket, FMT_USD, "Promedio por pedido efectivo"],
    ["Pedidos Efectivos", effectiveCount, "#,##0", "Excluye cancelados y no disponibles"],
    [
      "Pedidos Cancelados / N.D.",
      cancelled,
      "#,##0",
      sql ? "Pedidos cobrados en el período y luego cancelados" : `De ${input.pedidos.length} recibidos en total`,
    ],
  ];
  kpis.forEach(([label, val, fmt, note], idx) => {
    const r = wsRes.getRow(6 + idx);
    r.values = [label, val, note, "", ""];
    styleDataRow(r, 5, idx % 2 === 1);
    r.getCell(2).numFmt = fmt;
    r.getCell(2).font = { name: "Calibri", size: 10, bold: true };
    wsRes.mergeCells(6 + idx, 3, 6 + idx, 5);
  });

  // Helper for segmented breakdown tables
  const appendSegment = (
    startRow: number,
    title: string,
    groups: Map<string, { count: number; usd: number }>,
  ): number => {
    addSectionTitle(wsRes, startRow, title, 5);
    const hdr = wsRes.getRow(startRow + 1);
    hdr.values = ["Segmento", "Pedidos", "Ingresos (USD)", "% Participación", "Ticket Prom. (USD)"];
    styleTableHeader(hdr, 5);

    const sorted = [...groups.entries()].sort((a, b) => b[1].usd - a[1].usd);
    let rIdx = startRow + 2;
    sorted.forEach(([name, g], i) => {
      const row = wsRes.getRow(rIdx);
      row.values = [
        name,
        g.count,
        g.usd,
        totalUsd > 0 ? g.usd / totalUsd : 0,
        g.count > 0 ? g.usd / g.count : 0,
      ];
      styleDataRow(row, 5, i % 2 === 1);
      row.getCell(2).numFmt = "#,##0";
      row.getCell(3).numFmt = FMT_USD;
      row.getCell(4).numFmt = FMT_PCT;
      row.getCell(5).numFmt = FMT_USD;
      rIdx++;
    });

    const tot = wsRes.getRow(rIdx);
    tot.values = ["TOTAL", effectiveCount, totalUsd, totalUsd > 0 ? 1 : 0, avgTicket];
    styleTotalRow(tot, 5);
    tot.getCell(2).numFmt = "#,##0";
    tot.getCell(3).numFmt = FMT_USD;
    tot.getCell(4).numFmt = FMT_PCT;
    tot.getCell(5).numFmt = FMT_USD;
    return rIdx + 2;
  };

  const byChannel = new Map<string, { count: number; usd: number }>();
  const byTipo = new Map<string, { count: number; usd: number }>();
  const byMethod = new Map<string, { count: number; usd: number }>();

  const ORIGEN_LABELS: Record<string, string> = {
    web: "Web / Catálogo",
    pos: "Caja POS",
    salon: "Salón / Mesero",
  };

  if (sql) {
    for (const c of sql.por_canal) {
      byChannel.set(ORIGEN_LABELS[c.clave] || (c.clave === "eliminado" ? "Pedido eliminado" : c.clave), {
        count: c.count,
        usd: c.usd,
      });
    }
    for (const t of sql.por_tipo) {
      byTipo.set(t.clave ? TIPO_LABELS[t.clave as keyof typeof TIPO_LABELS] ?? t.clave : "Sin modalidad", {
        count: t.count,
        usd: t.usd,
      });
    }
    for (const m of sql.por_metodo) {
      byMethod.set(m.metodo === "sin_especificar" ? "Sin método" : labelMetodoPago(m.metodo), {
        count: m.count,
        usd: m.total_usd,
      });
    }
  } else {
    for (const p of effective) {
      const u = Number(p.total_estimado || 0);
      const ch = ORIGEN_LABELS[p.origen || "web"] || p.origen || "Web";
      const tp = p.tipo ? TIPO_LABELS[p.tipo as keyof typeof TIPO_LABELS] ?? p.tipo : "Sin modalidad";
      const mt = p.metodo_pago ? labelMetodoPago(p.metodo_pago) : "Sin método";

      byChannel.set(ch, { count: (byChannel.get(ch)?.count ?? 0) + 1, usd: (byChannel.get(ch)?.usd ?? 0) + u });
      byTipo.set(tp, { count: (byTipo.get(tp)?.count ?? 0) + 1, usd: (byTipo.get(tp)?.usd ?? 0) + u });
      byMethod.set(mt, { count: (byMethod.get(mt)?.count ?? 0) + 1, usd: (byMethod.get(mt)?.usd ?? 0) + u });
    }
  }

  let nextRow = 12;
  nextRow = appendSegment(nextRow, "2. VENTAS POR CANAL", byChannel);
  nextRow = appendSegment(nextRow, "3. VENTAS POR MODALIDAD", byTipo);
  appendSegment(nextRow, "4. VENTAS POR MÉTODO DE PAGO", byMethod);
  setColumnWidths(wsRes, [28, 16, 18, 18, 20]);

  // ── Sheet 2: Detalle de Pedidos ─────────────────────────────────────────
  const wsDet = wb.addWorksheet("Detalle de Pedidos", {
    views: [{ state: "frozen", ySplit: 4, showGridLines: true }],
  });
  const detHeaders = [
    "Código",
    "Fecha y Hora (VE)",
    "Canal",
    "Modalidad",
    "Mesa",
    "Cliente",
    "Teléfono",
    "Estado",
    "Subtotal ($)",
    "Descuento ($)",
    "Cupón",
    "Delivery ($)",
    "Total ($)",
    "Tasa BCV",
    "Total (Bs)",
    "Método Pago",
    "Referencia",
    "Ítems",
    ...(sql ? ["Neto del período ($)", "Neto del período (Bs)"] : []),
  ];
  addBrandBanner(wsDet, brand, "DETALLE DE PEDIDOS", input.periodoLabel, detHeaders.length);
  const detHdrRow = wsDet.getRow(4);
  detHdrRow.values = detHeaders;
  styleTableHeader(detHdrRow, detHeaders.length);

  input.pedidos.forEach((p, i) => {
    const r = wsDet.getRow(5 + i);
    const itemsStr = parseLines(p.items_json)
      .map((l) => `${l.qty}x ${l.title}`)
      .join(" · ");
    r.values = [
      p.codigo,
      fmtDateTimeVe(p.created_at),
      ORIGEN_LABELS[p.origen || "web"] || p.origen || "Web",
      p.tipo ? TIPO_LABELS[p.tipo as keyof typeof TIPO_LABELS] ?? p.tipo : "",
      p.mesa || "",
      p.nombre_cliente || "",
      p.telefono || "",
      ESTADO_LABELS[p.estado as PedidoEstado] ?? p.estado,
      p.subtotal != null ? Number(p.subtotal) : Number(p.total_estimado || 0),
      Number(p.descuento || 0),
      p.cupon_codigo || "",
      Number(p.costo_envio || 0),
      Number(p.total_estimado || 0),
      p.tasa_usd_ves != null ? Number(p.tasa_usd_ves) : "",
      p.total_bs != null ? Number(p.total_bs) : "",
      p.metodos_libro
        ? p.metodos_libro.split(", ").map((m) => labelMetodoPago(m)).join(" + ")
        : p.metodo_pago
          ? labelMetodoPago(p.metodo_pago)
          : "",
      p.pago_referencia || "",
      itemsStr,
      ...(sql ? [Number(p.neto_periodo_usd || 0), Number(p.neto_periodo_bs || 0)] : []),
    ];
    styleDataRow(r, detHeaders.length, i % 2 === 1);
    if (sql) {
      r.getCell(19).numFmt = FMT_USD;
      r.getCell(20).numFmt = FMT_BS;
    }
    [9, 10, 12, 13].forEach((c) => {
      r.getCell(c).numFmt = FMT_USD;
    });
    if (p.tasa_usd_ves != null) r.getCell(14).numFmt = FMT_BS;
    if (p.total_bs != null) r.getCell(15).numFmt = FMT_BS;
  });

  if (input.pedidos.length > 0) {
    const endRow = 4 + input.pedidos.length;
    const totRow = wsDet.getRow(endRow + 1);
    totRow.values = [
      `TOTAL (${input.pedidos.length})`,
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      { formula: `SUM(I5:I${endRow})` },
      { formula: `SUM(J5:J${endRow})` },
      "",
      { formula: `SUM(L5:L${endRow})` },
      { formula: `SUM(M5:M${endRow})` },
      "",
      { formula: `SUM(O5:O${endRow})` },
      "",
      "",
      "",
      ...(sql ? [{ formula: `SUM(S5:S${endRow})` }, { formula: `SUM(T5:T${endRow})` }] : []),
    ];
    styleTotalRow(totRow, detHeaders.length);
    [9, 10, 12, 13].forEach((c) => {
      totRow.getCell(c).numFmt = FMT_USD;
    });
    totRow.getCell(15).numFmt = FMT_BS;
    if (sql) {
      totRow.getCell(19).numFmt = FMT_USD;
      totRow.getCell(20).numFmt = FMT_BS;
    }
  }

  wsDet.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: detHeaders.length } };
  setColumnWidths(wsDet, [
    14, 21, 14, 13, 10, 20, 15, 16, 13, 13, 12, 12, 13, 13, 16, 16, 16, 38,
    ...(sql ? [20, 22] : []),
  ]);

  // ── Sheet 3: Ranking de Productos ───────────────────────────────────────
  const wsProd = wb.addWorksheet("Ranking de Productos", {
    views: [{ state: "frozen", ySplit: 4, showGridLines: true }],
  });
  const prodHeaders = ["#", "Producto", "Unidades", "Ingresos (USD)", "% Participación"];
  addBrandBanner(wsProd, brand, "RANKING DE PRODUCTOS VENDIDOS", input.periodoLabel, prodHeaders.length);
  const prodHdr = wsProd.getRow(4);
  prodHdr.values = prodHeaders;
  styleTableHeader(prodHdr, prodHeaders.length);

  const prodMap = new Map<string, { qty: number; rev: number }>();
  if (sql) {
    for (const p of sql.productos) prodMap.set(p.title, { qty: p.qty, rev: p.usd });
  } else {
    for (const p of effective) {
      for (const l of parseLines(p.items_json)) {
        const cur = prodMap.get(l.title) ?? { qty: 0, rev: 0 };
        cur.qty += l.qty;
        cur.rev += l.qty * l.price;
        prodMap.set(l.title, cur);
      }
    }
  }
  const prodList = [...prodMap.entries()].sort((a, b) => b[1].rev - a[1].rev || b[1].qty - a[1].qty);
  const totalProdRev = sql ? sql.productos_total_usd : prodList.reduce((s, [, v]) => s + v.rev, 0);

  prodList.forEach(([title, v], i) => {
    const r = wsProd.getRow(5 + i);
    r.values = [i + 1, title, v.qty, v.rev, totalProdRev > 0 ? v.rev / totalProdRev : 0];
    styleDataRow(r, prodHeaders.length, i % 2 === 1);
    r.getCell(3).numFmt = "#,##0";
    r.getCell(4).numFmt = FMT_USD;
    r.getCell(5).numFmt = FMT_PCT;
  });

  if (prodList.length > 0) {
    const endRow = 4 + prodList.length;
    const tot = wsProd.getRow(endRow + 1);
    tot.values = [
      "",
      "TOTAL PRODUCTOS",
      { formula: `SUM(C5:C${endRow})` },
      { formula: `SUM(D5:D${endRow})` },
      totalProdRev > 0 ? 1 : 0,
    ];
    styleTotalRow(tot, prodHeaders.length);
    tot.getCell(3).numFmt = "#,##0";
    tot.getCell(4).numFmt = FMT_USD;
    tot.getCell(5).numFmt = FMT_PCT;
  }
  setColumnWidths(wsProd, [6, 36, 13, 16, 16]);

  // ── Sheet 4: Arqueos de Caja ────────────────────────────────────────────
  const wsCaja = wb.addWorksheet("Arqueos de Caja", {
    views: [{ state: "frozen", ySplit: 4, showGridLines: true }],
  });
  const cajaHeaders = [
    "Apertura",
    "Cierre",
    "Estado",
    "Abrió",
    "Cerró",
    "Fondo ($)",
    "Fondo (Bs)",
    "Esperado ($)",
    "Esperado (Bs)",
    "Contado ($)",
    "Contado (Bs)",
    "Dif. ($)",
    "Dif. (Bs)",
    "Notas",
  ];
  addBrandBanner(wsCaja, brand, "HISTORIAL DE ARQUEOS DE CAJA", input.periodoLabel, cajaHeaders.length);
  const cajaHdr = wsCaja.getRow(4);
  cajaHdr.values = cajaHeaders;
  styleTableHeader(cajaHdr, cajaHeaders.length);

  const turnos = input.turnos ?? [];
  turnos.forEach((t, i) => {
    const r = wsCaja.getRow(5 + i);
    r.values = [
      fmtDateTimeVe(t.abierto_at),
      fmtDateTimeVe(t.cerrado_at),
      t.estado === "cerrado" ? "Cerrado" : "Abierto",
      t.abierto_por_email || "",
      t.cerrado_por_email || "",
      Number(t.fondo_inicial_usd || 0),
      Number(t.fondo_inicial_bs || 0),
      t.esperado_usd != null ? Number(t.esperado_usd) : "",
      t.esperado_bs != null ? Number(t.esperado_bs) : "",
      t.contado_usd != null ? Number(t.contado_usd) : "",
      t.contado_bs != null ? Number(t.contado_bs) : "",
      t.diferencia_usd != null ? Number(t.diferencia_usd) : "",
      t.diferencia_bs != null ? Number(t.diferencia_bs) : "",
      t.notas_cierre || "",
    ];
    styleDataRow(r, cajaHeaders.length, i % 2 === 1);
    [6, 8, 10, 12].forEach((c) => {
      if (r.getCell(c).value !== "") r.getCell(c).numFmt = FMT_USD;
    });
    [7, 9, 11, 13].forEach((c) => {
      if (r.getCell(c).value !== "") r.getCell(c).numFmt = FMT_BS;
    });
  });

  setColumnWidths(wsCaja, [20, 20, 11, 22, 22, 13, 15, 13, 15, 13, 15, 12, 14, 28]);
  addLedgerSheets(wb, brand, input.periodoLabel, input.pagos, sql?.conciliacion);
  return wb;
}

function addLedgerSheets(
  wb: ExcelJS.Workbook,
  brand: BrandConfig,
  periodoLabel: string,
  pagos?: ReportePago[],
  conciliacion?: ConciliacionReporte,
) {
  if (pagos) {
    const ws = wb.addWorksheet("Registro de Pagos", {
      views: [{ state: "frozen", ySplit: 4, showGridLines: true }],
    });
    const headers = [
      "Fecha y Hora (VE)",
      "Pedido",
      "Movimiento",
      "Método",
      "Moneda",
      "Importe original",
      "Tasa BCV",
      "Monto (USD)",
      "Monto (Bs)",
      "Referencia",
      "Empleado",
      "Origen",
      "Turno",
      "Motivo",
    ];
    addBrandBanner(ws, brand, "REGISTRO DE PAGOS", periodoLabel, headers.length);
    ws.getRow(4).values = headers;
    styleTableHeader(ws.getRow(4), headers.length);
    pagos.forEach((p, i) => {
      const r = ws.getRow(5 + i);
      r.values = [
        fmtDateTimeVe(p.created_at),
        p.pedido_codigo,
        TIPO_MOVIMIENTO_LABELS[p.tipo] || p.tipo,
        p.metodo_pago ? labelMetodoPago(p.metodo_pago) : "Sin método",
        p.moneda,
        Number(p.importe),
        p.tasa != null ? Number(p.tasa) : "",
        Number(p.monto_usd),
        Number(p.monto_bs),
        p.referencia || "",
        p.usuario || "",
        p.origen,
        p.turno_id || "",
        p.motivo || "",
      ];
      styleDataRow(r, headers.length, i % 2 === 1);
      r.getCell(6).numFmt = "#,##0.00";
      r.getCell(7).numFmt = "#,##0.0000";
      r.getCell(8).numFmt = FMT_USD;
      r.getCell(9).numFmt = FMT_BS;
    });
    const end = 4 + pagos.length;
    const total = ws.getRow(end + 1);
    total.getCell(1).value = `TOTAL NETO (${pagos.length})`;
    total.getCell(8).value = pagos.length ? { formula: `SUM(H5:H${end})` } : 0;
    total.getCell(9).value = pagos.length ? { formula: `SUM(I5:I${end})` } : 0;
    styleTotalRow(total, headers.length);
    total.getCell(8).numFmt = FMT_USD;
    total.getCell(9).numFmt = FMT_BS;
    ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: headers.length } };
    setColumnWidths(ws, [21, 14, 18, 16, 10, 16, 12, 14, 16, 18, 20, 12, 38, 36]);
  }

  if (conciliacion) {
    const ws = wb.addWorksheet("Conciliación");
    addBrandBanner(ws, brand, "CONCILIACIÓN CON EL REPORTE ANTERIOR", periodoLabel, 3);
    ws.getRow(4).values = ["Concepto", "Monto (USD)", "Explicación"];
    styleTableHeader(ws.getRow(4), 3);
    lineasConciliacion(conciliacion).forEach((l, i) => {
      const r = ws.getRow(5 + i);
      r.values = [l.concepto, l.monto, l.explicacion];
      if (l.total) styleTotalRow(r, 3);
      else styleDataRow(r, 3, i % 2 === 1);
      r.getCell(2).numFmt = FMT_USD;
    });
    setColumnWidths(ws, [44, 16, 100]);
  }
}

/**
 * Builds a styled 4-sheet Excel workbook for Accounting:
 * 1. Estado de Resultados  2. Libro de Gastos  3. Facturas Proveedores  4. Proveedores
 */
export async function buildContabilidadWorkbook(
  input: ContabilidadWorkbookInput,
): Promise<ExcelJS.Workbook> {
  const Excel = (await import("exceljs")).default;
  const wb = new Excel.Workbook();
  const brand = { ...defaultOutputBrand(), ...(input.brand ?? {}) };
  wb.creator = brand.nombre;
  wb.created = new Date();

  const margen = input.ingresosUsd > 0 ? input.resultadoNetoUsd / input.ingresosUsd : 0;

  // ── Sheet 1: Estado de Resultados ───────────────────────────────────────
  const wsPnl = wb.addWorksheet("Estado de Resultados", { views: [{ showGridLines: true }] });
  addBrandBanner(wsPnl, brand, "ESTADO DE RESULTADOS OPERATIVO", input.periodoLabel, 4);

  addSectionTitle(wsPnl, 4, "RESUMEN FINANCIERO (USD)", 4);
  const pnlHdr = wsPnl.getRow(5);
  pnlHdr.values = ["Concepto", "Monto (USD)", "% s/ Ingresos", "Detalle"];
  styleTableHeader(pnlHdr, 4);

  const summaryRows: Array<[string, number, number | null, string, boolean]> = [
    ["Ingresos por Ventas", input.ingresosUsd, 1, `${input.ingresosPedidos} pedidos cobrados`, true],
    [
      "Total Gastos Operativos",
      -input.gastosUsd,
      input.ingresosUsd > 0 ? input.gastosUsd / input.ingresosUsd : 0,
      `${input.egresosCount ?? input.gastos.length} egresos registrados`,
      false,
    ],
    ["RESULTADO NETO", input.resultadoNetoUsd, margen, margen >= 0 ? "Utilidad operativa" : "Déficit operativo", true],
    [
      "Cuentas por Pagar Pendientes",
      input.porPagarUsd,
      null,
      `${input.porPagarFacturas} facturas de proveedores pendientes`,
      false,
    ],
  ];

  summaryRows.forEach(([label, val, pct, detail, isBold], idx) => {
    const r = wsPnl.getRow(6 + idx);
    r.values = [label, val, pct ?? "", detail];
    if (label === "RESULTADO NETO") {
      styleTotalRow(r, 4);
    } else {
      styleDataRow(r, 4, idx % 2 === 1);
      if (isBold) r.getCell(1).font = { name: "Calibri", size: 10, bold: true };
    }
    r.getCell(2).numFmt = FMT_USD;
    if (pct != null) r.getCell(3).numFmt = FMT_PCT;
  });

  // Breakdown by expense category
  addSectionTitle(wsPnl, 11, "DESGLOSE DE GASTOS POR CATEGORÍA", 4);
  const catHdr = wsPnl.getRow(12);
  catHdr.values = ["Categoría", "Monto (USD)", "% del Gasto", ""];
  styleTableHeader(catHdr, 4);

  const cats = Object.entries(input.gastosPorCategoria).sort((a, b) => b[1] - a[1]);
  cats.forEach(([cat, amount], i) => {
    const r = wsPnl.getRow(13 + i);
    r.values = [cat, amount, input.gastosUsd > 0 ? amount / input.gastosUsd : 0, ""];
    styleDataRow(r, 4, i % 2 === 1);
    r.getCell(2).numFmt = FMT_USD;
    r.getCell(3).numFmt = FMT_PCT;
  });

  const catTot = wsPnl.getRow(13 + cats.length);
  catTot.values = ["TOTAL GASTOS", input.gastosUsd, input.gastosUsd > 0 ? 1 : 0, ""];
  styleTotalRow(catTot, 4);
  catTot.getCell(2).numFmt = FMT_USD;
  catTot.getCell(3).numFmt = FMT_PCT;
  setColumnWidths(wsPnl, [32, 18, 16, 36]);

  // ── Sheet 2: Libro de Gastos ────────────────────────────────────────────
  const wsGastos = wb.addWorksheet("Libro de Gastos", {
    views: [{ state: "frozen", ySplit: 4, showGridLines: true }],
  });
  const gHeaders = [
    "Fecha",
    "Categoría",
    "Concepto",
    "Moneda",
    "Monto Original",
    "Tasa VES",
    "Monto (USD)",
    "Método Pago",
    "Referencia",
    "Notas",
  ];
  addBrandBanner(wsGastos, brand, "LIBRO DE GASTOS Y EGRESOS", input.periodoLabel, gHeaders.length);
  const gHdr = wsGastos.getRow(4);
  gHdr.values = gHeaders;
  styleTableHeader(gHdr, gHeaders.length);

  input.gastos.forEach((g, i) => {
    const r = wsGastos.getRow(5 + i);
    r.values = [
      g.fecha,
      g.categoria,
      g.concepto,
      g.moneda,
      Number(g.monto_original || 0),
      g.tasa_ves != null ? Number(g.tasa_ves) : "",
      Number(g.monto_usd || 0),
      g.metodo_pago,
      g.referencia || "",
      g.notas || "",
    ];
    styleDataRow(r, gHeaders.length, i % 2 === 1);
    r.getCell(5).numFmt = g.moneda === "VES" ? FMT_BS : FMT_USD;
    if (g.tasa_ves != null) r.getCell(6).numFmt = FMT_BS;
    r.getCell(7).numFmt = FMT_USD;
  });

  if (input.gastos.length > 0) {
    const endRow = 4 + input.gastos.length;
    const tot = wsGastos.getRow(endRow + 1);
    tot.values = ["TOTAL", "", `${input.gastos.length} registros`, "", "", "", { formula: `SUM(G5:G${endRow})` }, "", "", ""];
    styleTotalRow(tot, gHeaders.length);
    tot.getCell(7).numFmt = FMT_USD;
  }
  wsGastos.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: gHeaders.length } };
  setColumnWidths(wsGastos, [13, 18, 32, 10, 16, 13, 15, 16, 16, 28]);

  // ── Sheet 3: Facturas Proveedores ───────────────────────────────────────
  const wsFac = wb.addWorksheet("Facturas Proveedores", {
    views: [{ state: "frozen", ySplit: 4, showGridLines: true }],
  });
  const fHeaders = ["Proveedor", "N° Factura", "Emisión", "Vencimiento", "Total ($)", "Pagado ($)", "Saldo ($)", "Estado"];
  addBrandBanner(wsFac, brand, "CUENTAS POR PAGAR — FACTURAS DE PROVEEDORES", input.periodoLabel, fHeaders.length);
  const fHdr = wsFac.getRow(4);
  fHdr.values = fHeaders;
  styleTableHeader(fHdr, fHeaders.length);

  input.facturas.forEach((f, i) => {
    const r = wsFac.getRow(5 + i);
    const total = Number(f.monto_usd || 0);
    const pagado = Number(f.monto_pagado_usd || 0);
    r.values = [
      f.proveedores?.nombre || "Proveedor",
      f.numero || "S/N",
      f.fecha_emision,
      f.fecha_vencimiento || "",
      total,
      pagado,
      Math.max(0, total - pagado),
      f.estado,
    ];
    styleDataRow(r, fHeaders.length, i % 2 === 1);
    [5, 6, 7].forEach((c) => {
      r.getCell(c).numFmt = FMT_USD;
    });
  });

  if (input.facturas.length > 0) {
    const endRow = 4 + input.facturas.length;
    const tot = wsFac.getRow(endRow + 1);
    tot.values = [
      `TOTAL (${input.facturas.length})`,
      "",
      "",
      "",
      { formula: `SUM(E5:E${endRow})` },
      { formula: `SUM(F5:F${endRow})` },
      { formula: `SUM(G5:G${endRow})` },
      "",
    ];
    styleTotalRow(tot, fHeaders.length);
    [5, 6, 7].forEach((c) => {
      tot.getCell(c).numFmt = FMT_USD;
    });
  }
  setColumnWidths(wsFac, [26, 16, 13, 14, 14, 14, 14, 14]);

  // ── Sheet 4: Proveedores ────────────────────────────────────────────────
  const wsProv = wb.addWorksheet("Proveedores", {
    views: [{ state: "frozen", ySplit: 4, showGridLines: true }],
  });
  const pHeaders = ["Nombre / Razón Social", "RIF", "Teléfono", "Categoría", "Notas"];
  addBrandBanner(wsProv, brand, "DIRECTORIO DE PROVEEDORES", input.periodoLabel, pHeaders.length);
  const pHdr = wsProv.getRow(4);
  pHdr.values = pHeaders;
  styleTableHeader(pHdr, pHeaders.length);

  input.proveedores.forEach((pr, i) => {
    const r = wsProv.getRow(5 + i);
    r.values = [pr.nombre, pr.rif || "", pr.telefono || "", pr.categoria, pr.notas || ""];
    styleDataRow(r, pHeaders.length, i % 2 === 1);
  });
  setColumnWidths(wsProv, [28, 16, 16, 18, 34]);

  if (input.porMetodo) {
    const start = 15 + cats.length;
    addSectionTitle(wsPnl, start, "INGRESOS NETOS POR MÉTODO DE PAGO", 4);
    const hdr = wsPnl.getRow(start + 1);
    hdr.values = ["Método", "Monto (USD)", "% s/ Ingresos", "Pedidos cobrados"];
    styleTableHeader(hdr, 4);
    input.porMetodo.forEach((m, i) => {
      const r = wsPnl.getRow(start + 2 + i);
      r.values = [
        labelMetodoPago(m.metodo),
        m.total_usd,
        input.ingresosUsd > 0 ? m.total_usd / input.ingresosUsd : 0,
        m.count,
      ];
      styleDataRow(r, 4, i % 2 === 1);
      r.getCell(2).numFmt = FMT_USD;
      r.getCell(3).numFmt = FMT_PCT;
    });
    const total = wsPnl.getRow(start + 2 + input.porMetodo.length);
    total.values = ["TOTAL INGRESOS", input.ingresosUsd, input.ingresosUsd > 0 ? 1 : 0, input.ingresosPedidos];
    styleTotalRow(total, 4);
    total.getCell(2).numFmt = FMT_USD;
    total.getCell(3).numFmt = FMT_PCT;
  }

  addLedgerSheets(wb, brand, input.periodoLabel, input.pagos, input.conciliacion);
  return wb;
}

/** Triggers a browser download for a generated ExcelJS Workbook as `.xlsx`. */
export async function downloadWorkbook(wb: ExcelJS.Workbook, filename: string): Promise<void> {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".xlsx") ? filename : `${filename}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
