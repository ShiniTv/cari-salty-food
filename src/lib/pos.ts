import { z } from "zod";
import { cartLineSchema, type PedidoEstado } from "./orders";
import { isValidPedidoCodigo } from "./portalPrivacy";

export const POS_TIPOS = ["local", "pickup", "delivery"] as const;
export type PosTipo = (typeof POS_TIPOS)[number];

export const METODOS_PAGO = [
  "efectivo",
  "efectivo_usd",
  "efectivo_ves",
  "pago_movil",
  "transferencia",
  "tarjeta",
  "otro",
] as const;
export type MetodoPago = (typeof METODOS_PAGO)[number];

/** Methods the cashier taps; generic `efectivo` stays in the schema for older rows. */
export const METODOS_PAGO_PICKER = [
  "pago_movil",
  "transferencia",
  "tarjeta",
  "otro",
] as const;

export const METODO_PAGO_LABELS: Record<MetodoPago, string> = {
  efectivo: "Efectivo",
  efectivo_usd: "Efectivo en dólares",
  efectivo_ves: "Efectivo en bolívares",
  pago_movil: "Pago Móvil",
  transferencia: "Transferencia",
  tarjeta: "Tarjeta",
  otro: "Otro",
};

export function isMetodoEfectivo(metodo: string | null | undefined): boolean {
  return metodo === "efectivo" || metodo === "efectivo_usd" || metodo === "efectivo_ves";
}

export function labelMetodoPago(metodo: string | null | undefined): string {
  if (!metodo) return "";
  if (metodo === "binance") return "Binance Pay";
  if (metodo === "zelle") return "Zelle";
  if (metodo in METODO_PAGO_LABELS) return METODO_PAGO_LABELS[metodo as MetodoPago];
  return metodo;
}

export const TIPO_LABELS: Record<PosTipo, string> = {
  local: "En local",
  pickup: "Para llevar",
  delivery: "Delivery",
};

export const posPedidoRequestSchema = z
  .object({
    items_json: z.array(cartLineSchema).min(1).max(60),
    tipo: z.enum(POS_TIPOS),
    nombre_cliente: z.string().max(80).nullable().optional(),
    telefono: z.string().max(30).nullable().optional(),
    notas: z.string().max(500).nullable().optional(),
    direccion: z.string().max(240).nullable().optional(),
    mesa: z.string().max(40).nullable().optional(),
    mesa_id: z.uuid().nullable().optional(),
    zona_id: z.string().min(1).max(80).nullable().optional(),
    /** True when the cashier already took the money. */
    cobrado: z.boolean().default(false),
    metodo_pago: z.enum(METODOS_PAGO).nullable().optional(),
  })
  .superRefine((body, ctx) => {
    if (body.tipo === "delivery") {
      if (!body.direccion?.trim()) {
        ctx.addIssue({ code: "custom", path: ["direccion"], message: "Dirección requerida para delivery" });
      }
      if (!body.telefono?.trim()) {
        ctx.addIssue({ code: "custom", path: ["telefono"], message: "Teléfono requerido para delivery" });
      }
      if (!body.zona_id?.trim()) {
        ctx.addIssue({ code: "custom", path: ["zona_id"], message: "Zona requerida para delivery" });
      }
    }
    if (body.cobrado && !body.metodo_pago) {
      ctx.addIssue({ code: "custom", path: ["metodo_pago"], message: "Indicá el método de pago" });
    }
  });

export type PosPedidoRequest = z.infer<typeof posPedidoRequestSchema>;

export const deletePedidoRequestSchema = z.object({
  codigo: z
    .string()
    .trim()
    .transform((value) => value.toUpperCase())
    .refine((value) => isValidPedidoCodigo(value), "Código inválido"),
});

/**
 * Where a counter order starts.
 *
 * In Venezuela a customer eating at the venue settles the bill after the meal, so a
 * `local` order goes straight to the kitchen and stays an open tab. Delivery is the
 * opposite: nothing moves until the money is in.
 */
export function initialEstadoForPos(tipo: PosTipo, cobrado: boolean): PedidoEstado {
  if (cobrado) return "pagado";
  if (tipo === "local") return "en_preparacion";
  return "esperando_pago";
}

/** An order the cashier still has to collect on. */
export function isCuentaAbierta(estado: PedidoEstado, canal: string): boolean {
  if (canal !== "pos" && canal !== "salon" && canal !== "mesa") return false;
  return (
    estado === "en_preparacion" ||
    estado === "listo" ||
    estado === "entregado" ||
    estado === "esperando_pago"
  );
}

export async function deleteStaffPedido(
  token: string,
  codigo: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await fetch("/api/pos/pedidos", {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ codigo }),
    });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    if (!res.ok || !json?.ok) {
      return { ok: false, error: json?.error || `Error ${res.status}` };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Sin conexión con el servidor" };
  }
}
