import { z } from "zod";

export const UNIDADES_INSUMO = ["g", "kg", "ml", "l", "unidad"] as const;
export type UnidadInsumo = (typeof UNIDADES_INSUMO)[number];

export interface RecetaLineaCosto {
  cantidad: number;
  costo_unitario_usd: number;
}

export interface MargenBrutoResumen {
  costo_usd: number;
  precio_venta_usd: number;
  utilidad_usd: number;
  margen_pct: number;
  food_cost_pct: number;
  estado: "saludable" | "atencion" | "critico";
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function computeRecetaCosto(lineas: readonly RecetaLineaCosto[]): number {
  const total = lineas.reduce((sum, l) => {
    const qty = Number(l.cantidad);
    const unit = Number(l.costo_unitario_usd);
    if (!Number.isFinite(qty) || !Number.isFinite(unit) || qty <= 0 || unit < 0) return sum;
    return sum + qty * unit;
  }, 0);
  return round2(total);
}

export function foodCostEstado(foodCostPct: number): MargenBrutoResumen["estado"] {
  if (foodCostPct <= 35) return "saludable";
  if (foodCostPct <= 45) return "atencion";
  return "critico";
}

export function computeMargenBruto(precioVentaUsd: number, costoUsd: number): MargenBrutoResumen {
  const precio = Math.max(0, round2(precioVentaUsd));
  const costo = Math.max(0, round2(costoUsd));
  const utilidad = round2(precio - costo);
  const foodCostPct = precio > 0 ? round2((costo / precio) * 100) : 0;
  const margenPct = precio > 0 ? round2((utilidad / precio) * 100) : 0;
  return {
    costo_usd: costo,
    precio_venta_usd: precio,
    utilidad_usd: utilidad,
    margen_pct: margenPct,
    food_cost_pct: foodCostPct,
    estado: foodCostEstado(foodCostPct),
  };
}

export const insumoSchema = z.object({
  nombre: z.string().trim().min(2, "Indicá el nombre del insumo.").max(120),
  unidad: z.enum(UNIDADES_INSUMO),
  costo_unitario_usd: z.number().min(0).max(1_000_000),
  stock_actual: z.number().min(-1_000_000).max(1_000_000).default(0),
  stock_minimo: z.number().min(0).max(1_000_000).default(0),
});
