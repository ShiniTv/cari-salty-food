import { z } from "zod";

/** Payment channels reconciled on every cash register shift. */
export const CAJA_METODOS = [
  "efectivo_usd",
  "efectivo_ves",
  "pago_movil",
  "transferencia",
  "tarjeta",
  "binance",
  "zelle",
  "otro",
] as const;
export type CajaMetodo = (typeof CAJA_METODOS)[number];

export const CAJA_METODO_LABELS: Record<CajaMetodo, string> = {
  efectivo_usd: "Efectivo USD",
  efectivo_ves: "Efectivo Bs",
  pago_movil: "Pago Móvil",
  transferencia: "Transferencia",
  tarjeta: "Tarjeta",
  binance: "Binance Pay",
  zelle: "Zelle",
  otro: "Otro",
};

export function normalizeCajaMetodo(raw: string | null | undefined): CajaMetodo {
  if (!raw || raw === "efectivo") return "efectivo_usd";
  if ((CAJA_METODOS as readonly string[]).includes(raw)) return raw as CajaMetodo;
  return "otro";
}

export const abrirCajaSchema = z.object({
  fondo_usd: z.number().min(0, "El fondo en USD no puede ser negativo").max(1_000_000).default(0),
  fondo_ves: z.number().min(0, "El fondo en Bs no puede ser negativo").max(1_000_000_000).default(0),
  notas: z
    .string()
    .trim()
    .max(500)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
});

export const contadoMapSchema = z.object({
  efectivo_usd: z.number().min(0).max(1_000_000).default(0),
  efectivo_ves: z.number().min(0).max(1_000_000_000).default(0),
  pago_movil: z.number().min(0).max(1_000_000).default(0),
  transferencia: z.number().min(0).max(1_000_000).default(0),
  tarjeta: z.number().min(0).max(1_000_000).default(0),
  binance: z.number().min(0).max(1_000_000).default(0),
  zelle: z.number().min(0).max(1_000_000).default(0),
  otro: z.number().min(0).max(1_000_000).default(0),
});
export type ContadoMap = z.infer<typeof contadoMapSchema>;

export const cerrarCajaSchema = z.object({
  turno_id: z.uuid(),
  contado: contadoMapSchema,
  notas: z
    .string()
    .trim()
    .max(500)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
});

export type CajaPedidoInput = {
  total_estimado: number;
  total_bs: number | null;
  metodo_pago: string | null;
  estado: string;
};

export type ArqueoLine = {
  metodo: CajaMetodo;
  label: string;
  /** "VES" for efectivo_ves (counted in bolívares); "USD" for the rest. */
  moneda: "USD" | "VES";
  /** Expected amount in its own unit (Bs for efectivo_ves, USD for the rest). */
  esperado: number;
  /** Expected amount expressed in USD (used for grand totals). */
  esperado_usd: number;
  count: number;
};

export type ArqueoResumen = {
  lines: ArqueoLine[];
  esperado_map: ContadoMap;
  total_pedidos: number;
  ventas_usd: number;
  total_esperado_usd: number;
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Converts a counted map (with efectivo_ves in Bs) into its total USD equivalent. */
export function totalContadoUsd(contado: ContadoMap, tasaBcv: number | null): number {
  const tasa = tasaBcv && tasaBcv > 0 ? tasaBcv : null;
  let sum = 0;
  for (const m of CAJA_METODOS) {
    const val = Number(contado[m]) || 0;
    if (m === "efectivo_ves") {
      if (tasa) sum += val / tasa;
    } else {
      sum += val;
    }
  }
  return round2(sum);
}

export type CajaTurnoRow = {
  id: string;
  abierto_por: string | null;
  abierto_por_nombre: string | null;
  cerrado_por: string | null;
  cerrado_por_nombre: string | null;
  abierto_at: string;
  cerrado_at: string | null;
  estado: "abierto" | "cerrado";
  fondo_usd: number;
  fondo_ves: number;
  esperado_json: Partial<ContadoMap>;
  contado_json: Partial<ContadoMap>;
  total_esperado_usd: number | null;
  total_contado_usd: number | null;
  diferencia_usd: number | null;
  tasa_bcv: number | null;
  notas: string | null;
};
