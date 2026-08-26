import type { PedidoEstado } from "./orders";

/**
 * Staff roles. `gm` is the admin superuser (matches `is_gm()` in Postgres);
 * `recepcion` and `cocina` only ever reach `pedidos`. Keep in sync with the
 * `profiles_role_check` constraint.
 */
export const STAFF_ROLES = ["gm", "recepcion", "cocina", "viewer"] as const;

export type StaffRole = (typeof STAFF_ROLES)[number];

export const ROLE_LABELS: Record<StaffRole, string> = {
  gm: "Administrador",
  recepcion: "Recepción",
  cocina: "Cocina",
  viewer: "Sin acceso",
};

export type StaffRoute = "/gm" | "/pos" | "/cocina";

export const ROUTE_LABELS: Record<StaffRoute, string> = {
  "/gm": "Panel de administración",
  "/pos": "Caja / Recepción",
  "/cocina": "Pantalla de cocina",
};

/** Routes each role may open, in the order they should be offered. */
const ROLE_ROUTES: Record<StaffRole, readonly StaffRoute[]> = {
  gm: ["/gm", "/pos", "/cocina"],
  recepcion: ["/pos", "/cocina"],
  cocina: ["/cocina"],
  viewer: [],
};

export function isStaffRole(value: unknown): value is StaffRole {
  return typeof value === "string" && (STAFF_ROLES as readonly string[]).includes(value);
}

export function parseStaffRole(value: unknown): StaffRole {
  return isStaffRole(value) ? value : "viewer";
}

export function routesForRole(role: StaffRole): readonly StaffRoute[] {
  return ROLE_ROUTES[role];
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
  "esperando_pago",
  "pago_en_revision",
  "pagado",
  "en_preparacion",
  "listo",
  "entregado",
  "cancelado",
];

/**
 * Estados a role may move an order to. The kitchen can only push an order forward
 * along the cooking line — it can never cancel, price or mark anything as paid.
 */
export function allowedEstadoTransitions(role: StaffRole, from: PedidoEstado): PedidoEstado[] {
  if (role === "gm" || role === "recepcion") {
    return ALL_ESTADOS.filter((e) => e !== from);
  }
  if (role === "cocina") {
    if (KITCHEN_QUEUE_ESTADOS.includes(from)) return ["en_preparacion"];
    if (from === "en_preparacion") return ["listo"];
    return [];
  }
  return [];
}

export function canSetEstado(role: StaffRole, from: PedidoEstado, to: PedidoEstado): boolean {
  return allowedEstadoTransitions(role, from).includes(to);
}

/** Caja and GM can wipe a mistaken/duplicate order. Kitchen never can. */
export function canDeletePedido(role: StaffRole): boolean {
  return role === "gm" || role === "recepcion";
}
