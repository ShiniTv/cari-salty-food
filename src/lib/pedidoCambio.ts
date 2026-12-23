import { z } from "zod";
import type { PedidoEstado } from "./orders";

/** Customer may still ask for a change before the kitchen starts. */
export const CLIENTE_CAMBIO_ESTADOS: readonly PedidoEstado[] = [
  "nuevo",
  "disponible",
  "esperando_pago",
  "pago_en_revision",
  "pagado",
];

export const clienteCambioRequestSchema = z.object({
  mensaje: z
    .string()
    .trim()
    .min(4, "Contanos qué querés cambiar")
    .max(280, "El mensaje es demasiado largo"),
});

export function canClientePedirCambio(estado: string): boolean {
  return (CLIENTE_CAMBIO_ESTADOS as readonly string[]).includes(estado);
}

export function appendClienteCambio(notas: string | null | undefined, mensaje: string): string | null {
  const line = `Cambio pedido: ${mensaje.trim()}`;
  const kept = (notas ?? "")
    .split("\n")
    .map((row) => row.trimEnd())
    .filter((row) => row.trim() && !row.trim().startsWith("Cambio pedido:"))
    .join("\n");
  const next = kept ? `${kept}\n${line}` : line;
  if (next.length > 500) return null;
  return next;
}
