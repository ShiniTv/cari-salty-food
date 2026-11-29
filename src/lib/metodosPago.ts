import { z } from "zod";
import { formatVes } from "./money";

export const METODO_PAGO_TIPOS = [
  "pago_movil",
  "transferencia",
  "binance",
  "zelle",
  "efectivo_usd",
  "efectivo_ves",
  "otro",
] as const;
export type MetodoPagoTipo = (typeof METODO_PAGO_TIPOS)[number];

export const METODO_PAGO_MONEDAS = ["VES", "USD", "USDT"] as const;
export type MetodoPagoMoneda = (typeof METODO_PAGO_MONEDAS)[number];

export const METODO_PAGO_TIPO_LABELS: Record<MetodoPagoTipo, string> = {
  pago_movil: "Pago Móvil",
  transferencia: "Transferencia bancaria",
  binance: "Binance Pay (USDT)",
  zelle: "Zelle",
  efectivo_usd: "Efectivo USD",
  efectivo_ves: "Efectivo Bs",
  otro: "Otro método",
};

export function defaultMonedaForTipo(tipo: MetodoPagoTipo): MetodoPagoMoneda {
  if (tipo === "pago_movil" || tipo === "transferencia" || tipo === "efectivo_ves") return "VES";
  if (tipo === "binance") return "USDT";
  return "USD";
}

/** Major Venezuelan banks with their 4-digit Sudeban code. */
export const BANCOS_VE: readonly { code: string; name: string }[] = [
  { code: "0102", name: "Banco de Venezuela" },
  { code: "0105", name: "Mercantil" },
  { code: "0134", name: "Banesco" },
  { code: "0108", name: "BBVA Provincial" },
  { code: "0191", name: "BNC (Banco Nacional de Crédito)" },
  { code: "0172", name: "Bancamiga" },
  { code: "0114", name: "Bancaribe" },
  { code: "0151", name: "BFC (Banco Fondo Común)" },
  { code: "0163", name: "Banco del Tesoro" },
  { code: "0174", name: "Banplus" },
  { code: "0115", name: "Exterior" },
  { code: "0104", name: "Venezolano de Crédito" },
  { code: "0138", name: "Banco Plaza" },
  { code: "0156", name: "100% Banco" },
  { code: "0128", name: "Banco Caroní" },
  { code: "0137", name: "Sofitasa" },
  { code: "0157", name: "DelSur" },
  { code: "0168", name: "Bancrecer" },
  { code: "0169", name: "R4 / Mi Banco" },
  { code: "0171", name: "Banco Activo" },
  { code: "0175", name: "Banco Digital de los Trabajadores" },
  { code: "0177", name: "BANFANB" },
];

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v ? v : undefined))
    .optional();

export const metodoPagoDatosSchema = z.object({
  codigo_banco: optText(10),
  banco: optText(80),
  cedula: optText(30),
  telefono: optText(30),
  cuenta: optText(34),
  tipo_cuenta: optText(24),
  titular: optText(100),
  binance_id: optText(60),
  correo: optText(120),
  dato_extra: optText(160),
});
export type MetodoPagoDatos = z.infer<typeof metodoPagoDatosSchema>;

export const metodoPagoBaseSchema = z.object({
  tipo: z.enum(METODO_PAGO_TIPOS),
  nombre: z.string().trim().min(1, "Indicá un nombre para este método").max(80),
  moneda: z.enum(METODO_PAGO_MONEDAS),
  datos_json: metodoPagoDatosSchema.default({}),
  instrucciones: z
    .string()
    .trim()
    .max(400)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
  activo: z.boolean().default(true),
  orden: z.number().int().min(0).max(999).default(0),
});

