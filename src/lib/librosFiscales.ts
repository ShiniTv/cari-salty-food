import { FACTURA_ESTADO_LABELS, type FacturaRow, type ProveedorRow } from "./contabilidad";
import { labelMetodoPago } from "./pos";
import { TIPO_MOVIMIENTO_LABELS, type ReportePago } from "./reportes";

export const LIBRO_COMPRAS_HEADERS = [
  "Fecha",
  "RIF",
  "Proveedor",
  "N° Factura",
  "N° Control",
  "Estado",
  "Moneda",
  "Monto Orig.",
  "Tasa",
  "Total USD",
  "Exento USD",
  "IVA %",
  "IVA USD",
  "Ret. IVA USD",
  "Ret. ISLR USD",
  "Pagado USD",
  "Saldo USD",
] as const;

export const LIBRO_VENTAS_HEADERS = [
  "Fecha",
  "Código",
  "Tipo",
  "Método",
  "Moneda",
  "Importe Orig.",
  "Tasa",
  "Monto USD",
  "Origen",
  "Motivo",
] as const;

export type FacturaLibroInput = FacturaRow & {
  pagado_usd?: number;
  saldo_usd?: number;
  proveedor_nombre?: string | null;
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function buildLibroComprasRows(
  facturas: readonly FacturaLibroInput[],
  proveedores: readonly ProveedorRow[],
): (string | number)[][] {
  const byId = new Map(proveedores.map((p) => [p.id, p]));
  return facturas.map((f) => {
    const prov = byId.get(f.proveedor_id);
    const total = round2(Number(f.monto_usd || 0));
    const pagado = round2(Number(f.pagado_usd ?? 0));
    const saldo = round2(f.saldo_usd != null ? Number(f.saldo_usd) : Math.max(0, total - pagado));
    return [
      f.fecha,
      prov?.rif ?? "",
      f.proveedor_nombre || prov?.nombre || "Proveedor",
      f.numero,
      f.numero_control ?? "",
      FACTURA_ESTADO_LABELS[f.estado] ?? f.estado,
      f.moneda,
      round2(Number(f.monto || 0)),
      f.tasa != null ? Number(f.tasa) : "",
      total,
      round2(Number(f.exento_usd ?? 0)),
      Number(f.iva_pct ?? 0),
      round2(Number(f.iva_usd ?? 0)),
      round2(Number(f.retencion_iva_usd ?? 0)),
      round2(Number(f.retencion_islr_usd ?? 0)),
      pagado,
      saldo,
    ];
  });
}

export function buildLibroVentasRows(pagos: readonly ReportePago[]): (string | number)[][] {
  return pagos.map((p) => [
    p.created_at ? p.created_at.slice(0, 10) : "",
    p.pedido_codigo,
    TIPO_MOVIMIENTO_LABELS[p.tipo] ?? p.tipo,
    p.metodo_pago ? labelMetodoPago(p.metodo_pago) : "",
    p.moneda,
    round2(Number(p.importe || 0)),
    p.tasa != null ? Number(p.tasa) : "",
    round2(Number(p.monto_usd || 0)),
    p.origen,
    p.motivo ?? "",
  ]);
}

export interface AgingBucket {
  count: number;
  saldo_usd: number;
}

export interface AgingResumen {
  al_dia: AgingBucket;
  vencida_1_30: AgingBucket;
  vencida_31_60: AgingBucket;
  vencida_60_mas: AgingBucket;
}

function daysBetween(fromYmd: string, toYmd: string): number {
  const a = Date.parse(`${fromYmd}T00:00:00Z`);
  const b = Date.parse(`${toYmd}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.floor((b - a) / 86_400_000);
}

/** Classifies open supplier invoices (pendiente/parcial) by days overdue. */
export function computeAgingFacturas(
  facturas: readonly FacturaLibroInput[],
  hoyYmd: string,
): AgingResumen {
  const res: AgingResumen = {
    al_dia: { count: 0, saldo_usd: 0 },
    vencida_1_30: { count: 0, saldo_usd: 0 },
    vencida_31_60: { count: 0, saldo_usd: 0 },
    vencida_60_mas: { count: 0, saldo_usd: 0 },
  };

  for (const f of facturas) {
    if (f.estado !== "pendiente" && f.estado !== "parcial") continue;
    const total = round2(Number(f.monto_usd || 0));
    const pagado = round2(Number(f.pagado_usd ?? 0));
    const saldo = round2(f.saldo_usd != null ? Number(f.saldo_usd) : Math.max(0, total - pagado));
    if (saldo <= 0) continue;

    const overdueDays = f.vencimiento ? daysBetween(f.vencimiento, hoyYmd) : 0;
    let bucket: AgingBucket;
    if (overdueDays <= 0) bucket = res.al_dia;
    else if (overdueDays <= 30) bucket = res.vencida_1_30;
    else if (overdueDays <= 60) bucket = res.vencida_31_60;
    else bucket = res.vencida_60_mas;

    bucket.count += 1;
    bucket.saldo_usd = round2(bucket.saldo_usd + saldo);
  }

  return res;
}
