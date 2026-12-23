import { z } from "zod";

export const CUPON_TIPOS = ["pct", "fijo"] as const;
export type CuponTipo = (typeof CUPON_TIPOS)[number];

export function normalizeCuponCodigo(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, "");
}

export const cuponCreateSchema = z
  .object({
    codigo: z
      .string()
      .transform(normalizeCuponCodigo)
      .refine((v) => /^[A-Z0-9_-]{3,32}$/.test(v), "Código: 3 a 32 letras/números sin espacios"),
    descripcion: z
      .string()
      .trim()
      .max(200)
      .nullable()
      .optional()
      .transform((v) => (v ? v : null)),
    tipo: z.enum(CUPON_TIPOS),
    valor: z.number().positive("El valor debe ser mayor a 0").max(10_000),
    minimo_usd: z.number().min(0).max(10_000).default(0),
    max_usos: z.number().int().positive().max(1_000_000).nullable().optional(),
    activo: z.boolean().default(true),
    starts_at: z.string().nullable().optional(),
    ends_at: z.string().nullable().optional(),
    /** Restores a deleted coupon, including its use count. Normal creates omit both. */
    id: z.uuid().optional(),
    usos_actuales: z.number().int().min(0).max(1_000_000).optional(),
  })
  .refine((d) => d.tipo !== "pct" || d.valor <= 100, {
    message: "Un cupón porcentual no puede superar 100%",
    path: ["valor"],
  });

export const cuponUpdateSchema = z
  .object({
    id: z.uuid(),
    codigo: z
      .string()
      .transform(normalizeCuponCodigo)
      .refine((v) => /^[A-Z0-9_-]{3,32}$/.test(v), "Código: 3 a 32 letras/números sin espacios")
      .optional(),
    descripcion: z
      .string()
      .trim()
      .max(200)
      .nullable()
      .optional()
      .transform((v) => (v === undefined ? undefined : v || null)),
    tipo: z.enum(CUPON_TIPOS).optional(),
    valor: z.number().positive().max(10_000).optional(),
    minimo_usd: z.number().min(0).max(10_000).optional(),
    max_usos: z.number().int().positive().max(1_000_000).nullable().optional(),
    activo: z.boolean().optional(),
    starts_at: z.string().nullable().optional(),
    ends_at: z.string().nullable().optional(),
  })
  .refine((d) => !(d.tipo === "pct" && d.valor != null && d.valor > 100), {
    message: "Un cupón porcentual no puede superar 100%",
    path: ["valor"],
  });

export type CuponRow = {
  id: string;
  codigo: string;
  descripcion: string | null;
  tipo: CuponTipo;
  valor: number;
  minimo_usd: number;
  max_usos: number | null;
  usos_actuales: number;
  activo: boolean;
  starts_at: string | null;
  ends_at: string | null;
  created_at?: string;
};

export type CuponEvalResult =
  | {
      valid: true;
      descuento_usd: number;
      label: string;
    }
  | {
      valid: false;
      reason: string;
    };

/**
 * Evaluates whether a coupon can be applied to an order with `baseSubtotalUsd`
 * (the item subtotal after any site-wide promo, before delivery fee).
 */
export function evaluateCupon(
  cupon: CuponRow,
  baseSubtotalUsd: number,
  now: Date = new Date(),
): CuponEvalResult {
  if (!cupon.activo) {
    return { valid: false, reason: "Este cupón está inactivo" };
  }
  const nowMs = now.getTime();
  if (cupon.starts_at && new Date(cupon.starts_at).getTime() > nowMs) {
    return { valid: false, reason: "Este cupón todavía no está vigente" };
  }
  if (cupon.ends_at && new Date(cupon.ends_at).getTime() < nowMs) {
    return { valid: false, reason: "Este cupón ya venció" };
  }
  if (cupon.max_usos != null && cupon.usos_actuales >= cupon.max_usos) {
    return { valid: false, reason: "Este cupón alcanzó su límite de usos" };
  }
  const min = Number(cupon.minimo_usd) || 0;
  if (baseSubtotalUsd < min) {
    return {
      valid: false,
      reason: `Pedido mínimo de $${min.toFixed(2)} para usar este cupón`,
    };
  }
  if (baseSubtotalUsd <= 0) {
    return { valid: false, reason: "El carrito está vacío" };
  }

  const val = Number(cupon.valor) || 0;
  let descuento =
    cupon.tipo === "pct" ? (baseSubtotalUsd * Math.min(100, val)) / 100 : val;
  descuento = Math.min(baseSubtotalUsd, Math.max(0, Math.round(descuento * 100) / 100));

  const label =
    cupon.tipo === "pct" ? `${val}% OFF` : `-$${val.toFixed(2)}`;

  return { valid: true, descuento_usd: descuento, label };
}
