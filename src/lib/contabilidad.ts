import { z } from "zod";
import type { ConciliacionReporte } from "./reportes";

export const MONEDAS = ["USD", "VES", "USDT"] as const;
export type Moneda = (typeof MONEDAS)[number];

export const FACTURA_ESTADOS = ["pendiente", "parcial", "pagada", "anulada"] as const;
export type FacturaEstado = (typeof FACTURA_ESTADOS)[number];

export const FACTURA_ESTADO_LABELS: Record<FacturaEstado, string> = {
  pendiente: "Pendiente",
  parcial: "Parcial",
  pagada: "Pagada",
  anulada: "Anulada",
};

export const VISTAS_PERIODO = ["dia", "mes", "ano"] as const;
export type VistaPeriodo = (typeof VISTAS_PERIODO)[number];

export const METODOS_PAGO_LIBRO = [
  "efectivo_usd",
  "efectivo_ves",
  "pago_movil",
  "transferencia",
  "tarjeta",
  "zelle",
  "binance",
  "efectivo",
  "otro",
] as const;
export type MetodoPagoLibro = (typeof METODOS_PAGO_LIBRO)[number];

export type CategoriaGastoRow = {
  id: string;
  nombre: string;
  orden: number;
  activa: boolean;
};

export type ProveedorRow = {
  id: string;
  nombre: string;
  rif?: string | null;
  telefono: string | null;
  email?: string | null;
  direccion?: string | null;
  nota: string | null;
  activo: boolean;
  created_at: string;
};

export type FacturaRow = {
  id: string;
  proveedor_id: string;
  numero: string;
  numero_control?: string | null;
  fecha: string;
  vencimiento: string | null;
  categoria_id: string;
  moneda: Moneda;
  monto: number;
  tasa: number | null;
  monto_usd: number;
  exento_usd?: number | null;
  base_imponible_usd?: number | null;
  iva_pct?: number | null;
  iva_usd?: number | null;
  igtf_usd?: number | null;
  retencion_iva_usd?: number | null;
  retencion_islr_usd?: number | null;
  estado: FacturaEstado;
  notas: string | null;
  created_at: string;
};

