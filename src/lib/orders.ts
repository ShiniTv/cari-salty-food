import { z } from "zod";
import { isCleanInstallation } from "./installation";
import { checkRateLimitMemory } from "./ratelimit";
import {
  mergeModifierNotes,
  selectedModifierSchema,
  validateAndPriceModifiers,
  type ModifierGroup,
} from "./modificadores";

export const PEDIDO_ESTADOS = [
  "nuevo",
  "disponible",
  "no_disponible",
  "ajuste_pendiente",
  "esperando_pago",
  "pago_en_revision",
  "pagado",
  "en_preparacion",
  "listo",
  "en_camino",
  "entregado",
  "cancelado",
] as const;

export type PedidoEstado = (typeof PEDIDO_ESTADOS)[number];

export const ESTADO_LABELS: Record<PedidoEstado, string> = {
  nuevo: "Nuevo — esperando local",
  disponible: "Disponible",
  no_disponible: "No disponible",
  ajuste_pendiente: "Esperando tu cambio",
  esperando_pago: "Esperando tu pago",
  pago_en_revision: "Comprobante en revisión",
  pagado: "Pago confirmado",
  en_preparacion: "En preparación",
  listo: "Listo",
  en_camino: "En camino",
  entregado: "Entregado",
  cancelado: "Cancelado",
};

export const cartLineSchema = z.object({
  id: z.string().min(1).max(80),
  title: z.string().min(1).max(120).optional(),
  price: z.number().nonnegative().optional(),
  qty: z.number().int().min(1).max(50),
  notes: z.string().max(200).optional(),
  image: z.string().max(500).optional(),
  modificadores: z.array(selectedModifierSchema).max(30).optional(),
});

export const pedidoRequestSchema = z
  .object({
    items_json: z.array(cartLineSchema).min(1).max(40),
    total_estimado: z.number().optional(),
    nombre_cliente: z.string().trim().min(1).max(80),
    telefono: z
      .string()
      .trim()
      .min(7)
      .max(30)
      .refine((v) => /\d{7,}/.test(v.replace(/\D/g, "")), "Teléfono inválido"),
    notas: z.string().max(500).nullable().optional(),
    tipo: z.enum(["delivery", "pickup", "local"]),
    direccion: z.string().max(240).nullable().optional(),
    /** Delivery zone id — cost resolved server-side; never trust client fee. */
    zona_id: z.string().min(1).max(80).nullable().optional(),
    /** Optional coupon code validated and applied server-side. */
    cupon_codigo: z.string().trim().max(32).nullable().optional(),
    /** Optional map pin chosen by the customer. Only meaningful for delivery. */
    lat: z.number().min(-90).max(90).nullable().optional(),
    lng: z.number().min(-180).max(180).nullable().optional(),
    referencia: z.string().trim().max(240).nullable().optional(),
    /**
     * Opaque mesa QR token. Required when tipo=local from the public checkout.
     * Server resolves it to mesa_id — never trust a client-supplied mesa UUID.
     */
    mesa_token: z.string().trim().min(8).max(64).nullable().optional(),
    /** Pickup collected by a courier the customer sent. Ignored unless tipo is pickup. */
    retiro_tercero: z.boolean().optional(),
    /** local = restaurant courier. externo = courier the customer asked the shop to find. */
    reparto_modo: z.enum(["local", "externo"]).nullable().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.tipo === "local" && !val.mesa_token?.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["mesa_token"],
        message: "Escaneá el QR de la mesa para pedir en local",
      });
    }
  });

export type PedidoRequest = z.infer<typeof pedidoRequestSchema>;
export type CartLineInput = z.infer<typeof cartLineSchema>;

export type CatalogPriceRow = {
  id: string;
  titulo: string;
  precio: number;
  disponible: boolean;
  imagen_url?: string | null;
  modificadores?: ModifierGroup[];
  /** null/undefined = sin control de stock. */
  stock?: number | null;
  kind?: "item" | "combo";
  componentes?: { id: string; qty: number; title?: string; stock?: number | null; disponible?: boolean }[];
};

export type RecalculateOptions = {
  /** Active site-wide promo discount (0–100). Applied to item subtotal only. */
  descuentoPct?: number | null;
  /** Additional server-validated coupon discount in USD (capped at remaining subtotal). */
  cuponDescuentoUsd?: number | null;
  /** Delivery fee in USD (0 for pickup). Never trust client — resolve server-side. */
  costoEnvio?: number | null;
};

export type RecalculateOk = {
  ok: true;
  items: {
    id: string;
    title: string;
    price: number;
    qty: number;
    notes?: string;
    image?: string | null;
    kind?: "item" | "combo";
    componentes?: { id: string; qty: number; title?: string }[];
  }[];
  subtotal: number;
  descuento: number;
  descuento_pct: number;
  cupon_descuento: number;
  costo_envio: number;
  total: number;
};