/** Validates required fields according to the chosen payment type. */
export const metodoPagoCreateSchema = metodoPagoBaseSchema.superRefine((val, ctx) => {
  const d = val.datos_json;
  if (val.tipo === "pago_movil") {
    if (!d.banco) ctx.addIssue({ code: "custom", path: ["datos_json", "banco"], message: "Indicá el banco" });
    if (!d.cedula) ctx.addIssue({ code: "custom", path: ["datos_json", "cedula"], message: "Indicá la cédula o RIF" });
    if (!d.telefono) ctx.addIssue({ code: "custom", path: ["datos_json", "telefono"], message: "Indicá el teléfono" });
  } else if (val.tipo === "transferencia") {
    if (!d.banco) ctx.addIssue({ code: "custom", path: ["datos_json", "banco"], message: "Indicá el banco" });
    if (!d.cuenta) ctx.addIssue({ code: "custom", path: ["datos_json", "cuenta"], message: "Indicá el Nº de cuenta" });
    if (!d.cedula) ctx.addIssue({ code: "custom", path: ["datos_json", "cedula"], message: "Indicá la cédula o RIF" });
  } else if (val.tipo === "binance") {
    if (!d.binance_id && !d.correo) {
      ctx.addIssue({
        code: "custom",
        path: ["datos_json", "binance_id"],
        message: "Indicá el Binance Pay ID o correo",
      });
    }
  } else if (val.tipo === "zelle") {
    if (!d.correo && !d.telefono) {
      ctx.addIssue({
        code: "custom",
        path: ["datos_json", "correo"],
        message: "Indicá el correo o teléfono de Zelle",
      });
    }
  }
});

export const metodoPagoPatchSchema = z.object({
  id: z.uuid(),
  tipo: z.enum(METODO_PAGO_TIPOS).optional(),
  nombre: z.string().trim().min(1).max(80).optional(),
  moneda: z.enum(METODO_PAGO_MONEDAS).optional(),
  datos_json: metodoPagoDatosSchema.optional(),
  instrucciones: z
    .string()
    .trim()
    .max(400)
    .nullable()
    .optional()
    .transform((v) => (v === undefined ? undefined : v || null)),
  activo: z.boolean().optional(),
  orden: z.number().int().min(0).max(999).optional(),
});

export type MetodoPagoPublic = {
  id: string;
  tipo: MetodoPagoTipo;
  nombre: string;
  moneda: MetodoPagoMoneda;
  datos_json: MetodoPagoDatos;
  instrucciones: string | null;
  orden: number;
};

