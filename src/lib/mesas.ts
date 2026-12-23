import { z } from "zod";
import type { PedidoEstado } from "./orders";

export type MesaRow = {
  id: string;
  numero: number;
  etiqueta: string | null;
  zona: string;
  capacidad: number | null;
  activa: boolean;
  sort_order: number;
  qr_token?: string | null;
  created_at: string;
};

/** Opaque URL-safe token for public /m/<token> links. */
export function generateMesaQrToken(bytes = 16): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const buf = crypto.getRandomValues(new Uint8Array(bytes));
  let out = "";
  for (const b of buf) out += alphabet[b % alphabet.length];
  return out;
}

export function mesaPublicPath(token: string): string {
  return `/m/${encodeURIComponent(token)}`;
}

export function mesaPublicUrl(origin: string, token: string): string {
  const base = origin.replace(/\/$/, "");
  return `${base}${mesaPublicPath(token)}`;
}

export const createMesaSchema = z.object({
  numero: z.number().int().min(1).max(999),
  etiqueta: z.string().trim().max(40).nullable().optional(),
  zona: z.string().trim().min(1).max(40).default("salon"),
  capacidad: z.number().int().min(1).max(50).nullable().optional(),
  activa: z.boolean().default(true),
  sort_order: z.number().int().min(0).max(9999).optional(),
});

export const updateMesaSchema = z.object({
  id: z.uuid(),
  numero: z.number().int().min(1).max(999).optional(),
  etiqueta: z.string().trim().max(40).nullable().optional(),
  zona: z.string().trim().min(1).max(40).optional(),
  capacidad: z.number().int().min(1).max(50).nullable().optional(),
  activa: z.boolean().optional(),
  sort_order: z.number().int().min(0).max(9999).optional(),
});

export const deleteMesaSchema = z.object({
  id: z.uuid(),
});

/** Denormalized label copied onto `pedidos.mesa` so KDS and receipts stay readable. */
export function formatMesaLabel(mesa: { numero: number; etiqueta?: string | null }): string {
  const tag = mesa.etiqueta?.trim();
  return tag ? `${mesa.numero} · ${tag}` : String(mesa.numero);
}

export type MesaStatus = "libre" | "cocina" | "listo" | "servido";

/**
 * Derives a table's visual status from its open local tickets.
 * Priority: listo (waiter must pick up) > cocina (cooking) > servido (waiting for bill) > libre.
 */
export function mesaStatusFromEstados(estados: readonly PedidoEstado[]): MesaStatus {
  if (estados.length === 0) return "libre";
  if (estados.includes("listo")) return "listo";
  if (
    estados.includes("en_preparacion") ||
    estados.includes("pagado") ||
    estados.includes("disponible") ||
    estados.includes("nuevo") ||
    estados.includes("ajuste_pendiente")
  ) {
    return "cocina";
  }
  if (estados.includes("entregado") || estados.includes("esperando_pago")) {
    return "servido";
  }
  return "libre";
}

export const MESA_STATUS_LABELS: Record<MesaStatus, string> = {
  libre: "Libre",
  cocina: "En cocina",
  listo: "Listo",
  servido: "Servida · cuenta abierta",
};