export type GastoRow = {
  id: string;
  fecha: string;
  categoria_id: string;
  concepto: string;
  moneda: Moneda;
  monto: number;
  tasa: number | null;
  monto_usd: number;
  metodo_pago: string;
  referencia: string | null;
  proveedor_id: string | null;
  factura_id: string | null;
  anulado: boolean;
  created_at: string;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const dateStringSchema = z
  .string()
  .trim()
  .regex(DATE_RE, "Fecha inválida (usa YYYY-MM-DD)");

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Convierte un monto a USD. Si la moneda es VES, exige tasa positiva (Bs por 1 USD).
 */
export function montoUsd(moneda: Moneda, monto: number, tasa?: number | null): number {
  if (!Number.isFinite(monto) || monto <= 0) {
    throw new Error("El monto debe ser mayor a 0");
  }
  if (moneda === "USD" || moneda === "USDT") {
    return round2(monto);
  }
  if (tasa == null || !Number.isFinite(tasa) || tasa <= 0) {
    throw new Error("Para montos en bolívares indicá una tasa mayor a 0");
  }
  return round2(monto / tasa);
}

/**
 * Recalcula el estado de una factura de compra a partir de lo pagado en USD.
 * Tolerancia de medio centavo para evitar residuos de redondeo en pagos parciales.
 */
export function estadoFacturaFromPagos(
  montoUsdFactura: number,
  pagadoUsd: number,
  anulada = false,
): FacturaEstado {
  if (anulada) return "anulada";
  const pagado = round2(Math.max(0, pagadoUsd));
  if (pagado <= 0) return "pendiente";
  if (pagado + 0.005 >= montoUsdFactura) return "pagada";
  return "parcial";
}

export function caracasToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Caracas",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

function daysInMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

export type PeriodoRange = {
  vista: VistaPeriodo;
  fecha: string;
  startDate: string;
  endDate: string;
  /** Inicio inclusivo en ISO-8601 con offset fijo de Caracas (-04:00). */
  startIso: string;
  /** Fin exclusivo en ISO-8601 con offset fijo de Caracas (-04:00). */
  endIso: string;
};

/**
 * Límites de día, mes o año en hora de Caracas (UTC-4 todo el año).
 */
export function periodoRangeCaracas(vista: VistaPeriodo, fecha: string): PeriodoRange {
  if (!DATE_RE.test(fecha)) {
    throw new Error("Fecha inválida");
  }
  const [y, m] = fecha.split("-").map(Number);
  if (vista === "dia") {
    const nextDay = addDaysYmd(fecha, 1);
    return {
      vista,
      fecha,
      startDate: fecha,
      endDate: fecha,
      startIso: `${fecha}T00:00:00-04:00`,
      endIso: `${nextDay}T00:00:00-04:00`,
    };
  }
  if (vista === "mes") {
    const startDate = `${y}-${pad2(m)}-01`;
    const lastDay = daysInMonth(y, m);
    const endDate = `${y}-${pad2(m)}-${pad2(lastDay)}`;
    const nextYear = m === 12 ? y + 1 : y;
    const nextMonth = m === 12 ? 1 : m + 1;
    const nextMonthStart = `${nextYear}-${pad2(nextMonth)}-01`;
    return {
      vista,
      fecha,
      startDate,
      endDate,
      startIso: `${startDate}T00:00:00-04:00`,
      endIso: `${nextMonthStart}T00:00:00-04:00`,
    };
  }
  const startDate = `${y}-01-01`;
  const endDate = `${y}-12-31`;
  return {
    vista,
    fecha,
    startDate,
    endDate,
    startIso: `${startDate}T00:00:00-04:00`,
    endIso: `${y + 1}-01-01T00:00:00-04:00`,
  };
}

export const createProveedorSchema = z.object({
  nombre: z.string().trim().min(1, "Indicá el nombre del proveedor").max(120),
  rif: z.string().trim().max(32).nullable().optional(),
  telefono: z.string().trim().max(40).nullable().optional(),
  email: z.string().trim().max(120).nullable().optional(),
  direccion: z.string().trim().max(240).nullable().optional(),
  nota: z.string().trim().max(300).nullable().optional(),
});

export const updateProveedorSchema = z.object({
  id: z.uuid(),
  nombre: z.string().trim().min(1).max(120).optional(),
  rif: z.string().trim().max(32).nullable().optional(),
  telefono: z.string().trim().max(40).nullable().optional(),
  email: z.string().trim().max(120).nullable().optional(),
  direccion: z.string().trim().max(240).nullable().optional(),
  nota: z.string().trim().max(300).nullable().optional(),
  activo: z.boolean().optional(),
});

export const createFacturaSchema = z
  .object({
    proveedor_id: z.uuid("Seleccioná un proveedor"),
    numero: z.string().trim().min(1, "Indicá el número de factura").max(60),
    numero_control: z.string().trim().max(60).nullable().optional(),
    fecha: dateStringSchema,
    vencimiento: dateStringSchema.nullable().optional(),
    categoria_id: z.string().trim().min(1, "Seleccioná una categoría").max(40),
    moneda: z.enum(MONEDAS),
    monto: z.number().positive("El monto debe ser mayor a 0").max(1_000_000_000),
    tasa: z.number().positive("La tasa debe ser mayor a 0").max(1_000_000).nullable().optional(),
    exento_usd: z.number().min(0).max(1_000_000_000).nullable().optional(),
    base_imponible_usd: z.number().min(0).max(1_000_000_000).nullable().optional(),
    iva_pct: z.number().min(0).max(100).nullable().optional(),
    iva_usd: z.number().min(0).max(1_000_000_000).nullable().optional(),
    igtf_usd: z.number().min(0).max(1_000_000_000).nullable().optional(),
    retencion_iva_usd: z.number().min(0).max(1_000_000_000).nullable().optional(),
    retencion_islr_usd: z.number().min(0).max(1_000_000_000).nullable().optional(),
    notas: z.string().trim().max(400).nullable().optional(),
  })
  .refine((v) => v.moneda !== "VES" || (v.tasa != null && v.tasa > 0), {
    message: "Para facturas en bolívares indicá la tasa",
    path: ["tasa"],
  });

export const periodoContableSchema = z.object({
  periodo: z.string().trim().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Período inválido (usa YYYY-MM)"),
  estado: z.enum(["abierto", "cerrado"]),
  notas: z.string().trim().max(400).nullable().optional(),
});

export const anularFacturaSchema = z.object({
  id: z.uuid(),
  anulada: z.literal(true),
});

export const updateFacturaSchema = z.object({
  id: z.uuid(),
  numero_control: z.string().trim().max(60).nullable().optional(),
  vencimiento: dateStringSchema.nullable().optional(),
  categoria_id: z.string().trim().min(1, "Seleccioná una categoría").max(40).optional(),
  notas: z.string().trim().max(400).nullable().optional(),
});

export const createGastoSchema = z
  .object({
    fecha: dateStringSchema,
    categoria_id: z.string().trim().min(1, "Seleccioná una categoría").max(40),
    concepto: z.string().trim().min(1, "Indicá el concepto del gasto").max(200),
    moneda: z.enum(MONEDAS),
    monto: z.number().positive("El monto debe ser mayor a 0").max(1_000_000_000),
    tasa: z.number().positive("La tasa debe ser mayor a 0").max(1_000_000).nullable().optional(),
    metodo_pago: z.enum(METODOS_PAGO_LIBRO),
    referencia: z.string().trim().max(80).nullable().optional(),
    proveedor_id: z.uuid().nullable().optional(),
    factura_id: z.uuid().nullable().optional(),
  })
  .refine((v) => v.moneda !== "VES" || (v.tasa != null && v.tasa > 0), {
    message: "Para gastos en bolívares indicá la tasa",
    path: ["tasa"],
  });

export const anularGastoSchema = z.object({
  id: z.uuid(),
  anulado: z.literal(true),
});

export const updateGastoSchema = z.object({
  id: z.uuid(),
  fecha: dateStringSchema.optional(),
  categoria_id: z.string().trim().min(1, "Seleccioná una categoría").max(40).optional(),
  concepto: z.string().trim().min(1, "Indicá el concepto del gasto").max(200).optional(),
  metodo_pago: z.enum(METODOS_PAGO_LIBRO).optional(),
  referencia: z.string().trim().max(80).nullable().optional(),
});

export const resumenQuerySchema = z.object({
  vista: z.enum(VISTAS_PERIODO).default("mes"),
  fecha: dateStringSchema.optional(),
});

export type PedidoIngresoInput = {
  total_estimado: number;
  estado: string;
  metodo_pago: string | null;
  pagado_at: string | null;
};

export type GastoResumenInput = {
  fecha: string;
  categoria_id: string;
  monto_usd: number;
  anulado: boolean;
  factura_id?: string | null;
};

export type FacturaResumenInput = {
  id: string;
  proveedor_id: string;
  numero: string;
  fecha: string;
  vencimiento: string | null;
  monto_usd: number;
  estado: FacturaEstado;
};

export type FacturaPorPagarItem = {
  id: string;
  proveedor_id: string;
  numero: string;
  fecha: string;
  vencimiento: string | null;
  monto_usd: number;
  pagado_usd: number;
  saldo_usd: number;
  estado: FacturaEstado;
};

export type ResumenContable = {
  periodo: PeriodoRange;
  ingresos_usd: number;
  ingresos_count: number;
  egresos_usd: number;
  egresos_count: number;
  resultado_usd: number;
  por_metodo: { metodo: string; total_usd: number; count: number }[];
  por_categoria: { categoria_id: string; nombre: string; total_usd: number; count: number }[];
  por_pagar_usd: number;
  facturas_por_pagar: FacturaPorPagarItem[];
  cobros_usd?: number;
  devoluciones_usd?: number;
  ajustes_historicos_usd?: number;
  conciliacion?: ConciliacionReporte;
};

/** Normaliza el resumen contable agregado por PostgreSQL. */
export function resumenContableFromSql(periodo: PeriodoRange, data: unknown): ResumenContable {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Resumen contable inválido");
  }
  const d = data as Record<string, unknown>;
  const num = (v: unknown): number => {
    const n = Number(v ?? 0);
    if (!Number.isFinite(n)) throw new Error("Importe contable inválido");
    return n;
  };
  const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

  return {
    periodo,
    ingresos_usd: num(d.ingresos_usd),
    ingresos_count: num(d.ingresos_count),
    egresos_usd: num(d.egresos_usd),
    egresos_count: num(d.egresos_count),
    resultado_usd: num(d.resultado_usd),
    por_metodo: arr<ResumenContable["por_metodo"][number]>(d.por_metodo).map((m) => ({
      ...m,
      total_usd: num(m.total_usd),
      count: num(m.count),
    })),
    por_categoria: arr<ResumenContable["por_categoria"][number]>(d.por_categoria).map((c) => ({
      ...c,
      total_usd: num(c.total_usd),
      count: num(c.count),
    })),
    por_pagar_usd: num(d.por_pagar_usd),
    facturas_por_pagar: arr<FacturaPorPagarItem>(d.facturas_por_pagar).map((f) => ({
      ...f,
      monto_usd: num(f.monto_usd),
      pagado_usd: num(f.pagado_usd),
      saldo_usd: num(f.saldo_usd),
    })),
    cobros_usd: num(d.cobros_usd),
    devoluciones_usd: num(d.devoluciones_usd),
    ajustes_historicos_usd: num(d.ajustes_historicos_usd),
    ...(d.conciliacion ? { conciliacion: d.conciliacion as ConciliacionReporte } : {}),
  };
}

