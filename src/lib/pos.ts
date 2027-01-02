import { z } from "zod";
import { cartLineSchema, type PedidoEstado } from "./orders";
import { isValidPedidoCodigo } from "./portalPrivacy";
import { cajaAuthHeaders } from "./cajaPinClient";
import { fetchIdempotente } from "./idempotenciaClient";

export const POS_TIPOS = ["local", "pickup", "delivery"] as const;
export type PosTipo = (typeof POS_TIPOS)[number];

export const METODOS_PAGO = [
  "efectivo",
  "efectivo_usd",
  "efectivo_ves",
  "pago_movil",
  "transferencia",
  "tarjeta",
  "binance",
  "zelle",
  "otro",
] as const;
export type MetodoPago = (typeof METODOS_PAGO)[number];

/** Methods the cashier taps; generic `efectivo` stays in the schema for older rows. */
export const METODOS_PAGO_PICKER = [
  "pago_movil",
  "transferencia",
  "tarjeta",
  "binance",
  "zelle",
  "otro",
] as const;

export const METODO_PAGO_LABELS: Record<MetodoPago, string> = {
  efectivo: "Efectivo",
  efectivo_usd: "Efectivo en dólares",
  efectivo_ves: "Efectivo en bolívares",
  pago_movil: "Pago Móvil",
  transferencia: "Transferencia",
  tarjeta: "Tarjeta",
  binance: "Binance Pay",
  zelle: "Zelle",
  otro: "Otro",
};

export function isMetodoEfectivo(metodo: string | null | undefined): boolean {
  return metodo === "efectivo" || metodo === "efectivo_usd" || metodo === "efectivo_ves";
}

export function labelMetodoPago(metodo: string | null | undefined): string {
  if (!metodo) return "";
  if (metodo === "sin_especificar") return "Sin especificar";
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
    retiro_tercero: z.boolean().optional(),
    reparto_modo: z.enum(["local", "externo"]).nullable().optional(),
    cupon_codigo: z.string().trim().max(40).nullable().optional(),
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
      if (body.reparto_modo !== "externo" && !body.zona_id?.trim()) {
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
  motivo: z.string().trim().max(240).optional(),
  devolver: z.boolean().optional(),
});

export const assignRepartidorRequestSchema = z.object({
  pedido_id: z.uuid(),
  repartidor_id: z.uuid().nullable(),
});

/** Primary POS action for a web/counter order sitting in the inbox. */
export function nextPosStep(
  estado: PedidoEstado,
  tipo: string | null,
): { estado: PedidoEstado; label: string } | null {
  switch (estado) {
    case "nuevo":
      if (tipo === "local") return { estado: "en_preparacion", label: "Confirmar a cocina" };
      return { estado: "esperando_pago", label: "Confirmar" };
    case "esperando_pago":
    case "pago_en_revision":
      return { estado: "pagado", label: "Pago recibido" };
    case "pagado":
      return { estado: "en_preparacion", label: "A cocina" };
    case "en_preparacion":
      return { estado: "listo", label: "Listo" };
    case "listo":
      if (tipo === "delivery") return { estado: "en_camino", label: "En camino" };
      return { estado: "entregado", label: "Entregado" };
    default:
      return null;
  }
}

/** Acorta el recorrido cuando el negocio no usa pantalla de cocina ni repartidores. */
export function nextPosStepConModulos(
  estado: PedidoEstado,
  tipo: string | null,
  modulos: { cocina: boolean; delivery: boolean },
): { estado: PedidoEstado; label: string } | null {
  const step = nextPosStep(estado, tipo);
  if (!step) return null;
  if (!modulos.cocina) {
    if (step.estado === "en_preparacion") return { estado: "listo", label: "Listo" };
  }
  if (!modulos.delivery && step.estado === "en_camino") return { estado: "entregado", label: "Entregado" };
  return step;
}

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

const CUENTA_ABIERTA_ESTADOS: readonly PedidoEstado[] = [
  "en_preparacion",
  "listo",
  "entregado",
  "esperando_pago",
];

/** An order the cashier still has to collect on. A stamped `pagado_at` closes the tab. */
export function isCuentaAbierta(
  estado: PedidoEstado,
  canal: string,
  pagadoAt?: string | null,
): boolean {
  if (pagadoAt) return false;
  if (canal !== "pos" && canal !== "salon" && canal !== "mesa") return false;
  return CUENTA_ABIERTA_ESTADOS.includes(estado);
}

/** Counter delivery that caja still has to dispatch. */
export const DESPACHO_CAJA_ESTADOS: readonly PedidoEstado[] = ["pagado", "en_preparacion", "listo"];

export function isDespachoCaja(pedido: {
  canal: string;
  tipo: string | null;
  estado: PedidoEstado;
  pagado_at?: string | null;
}): boolean {
  return (
    pedido.canal === "pos" &&
    pedido.tipo === "delivery" &&
    Boolean(pedido.pagado_at) &&
    DESPACHO_CAJA_ESTADOS.includes(pedido.estado)
  );
}

export async function cobrarStaffPedidos(
  token: string,
  pedidoIds: string[],
  metodo: MetodoPago,
  opciones?: {
    total_esperado?: number;
    partes?: { metodo_pago: MetodoPago; monto_usd: number; referencia?: string }[];
  },
): Promise<
  | { ok: true; cobrados: { id: string; estado: PedidoEstado; metodo_pago: string; pagado_at: string }[] }
  | { ok: false; error: string }
> {
  try {
    const res = await fetchIdempotente("/api/pos/cobrar", {
      method: "POST",
      headers: cajaAuthHeaders(token, true),
      body: JSON.stringify({ pedido_ids: pedidoIds, metodo_pago: metodo, ...opciones }),
    }, { persistente: true });
    const json = (await res.json().catch(() => null)) as {
      ok?: boolean;
      error?: string;
      cobrados?: { id: string; estado: PedidoEstado; metodo_pago: string; pagado_at: string }[];
    } | null;
    if (!res.ok || !json?.ok || !Array.isArray(json.cobrados)) {
      return { ok: false, error: json?.error || `Error ${res.status}` };
    }
    return { ok: true, cobrados: json.cobrados };
  } catch {
    return { ok: false, error: "Sin conexión con el servidor" };
  }
}

export async function deleteStaffPedido(
  token: string,
  codigo: string,
  opciones?: { motivo?: string; devolver?: boolean },
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await fetchIdempotente("/api/pos/pedidos", {
      method: "DELETE",
      headers: cajaAuthHeaders(token, true),
      body: JSON.stringify({ codigo, ...opciones }),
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
