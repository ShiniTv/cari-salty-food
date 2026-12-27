import { z } from "zod";
import type { PedidoEstado } from "./orders";
import { METODOS_PAGO, isMetodoEfectivo, type MetodoPago } from "./pos";

export const cobrarPedidoRequestSchema = z.object({
  pedido_ids: z.array(z.uuid()).min(1).max(20),
  metodo_pago: z.enum(METODOS_PAGO),
  referencia: z.string().trim().max(120).optional(),
  total_esperado: z.number().min(0).optional(),
  partes: z
    .array(
      z.object({
        metodo_pago: z.enum(METODOS_PAGO),
        monto_usd: z.number().positive().max(1_000_000).refine(
          (v) => Math.abs(v * 100 - Math.round(v * 100)) < 0.000001,
          "El importe admite hasta dos decimales",
        ),
        referencia: z.string().trim().max(120).optional(),
      }),
    )
    .min(2)
    .max(8)
    .optional(),
});

export type CobroPedidoInput = {
  id: string;
  codigo: string;
  estado: PedidoEstado;
  canal: string;
  mesa_id: string | null;
  pagado_at: string | null;
  metodo_pago: string | null;
};

export type CobroPatch = {
  metodo_pago: MetodoPago;
  pagado_at: string;
  estado?: "pagado";
};

const COBRO_AVANZA_A_PAGADO: readonly PedidoEstado[] = ["esperando_pago", "pago_en_revision"];
const COBRO_CONSERVA_ESTADO: readonly PedidoEstado[] = [
  "pagado",
  "en_preparacion",
  "listo",
  "entregado",
  "disponible",
];

/**
 * What the server writes when caja or GM records a payment.
 * Orders already in the kitchen keep their estado so the ticket does not
 * jump back to the queue. `pagado_at` is always stamped here: recepción
 * cannot write that column, and the stamp trigger only fires when estado
 * changes to `pagado`.
 */
export function planCobro(
  pedido: CobroPedidoInput,
  metodo: MetodoPago,
  nowIso: string,
): { ok: true; patch: CobroPatch } | { ok: false; status: 409; error: string } {
  if (pedido.pagado_at) {
    return { ok: false, status: 409, error: `${pedido.codigo} ya está cobrado` };
  }
  if (pedido.estado === "cancelado" || pedido.estado === "no_disponible") {
    return { ok: false, status: 409, error: `${pedido.codigo} ya no admite cobro` };
  }
  if (COBRO_AVANZA_A_PAGADO.includes(pedido.estado)) {
    return { ok: true, patch: { metodo_pago: metodo, pagado_at: nowIso, estado: "pagado" } };
  }
  if (COBRO_CONSERVA_ESTADO.includes(pedido.estado)) {
    return { ok: true, patch: { metodo_pago: metodo, pagado_at: nowIso } };
  }
  return { ok: false, status: 409, error: `${pedido.codigo} todavía no se puede cobrar` };
}

/** A table close-out charges every open round together, all from the same mesa. */
export function assertLoteCobro(
  pedidos: CobroPedidoInput[],
): { ok: true } | { ok: false; status: 400 | 409; error: string } {
  if (pedidos.length <= 1) return { ok: true };
  const mesa = pedidos[0]?.mesa_id;
  if (!mesa || pedidos.some((p) => p.mesa_id !== mesa)) {
    return { ok: false, status: 400, error: "Cobrar mesa pide rondas de la misma mesa" };
  }
  if (pedidos.some((p) => p.canal !== "pos" && p.canal !== "salon" && p.canal !== "mesa")) {
    return { ok: false, status: 400, error: "Cobrar mesa solo cierra cuentas de mostrador o salón" };
  }
  return { ok: true };
}

export function vueltoEfectivo(input: {
  metodo: MetodoPago;
  totalUsd: number;
  totalBs: number | null;
  recibido: number;
}):
  | { ok: true; vuelto: number; moneda: "USD" | "VES" | null }
  | { ok: false; error: string } {
  if (!isMetodoEfectivo(input.metodo)) return { ok: true, vuelto: 0, moneda: null };
  if (!Number.isFinite(input.recibido) || input.recibido <= 0) {
    return { ok: false, error: "Indicá el monto recibido" };
  }
  const debido = input.metodo === "efectivo_ves" ? input.totalBs : input.totalUsd;
  if (debido == null) {
    return { ok: true, vuelto: 0, moneda: null };
  }
  const recibido = Math.round(input.recibido * 100) / 100;
  const falta = Math.round((debido - recibido) * 100) / 100;
  if (falta > 0) return { ok: false, error: "El monto recibido no cubre el total" };
  return {
    ok: true,
    vuelto: Math.round((recibido - debido) * 100) / 100,
    moneda: input.metodo === "efectivo_ves" ? "VES" : "USD",
  };
}