const EXCLUDED_PEDIDO_ESTADOS = new Set(["cancelado", "no_disponible"]);

/**
 * Construye el resumen del período:
 * - Ingresos: pedidos con `pagado_at` dentro del rango y estado activo.
 * - Egresos: gastos no anulados con `fecha` dentro del rango.
 * - Por pagar: facturas pendientes/parciales con su saldo calculado contra gastos vivos.
 */
export function buildResumen(params: {
  periodo: PeriodoRange;
  pedidos: readonly PedidoIngresoInput[];
  gastos: readonly GastoResumenInput[];
  facturas: readonly FacturaResumenInput[];
  pagosPorFactura: ReadonlyMap<string, number>;
  categorias: ReadonlyMap<string, string>;
}): ResumenContable {
  const { periodo, pedidos, gastos, facturas, pagosPorFactura, categorias } = params;
  const startMs = Date.parse(periodo.startIso);
  const endMs = Date.parse(periodo.endIso);

  let ingresosUsd = 0;
  let ingresosCount = 0;
  const metodoMap = new Map<string, { total: number; count: number }>();

  for (const p of pedidos) {
    if (!p.pagado_at) continue;
    if (EXCLUDED_PEDIDO_ESTADOS.has(p.estado)) continue;
    const paidMs = Date.parse(p.pagado_at);
    if (!Number.isFinite(paidMs) || paidMs < startMs || paidMs >= endMs) continue;
    const usd = Number(p.total_estimado) || 0;
    ingresosUsd += usd;
    ingresosCount += 1;
    const key = p.metodo_pago || "sin_especificar";
    const prev = metodoMap.get(key) ?? { total: 0, count: 0 };
    prev.total += usd;
    prev.count += 1;
    metodoMap.set(key, prev);
  }

  let egresosUsd = 0;
  let egresosCount = 0;
  const catMap = new Map<string, { total: number; count: number }>();

  for (const g of gastos) {
    if (g.anulado) continue;
    if (g.fecha < periodo.startDate || g.fecha > periodo.endDate) continue;
    const usd = Number(g.monto_usd) || 0;
    egresosUsd += usd;
    egresosCount += 1;
    const prev = catMap.get(g.categoria_id) ?? { total: 0, count: 0 };
    prev.total += usd;
    prev.count += 1;
    catMap.set(g.categoria_id, prev);
  }

  const porMetodo = [...metodoMap.entries()]
    .map(([metodo, v]) => ({ metodo, total_usd: round2(v.total), count: v.count }))
    .sort((a, b) => b.total_usd - a.total_usd);

  const porCategoria = [...catMap.entries()]
    .map(([categoria_id, v]) => ({
      categoria_id,
      nombre: categorias.get(categoria_id) ?? categoria_id,
      total_usd: round2(v.total),
      count: v.count,
    }))
    .sort((a, b) => b.total_usd - a.total_usd);

  const facturasPorPagar: FacturaPorPagarItem[] = [];
  let porPagarUsd = 0;
  for (const f of facturas) {
    if (f.estado !== "pendiente" && f.estado !== "parcial") continue;
    const pagado = round2(pagosPorFactura.get(f.id) ?? 0);
    const saldo = round2(Math.max(0, Number(f.monto_usd) - pagado));
    if (saldo <= 0) continue;
    porPagarUsd += saldo;
    facturasPorPagar.push({
      id: f.id,
      proveedor_id: f.proveedor_id,
      numero: f.numero,
      fecha: f.fecha,
      vencimiento: f.vencimiento,
      monto_usd: round2(Number(f.monto_usd)),
      pagado_usd: pagado,
      saldo_usd: saldo,
      estado: f.estado,
    });
  }

  facturasPorPagar.sort((a, b) => {
    const av = a.vencimiento ?? "9999-12-31";
    const bv = b.vencimiento ?? "9999-12-31";
    return av.localeCompare(bv);
  });

  const ing = round2(ingresosUsd);
  const egr = round2(egresosUsd);

  return {
    periodo,
    ingresos_usd: ing,
    ingresos_count: ingresosCount,
    egresos_usd: egr,
    egresos_count: egresosCount,
    resultado_usd: round2(ing - egr),
    por_metodo: porMetodo,
    por_categoria: porCategoria,
    por_pagar_usd: round2(porPagarUsd),
    facturas_por_pagar: facturasPorPagar,
  };
}
