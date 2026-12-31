import type { PedidoEstado } from "./orders";
import type { PosTipo } from "./pos";
import { rutaStaffActiva } from "./modulos";
import { modulosCliente } from "./useModulos";

/**
 * Staff roles. `gm` is the admin superuser (matches `is_gm()` in Postgres);
 * `recepcion`, `cocina` and `mesero` only ever reach `pedidos` (and `mesas`).
 * Keep in sync with the `profiles_role_check` constraint.
 */
export const STAFF_ROLES = ["gm", "recepcion", "cocina", "mesero", "repartidor", "viewer"] as const;

export type StaffRole = (typeof STAFF_ROLES)[number];

export const ROLE_LABELS: Record<StaffRole, string> = {
  gm: "Administrador",
  recepcion: "Recepción",
  cocina: "Cocina",
  mesero: "Mesero",
  repartidor: "Repartidor",
  viewer: "Sin acceso",
};

export type StaffRoute = "/gm" | "/pos" | "/salon" | "/cocina" | "/reparto";

export const ROUTE_LABELS: Record<StaffRoute, string> = {
  "/gm": "Panel de administración",
  "/pos": "Caja / Recepción",
  "/salon": "Salón / Mesas",
  "/cocina": "Pantalla de cocina",
  "/reparto": "Mis entregas",
};

/** Routes each role may open, in the order they should be offered. */
const ROLE_ROUTES: Record<StaffRole, readonly StaffRoute[]> = {
  gm: ["/gm", "/pos", "/salon", "/cocina"],
  recepcion: ["/pos"],
  cocina: ["/cocina"],
  mesero: ["/salon"],
  repartidor: ["/reparto"],
  viewer: [],
};

export function isStaffRole(value: unknown): value is StaffRole {
  return typeof value === "string" && (STAFF_ROLES as readonly string[]).includes(value);
}

export function parseStaffRole(value: unknown): StaffRole {
  return isStaffRole(value) ? value : "viewer";
}

/** Pantallas que se ofrecen al rol, sin las de módulos desactivados. */
export function routesForRole(role: StaffRole): readonly StaffRoute[] {
  const modulos = modulosCliente();
  return ROLE_ROUTES[role].filter((r) => rutaStaffActiva(modulos, r));
}

export function canAccessRoute(role: StaffRole, route: StaffRoute): boolean {
  return ROLE_ROUTES[role].includes(route);
}

/** Where a freshly logged-in account should land. `null` means no access at all. */
export function homeRouteForRole(role: StaffRole): StaffRoute | null {
  return ROLE_ROUTES[role][0] ?? null;
}

/* -------------------------------------------------------------------------- */
/* Kitchen board                                                              */
/* -------------------------------------------------------------------------- */

/** Orders the kitchen should see, grouped by column. */
export const KITCHEN_QUEUE_ESTADOS: readonly PedidoEstado[] = ["pagado", "disponible"];
export const KITCHEN_ACTIVE_ESTADOS: readonly PedidoEstado[] = ["en_preparacion"];
export const KITCHEN_DONE_ESTADOS: readonly PedidoEstado[] = ["listo"];

export const KITCHEN_ESTADOS: readonly PedidoEstado[] = [
  ...KITCHEN_QUEUE_ESTADOS,
  ...KITCHEN_ACTIVE_ESTADOS,
  ...KITCHEN_DONE_ESTADOS,
];

const ALL_ESTADOS: readonly PedidoEstado[] = [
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
];

/** Estados the courier can move a delivery through: listo -> en_camino -> entregado. */
const REPARTIDOR_TRANSITIONS: Partial<Record<PedidoEstado, PedidoEstado[]>> = {
  listo: ["en_camino"],
  en_camino: ["entregado"],
};

/**
 * Estados a role may move an order to. The kitchen pushes the cooking line forward
 * and may recall a fresh `listo` back to `en_preparacion`. It can never cancel,
 * price or mark anything as paid. The recall window and courier lock live in the trigger.
 */
export function allowedEstadoTransitions(role: StaffRole, from: PedidoEstado): PedidoEstado[] {
  if (role === "gm" || role === "recepcion") {
    return ALL_ESTADOS.filter((e) => e !== from);
  }
  if (role === "cocina") {
    if (KITCHEN_QUEUE_ESTADOS.includes(from)) return ["en_preparacion"];
    if (from === "en_preparacion") return ["listo"];
    if (from === "listo") return ["en_preparacion"];
    return [];
  }
  if (role === "mesero") {
    if (from === "listo") return ["entregado"];
    return [];
  }
  if (role === "repartidor") {
    return REPARTIDOR_TRANSITIONS[from] ?? [];
  }
  return [];
}

/** Only admin and caja assign a courier to an order (mirrors the guard trigger). */
export function canAssignRepartidor(role: StaffRole): boolean {
  return role === "gm" || role === "recepcion";
}

export function canSetEstado(role: StaffRole, from: PedidoEstado, to: PedidoEstado): boolean {
  return allowedEstadoTransitions(role, from).includes(to);
}

/** Whether a role can create an order through `/api/pos/pedidos`. */
export function canCreatePosPedido(role: StaffRole, tipo: PosTipo, cobrado: boolean): boolean {
  if (role === "gm" || role === "recepcion") return true;
  if (role === "mesero") return tipo === "local" && !cobrado;
  return false;
}

/** Caja and GM can wipe a mistaken/duplicate order. Kitchen and mesero never can. */
export function canDeletePedido(role: StaffRole): boolean {
  return role === "gm" || role === "recepcion";
}