export function recalculatePedido(
  lines: CartLineInput[],
  catalog: CatalogPriceRow[],
  opts: RecalculateOptions = {},
): RecalculateOk | { ok: false; error: string } {
  const byId = new Map(catalog.map((c) => [c.id, c]));
  const items: RecalculateOk["items"] = [];
  let subtotal = 0;

  for (const line of lines) {
    const row = byId.get(line.id);
    if (!row) return { ok: false, error: `Ítem no válido: ${line.id}` };
    if (!row.disponible) return { ok: false, error: `Ítem no disponible: ${row.titulo}` };
    if (row.stock != null && line.qty > row.stock) {
      return { ok: false, error: `Sin stock suficiente: ${row.titulo}` };
    }
    if (row.kind === "combo") {
      for (const comp of row.componentes ?? []) {
        if (comp.disponible === false) return { ok: false, error: `Combo no disponible: ${row.titulo}` };
        if (comp.stock != null && line.qty * comp.qty > comp.stock) {
          return { ok: false, error: `Sin stock suficiente: ${row.titulo}` };
        }
      }
    }
    const basePrice = Number(row.precio);
    if (!Number.isFinite(basePrice) || basePrice < 0) return { ok: false, error: "Precio inválido en catálogo" };

    const modResult = validateAndPriceModifiers(row.modificadores ?? [], line.modificadores);
    if (!modResult.ok) return { ok: false, error: `${row.titulo}: ${modResult.error}` };

    const price = Math.round((basePrice + modResult.extraUsd) * 100) / 100;
    const notes = mergeModifierNotes(modResult.labels, line.notes);

    items.push({
      id: row.id,
      title: row.titulo,
      price,
      qty: line.qty,
      notes,
      image: row.imagen_url || null,
      ...(row.kind === "combo"
        ? {
            kind: "combo" as const,
            componentes: (row.componentes ?? []).map((c) => ({ id: c.id, qty: c.qty, title: c.title })),
          }
        : {}),
    });
    subtotal += price * line.qty;
  }

  subtotal = Math.round(subtotal * 100) / 100;
  const pctRaw = Number(opts.descuentoPct ?? 0);
  const descuento_pct =
    Number.isFinite(pctRaw) && pctRaw > 0 ? Math.min(100, Math.max(0, Math.round(pctRaw * 100) / 100)) : 0;
  const descuentoPromo = descuento_pct > 0 ? Math.round(subtotal * (descuento_pct / 100) * 100) / 100 : 0;
  const cuponRaw = Number(opts.cuponDescuentoUsd ?? 0);
  const cupon_descuento =
    Number.isFinite(cuponRaw) && cuponRaw > 0
      ? Math.min(Math.max(0, Math.round((subtotal - descuentoPromo) * 100) / 100), Math.round(cuponRaw * 100) / 100)
      : 0;
  const descuento = Math.round((descuentoPromo + cupon_descuento) * 100) / 100;
  const costo_envio =
    opts.costoEnvio != null && Number.isFinite(Number(opts.costoEnvio)) && Number(opts.costoEnvio) > 0
      ? Math.round(Number(opts.costoEnvio) * 100) / 100
      : 0;
  const total = Math.round((subtotal - descuento + costo_envio) * 100) / 100;

  return { ok: true, items, subtotal, descuento, descuento_pct, cupon_descuento, costo_envio, total };
}

/** Short human code e.g. CARI-A3F2K9 (supports custom white-label prefix). Older 4-character codes remain valid. */
export function generatePedidoCodigo(prefix = isCleanInstallation() ? "PED" : "CARI"): string {
  const cleanPrefix = prefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6) || (isCleanInstallation() ? "PED" : "CARI");
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  for (const b of bytes) code += alphabet[b % alphabet.length];
  return `${cleanPrefix}-${code}`;
}

/**
 * Rate limit — durable (Upstash/Vercel KV) with per-instance in-memory fallback.
 * @deprecated use checkRateLimitDurable from ./ratelimit
 */
export function checkRateLimit(key: string, limit = 20, windowMs = 60_000): boolean {
  return checkRateLimitMemory(key, limit, windowMs);
}

export function getClientIp(request: Request): string {
  const vercel = request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  if (vercel) return vercel;
  const cf = request.headers.get("cf-connecting-ip")?.trim();
  if (cf) return cf;
  const real = request.headers.get("x-real-ip")?.trim();
  if (real) return real;
  const xff = request.headers.get("x-forwarded-for");
  if (xff) {
    const parts = xff.split(",").map((p) => p.trim()).filter(Boolean);
    return parts[parts.length - 1] || parts[0] || "unknown";
  }
  return "unknown";
}
