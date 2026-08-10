import { z } from "zod";

export const PEDIDO_ESTADOS = [
  "nuevo",
  "disponible",
  "no_disponible",
  "esperando_pago",
  "pago_en_revision",
  "pagado",
  "en_preparacion",
  "listo",
  "entregado",
  "cancelado",
] as const;

export type PedidoEstado = (typeof PEDIDO_ESTADOS)[number];

export const ESTADO_LABELS: Record<PedidoEstado, string> = {
  nuevo: "Nuevo — esperando local",
  disponible: "Disponible",
  no_disponible: "No disponible",
  esperando_pago: "Esperando tu pago",
  pago_en_revision: "Comprobante en revisión",
  pagado: "Pago confirmado",
  en_preparacion: "En preparación",
  listo: "Listo",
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
});

export const pedidoRequestSchema = z.object({
  items_json: z.array(cartLineSchema).min(1).max(40),
  total_estimado: z.number().optional(),
  nombre_cliente: z.string().min(1).max(80),
  telefono: z.string().min(7).max(30),
  notas: z.string().max(500).nullable().optional(),
  tipo: z.enum(["delivery", "pickup"]),
  direccion: z.string().max(240).nullable().optional(),
});

export type PedidoRequest = z.infer<typeof pedidoRequestSchema>;
export type CartLineInput = z.infer<typeof cartLineSchema>;

export type CatalogPriceRow = {
  id: string;
  titulo: string;
  precio: number;
  disponible: boolean;
  imagen_url?: string | null;
};

export function recalculatePedido(
  lines: CartLineInput[],
  catalog: CatalogPriceRow[],
):
  | {
      ok: true;
      items: { id: string; title: string; price: number; qty: number; notes?: string; image?: string | null }[];
      total: number;
    }
  | { ok: false; error: string } {
  const byId = new Map(catalog.map((c) => [c.id, c]));
  const items: { id: string; title: string; price: number; qty: number; notes?: string; image?: string | null }[] = [];
  let total = 0;

  for (const line of lines) {
    const row = byId.get(line.id);
    if (!row) return { ok: false, error: `Ítem no válido: ${line.id}` };
    if (!row.disponible) return { ok: false, error: `Ítem no disponible: ${row.titulo}` };
    const price = Number(row.precio);
    if (!Number.isFinite(price) || price < 0) return { ok: false, error: "Precio inválido en catálogo" };
    items.push({
      id: row.id,
      title: row.titulo,
      price,
      qty: line.qty,
      notes: line.notes,
      image: row.imagen_url || line.image || null,
    });
    total += price * line.qty;
  }

  return { ok: true, items, total: Math.round(total * 100) / 100 };
}

/** Short human code e.g. CARI-A3F2 */
export function generatePedidoCodigo(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  for (const b of bytes) code += alphabet[b % alphabet.length];
  return `CARI-${code}`;
}

const rateMap = new Map<string, { count: number; reset: number }>();
const MAX_RATE_KEYS = 5000;

function pruneRateMap(now: number) {
  if (rateMap.size < MAX_RATE_KEYS) return;
  for (const [k, v] of rateMap) {
    if (v.reset < now) rateMap.delete(k);
  }
  if (rateMap.size >= MAX_RATE_KEYS) {
    const first = rateMap.keys().next().value;
    if (first) rateMap.delete(first);
  }
}

export function checkRateLimit(key: string, limit = 20, windowMs = 60_000): boolean {
  const now = Date.now();
  pruneRateMap(now);
  const entry = rateMap.get(key);
  if (!entry || entry.reset < now) {
    rateMap.set(key, { count: 1, reset: now + windowMs });
    return true;
  }
  if (entry.count >= limit) return false;
  entry.count += 1;
  return true;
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
