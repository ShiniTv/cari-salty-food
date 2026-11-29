import { z } from "zod";
import type { PedidoEstado } from "./orders";
import { isValidLatLng, roundForPublic, type LatLng } from "./geo";

/** How often the courier's device sends a position while on shift. */
export const LOCATION_SEND_INTERVAL_MS = 12_000;

/** Admin view: a position older than this is shown as "sin señal". */
export const LOCATION_ADMIN_STALE_MS = 60_000;

/** Customer view: no position newer than this and the tracker says "sin señal". */
export const LOCATION_PUBLIC_MAX_AGE_MS = 5 * 60_000;

/** How many active deliveries one courier can hold at the same time ("Tomar pedido"). */
export const MAX_PEDIDOS_POR_REPARTIDOR = 3;

/** Estados in which a delivery is on the courier's list. */
export const ACTIVE_REPARTO_ESTADOS: readonly PedidoEstado[] = ["listo", "en_camino"];

/** How a courier can collect the money on a delivery nobody has paid yet. */
export const COBRO_ENTREGA_METODOS = [
  "efectivo_usd",
  "efectivo_ves",
  "pago_movil",
  "transferencia",
  "tarjeta",
  "otro",
] as const;
export type CobroEntregaMetodo = (typeof COBRO_ENTREGA_METODOS)[number];

export const COBRO_ENTREGA_LABELS: Record<CobroEntregaMetodo, string> = {
  efectivo_usd: "Efectivo en dólares",
  efectivo_ves: "Efectivo en bolívares",
  pago_movil: "Pago Móvil",
  transferencia: "Transferencia",
  tarjeta: "Tarjeta",
  otro: "Otro",
};

/** Body of a position update. The database re-checks ranges and stamps `updated_at`. */
export const repartidorUbicacionSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  precision_m: z.number().min(0).max(100_000).nullable().optional(),
  heading: z.number().min(0).lt(360).nullable().optional(),
  en_turno: z.boolean(),
});
export type RepartidorUbicacion = z.infer<typeof repartidorUbicacionSchema>;

export function locationAgeMs(updatedAtIso: string, nowMs: number = Date.now()): number {
  const t = Date.parse(updatedAtIso);
  if (!Number.isFinite(t)) return Number.POSITIVE_INFINITY;
  return Math.max(0, nowMs - t);
}

export function isLocationFresh(updatedAtIso: string, maxAgeMs: number, nowMs: number = Date.now()): boolean {
  return locationAgeMs(updatedAtIso, nowMs) <= maxAgeMs;
}

/** "ahora", "hace 45 s", "hace 3 min", "hace 2 h". */
export function formatHace(ms: number): string {
  if (!Number.isFinite(ms)) return "sin datos";
  const sec = Math.round(ms / 1000);
  if (sec < 10) return "ahora";
  if (sec < 60) return `hace ${sec} s`;
  const min = Math.round(sec / 60);
  if (min < 60) return `hace ${min} min`;
  return `hace ${Math.round(min / 60)} h`;
}

export type DriverStatus = "en_linea" | "sin_senal" | "fuera_de_turno";

/** What the admin sees for each courier: on shift with a fresh fix, on shift but silent, or off. */
export function driverStatus(
  row: { en_turno: boolean; updated_at: string },
  nowMs: number = Date.now(),
): DriverStatus {
  if (!row.en_turno) return "fuera_de_turno";
  return isLocationFresh(row.updated_at, LOCATION_ADMIN_STALE_MS, nowMs) ? "en_linea" : "sin_senal";
}

/** First word of a display name, for the customer view ("Carlos"). */
export function firstName(displayName: string | null | undefined): string | null {
  const first = displayName?.trim().split(/\s+/)[0];
  return first ? first : null;
}

/**
 * Delivering an order nobody has paid yet means collecting cash at the door, so the
 * courier must say how the money came in. Paid orders need nothing extra.
 */
export function entregaRequiereCobro(estadoActual: PedidoEstado, pagadoAt: string | null): boolean {
  return estadoActual === "en_camino" && !pagadoAt;
}

/** Whether a delivery can be shown on a map (pin present and valid). */
export function hasDestinoPin(p: { lat: number | null; lng: number | null }): boolean {
  return isValidLatLng({ lat: p.lat ?? undefined, lng: p.lng ?? undefined });
}

/** What the customer's tracker can show about the courier. */
export type PublicTrackingState = "en_ruta" | "sin_senal" | "no_disponible";

export type PublicTracking = {
  state: PublicTrackingState;
  /** Courier position, rounded for privacy. Only set when state is "en_ruta". */
  position: LatLng | null;
  /** ISO time of the courier's last fix (null if none). */
  updated_at: string | null;
};

/**
 * Decides what the customer sees. The courier's exact position never leaves the server:
 * it is rounded (see `roundForPublic`) and only shown while the order is on the road,
 * the courier is on shift and the fix is recent.
 */
export function publicTracking(input: {
  estado: PedidoEstado;
  tipo: string | null;
  repartidorId: string | null;
  ubicacion: { en_turno: boolean; lat: number; lng: number; updated_at: string } | null;
  nowMs?: number;
}): PublicTracking {
  const nowMs = input.nowMs ?? Date.now();
  const onRoad = input.tipo === "delivery" && input.estado === "en_camino" && !!input.repartidorId;
  if (!onRoad) return { state: "no_disponible", position: null, updated_at: null };

  const u = input.ubicacion;
  if (!u || !u.en_turno || !isLocationFresh(u.updated_at, LOCATION_PUBLIC_MAX_AGE_MS, nowMs)) {
    return { state: "sin_senal", position: null, updated_at: u?.updated_at ?? null };
  }
  return {
    state: "en_ruta",
    position: roundForPublic({ lat: u.lat, lng: u.lng }),
    updated_at: u.updated_at,
  };
}