export type MetodoPagoRow = MetodoPagoPublic & {
  activo: boolean;
  created_at: string;
  updated_at: string;
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export type ComputedPaymentAmount = {
  amount: number;
  currency: MetodoPagoMoneda;
  display: string;
  /** Ready to paste into a banking / Binance / Zelle app (no currency symbols or thousands separators). */
  copyValue: string;
  subtitle: string;
  /** How many USD the customer saves vs BCV nominal total when paying in USDT. */
  savingsUsd?: number;
  fallback?: boolean;
};

/**
 * Computes the exact amount to pay for a given method:
 * - VES: `totalBs` (or `totalUsd * tasaBcv`).
 * - USDT: `totalBs / tasaUsdt` (menu priced at BCV USD, so paying in USDT reflects the BCV/USDT spread).
 * - USD: `totalUsd` directly.
 */
export function computePaymentAmount(input: {
  moneda: MetodoPagoMoneda;
  totalUsd: number;
  totalBs: number | null;
  tasaBcv: number | null;
  tasaUsdt: number | null;
}): ComputedPaymentAmount {
  const totalUsd = round2(Math.max(0, input.totalUsd));
  const bs =
    input.totalBs != null && Number.isFinite(input.totalBs) && input.totalBs > 0
      ? round2(input.totalBs)
      : input.tasaBcv != null && Number.isFinite(input.tasaBcv) && input.tasaBcv > 0
        ? round2(totalUsd * input.tasaBcv)
        : null;

  if (input.moneda === "VES") {
    if (bs != null) {
      return {
        amount: bs,
        currency: "VES",
        display: `Bs ${formatVes(bs)}`,
        copyValue: bs.toFixed(2),
        subtitle:
          input.tasaBcv != null && input.tasaBcv > 0
            ? `Ref. $${totalUsd.toFixed(2)} @ ${formatVes(input.tasaBcv)} Bs (BCV)`
            : `Ref. $${totalUsd.toFixed(2)} USD`,
      };
    }
    return {
      amount: totalUsd,
      currency: "USD",
      display: `$${totalUsd.toFixed(2)} USD`,
      copyValue: totalUsd.toFixed(2),
      subtitle: "Tasa BCV no disponible; consultá el monto en Bs por WhatsApp",
      fallback: true,
    };
  }

  if (input.moneda === "USDT") {
    const tasaUsdt =
      input.tasaUsdt != null && Number.isFinite(input.tasaUsdt) && input.tasaUsdt > 0 ? input.tasaUsdt : null;
    if (bs != null && tasaUsdt != null) {
      const usdt = round2(bs / tasaUsdt);
      const savingsUsd = totalUsd - usdt > 0.01 ? round2(totalUsd - usdt) : undefined;
      return {
        amount: usdt,
        currency: "USDT",
        display: `${usdt.toFixed(2)} USDT`,
        copyValue: usdt.toFixed(2),
        subtitle: `Bs ${formatVes(bs)} ÷ ${formatVes(tasaUsdt)} Bs/USDT`,
        ...(savingsUsd ? { savingsUsd } : {}),
      };
    }
    return {
      amount: totalUsd,
      currency: "USDT",
      display: `${totalUsd.toFixed(2)} USDT`,
      copyValue: totalUsd.toFixed(2),
      subtitle: "Tasa USDT no disponible ahora; monto en USD de referencia",
      fallback: true,
    };
  }

  return {
    amount: totalUsd,
    currency: "USD",
    display: `$${totalUsd.toFixed(2)} USD`,
    copyValue: totalUsd.toFixed(2),
    subtitle: bs != null ? `Ref. Bs ${formatVes(bs)} (BCV)` : "Monto en dólares",
  };
}

/** Strip formatting characters Venezuelan bank apps reject when pasting phone/CI/account numbers. */
export function digitsOnly(raw: string): string {
  return raw.replace(/\D/g, "");
}

export type CopyField = {
  key: string;
  label: string;
  display: string;
  /** Clean text copied to clipboard so the customer can paste straight into their bank/wallet app. */
  copyValue: string;
};

/** Ordered list of copyable data rows for a payment method on the customer portal. */
export function extractCopyFields(metodo: Pick<MetodoPagoPublic, "tipo" | "datos_json">): CopyField[] {
  const d = metodo.datos_json || {};
  const fields: CopyField[] = [];

  if (d.banco) {
    const display = d.codigo_banco ? `${d.codigo_banco} · ${d.banco}` : d.banco;
    fields.push({
      key: "banco",
      label: "Banco",
      display,
      copyValue: d.codigo_banco ? d.codigo_banco : d.banco,
    });
  }
  if (d.cuenta) {
    const clean = digitsOnly(d.cuenta) || d.cuenta.trim();
    fields.push({
      key: "cuenta",
      label: d.tipo_cuenta ? `Cuenta (${d.tipo_cuenta})` : "Nº de cuenta",
      display: d.cuenta.trim(),
      copyValue: clean,
    });
  }
  if (d.cedula) {
    const clean = digitsOnly(d.cedula) || d.cedula.trim();
    fields.push({
      key: "cedula",
      label: "Cédula / RIF",
      display: d.cedula.trim(),
      copyValue: clean,
    });
  }
  if (d.telefono) {
    const clean = digitsOnly(d.telefono) || d.telefono.trim();
    fields.push({
      key: "telefono",
      label: "Teléfono",
      display: d.telefono.trim(),
      copyValue: clean,
    });
  }
  if (d.binance_id) {
    const clean = d.binance_id.replace(/\s+/g, "");
    fields.push({
      key: "binance_id",
      label: "Binance Pay ID",
      display: d.binance_id.trim(),
      copyValue: clean,
    });
  }
  if (d.correo) {
    const clean = d.correo.trim().toLowerCase();
    fields.push({
      key: "correo",
      label: metodo.tipo === "zelle" ? "Correo Zelle" : "Correo",
      display: clean,
      copyValue: clean,
    });
  }
  if (d.titular) {
    fields.push({
      key: "titular",
      label: "Titular",
      display: d.titular.trim(),
      copyValue: d.titular.trim(),
    });
  }
  if (d.dato_extra) {
    fields.push({
      key: "dato_extra",
      label: "Dato",
      display: d.dato_extra.trim(),
      copyValue: d.dato_extra.trim(),
    });
  }

  return fields;
}

/** Multi-line summary for the "Copiar todos los datos" shortcut button. */
export function formatCopyAll(
  metodo: Pick<MetodoPagoPublic, "nombre" | "tipo" | "datos_json">,
  amountDisplay: string,
): string {
  const lines = [metodo.nombre, `Monto: ${amountDisplay}`];
  for (const f of extractCopyFields(metodo)) {
    lines.push(`${f.label}: ${f.display}`);
  }
  return lines.join("\n");
}
