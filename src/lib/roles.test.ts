import { describe, expect, it } from "vitest";
import {
  allowedEstadoTransitions,
  canAccessRoute,
  canAssignRepartidor,
  canCreatePosPedido,
  canDeletePedido,
  canSetEstado,
  homeRouteForRole,
  parseStaffRole,
} from "./roles";

describe("parseStaffRole", () => {
  it("accepts known roles and falls back to viewer", () => {
    expect(parseStaffRole("gm")).toBe("gm");
    expect(parseStaffRole("recepcion")).toBe("recepcion");
    expect(parseStaffRole("cocina")).toBe("cocina");
    expect(parseStaffRole("mesero")).toBe("mesero");
    expect(parseStaffRole("admin")).toBe("viewer");
    expect(parseStaffRole(null)).toBe("viewer");
    expect(parseStaffRole(undefined)).toBe("viewer");
  });
});

describe("route access", () => {
  it("only lets gm into the admin panel", () => {
    expect(canAccessRoute("gm", "/gm")).toBe(true);
    expect(canAccessRoute("recepcion", "/gm")).toBe(false);
    expect(canAccessRoute("cocina", "/gm")).toBe(false);
    expect(canAccessRoute("mesero", "/gm")).toBe(false);
    expect(canAccessRoute("viewer", "/gm")).toBe(false);
  });

  it("keeps cocina locked to the kitchen board", () => {
    expect(canAccessRoute("cocina", "/cocina")).toBe(true);
    expect(canAccessRoute("cocina", "/pos")).toBe(false);
    expect(canAccessRoute("cocina", "/salon")).toBe(false);
  });

  it("keeps mesero locked to /salon, recepcion locked to /pos, and opens operational screens to gm", () => {
    expect(canAccessRoute("mesero", "/salon")).toBe(true);
    expect(canAccessRoute("mesero", "/pos")).toBe(false);
    expect(canAccessRoute("mesero", "/cocina")).toBe(false);
    expect(canAccessRoute("gm", "/salon")).toBe(true);
    expect(canAccessRoute("recepcion", "/pos")).toBe(true);
    expect(canAccessRoute("recepcion", "/salon")).toBe(false);
    expect(canAccessRoute("recepcion", "/cocina")).toBe(false);
  });

  it("lands each role on its own screen", () => {
    expect(homeRouteForRole("gm")).toBe("/gm");
    expect(homeRouteForRole("recepcion")).toBe("/pos");
    expect(homeRouteForRole("cocina")).toBe("/cocina");
    expect(homeRouteForRole("mesero")).toBe("/salon");
    expect(homeRouteForRole("viewer")).toBeNull();
  });
});

describe("allowedEstadoTransitions", () => {
  it("moves kitchen orders forward only", () => {
    expect(allowedEstadoTransitions("cocina", "pagado")).toEqual(["en_preparacion"]);
    expect(allowedEstadoTransitions("cocina", "disponible")).toEqual(["en_preparacion"]);
    expect(allowedEstadoTransitions("cocina", "en_preparacion")).toEqual(["listo"]);
    expect(allowedEstadoTransitions("cocina", "listo")).toEqual(["en_preparacion"]);
  });

  it("never lets the kitchen cancel or take payment", () => {
    expect(canSetEstado("cocina", "en_preparacion", "cancelado")).toBe(false);
    expect(canSetEstado("cocina", "esperando_pago", "pagado")).toBe(false);
    expect(canSetEstado("cocina", "listo", "entregado")).toBe(false);
    expect(canSetEstado("cocina", "listo", "en_preparacion")).toBe(true);
    expect(canSetEstado("mesero", "listo", "en_preparacion")).toBe(false);
  });

  it("gives gm and recepcion the full board", () => {
    expect(canSetEstado("gm", "nuevo", "cancelado")).toBe(true);
    expect(canSetEstado("recepcion", "esperando_pago", "pagado")).toBe(true);
    expect(canSetEstado("recepcion", "listo", "entregado")).toBe(true);
  });

  it("never offers the estado the order is already in", () => {
    expect(allowedEstadoTransitions("gm", "pagado")).not.toContain("pagado");
  });

  it("only lets mesero mark a ready order as delivered", () => {
    expect(allowedEstadoTransitions("mesero", "listo")).toEqual(["entregado"]);
    expect(allowedEstadoTransitions("mesero", "en_preparacion")).toEqual([]);
    expect(allowedEstadoTransitions("mesero", "pagado")).toEqual([]);
    expect(canSetEstado("mesero", "listo", "entregado")).toBe(true);
    expect(canSetEstado("mesero", "listo", "pagado")).toBe(false);
    expect(canSetEstado("mesero", "en_preparacion", "listo")).toBe(false);
    expect(canSetEstado("mesero", "en_preparacion", "cancelado")).toBe(false);
  });

  it("gives viewer nothing", () => {
    expect(allowedEstadoTransitions("viewer", "nuevo")).toEqual([]);
  });

  it("lets the courier take a ready order out and mark it delivered, and nothing else", () => {
    expect(allowedEstadoTransitions("repartidor", "listo")).toEqual(["en_camino"]);
    expect(allowedEstadoTransitions("repartidor", "en_camino")).toEqual(["entregado"]);
    expect(canSetEstado("repartidor", "listo", "entregado")).toBe(false);
    expect(canSetEstado("repartidor", "pagado", "en_camino")).toBe(false);
    expect(canSetEstado("repartidor", "en_camino", "cancelado")).toBe(false);
  });

  it("includes en_camino in the full board for gm and recepcion", () => {
    expect(canSetEstado("gm", "listo", "en_camino")).toBe(true);
    expect(canSetEstado("recepcion", "en_camino", "listo")).toBe(true);
  });

  it("keeps kitchen and mesero out of the delivery line", () => {
    expect(canSetEstado("cocina", "listo", "en_camino")).toBe(false);
    expect(canSetEstado("mesero", "listo", "en_camino")).toBe(false);
  });
});

describe("delivery assignment and cash at the door", () => {
  it("lets only admin and caja assign a courier", () => {
    expect(canAssignRepartidor("gm")).toBe(true);
    expect(canAssignRepartidor("recepcion")).toBe(true);
    expect(canAssignRepartidor("repartidor")).toBe(false);
    expect(canAssignRepartidor("cocina")).toBe(false);
    expect(canAssignRepartidor("mesero")).toBe(false);
  });

  it("opens the courier home on /reparto only (GM monitors deliveries from /gm)", () => {
    expect(homeRouteForRole("repartidor")).toBe("/reparto");
    expect(canAccessRoute("repartidor", "/gm")).toBe(false);
    expect(canAccessRoute("repartidor", "/pos")).toBe(false);
    expect(canAccessRoute("gm", "/reparto")).toBe(false);
    expect(canAccessRoute("recepcion", "/reparto")).toBe(false);
  });
});

describe("canCreatePosPedido", () => {
  it("restricts mesero to unpaid dine-in orders", () => {
    expect(canCreatePosPedido("mesero", "local", false)).toBe(true);
    expect(canCreatePosPedido("mesero", "local", true)).toBe(false);
    expect(canCreatePosPedido("mesero", "pickup", false)).toBe(false);
    expect(canCreatePosPedido("mesero", "delivery", false)).toBe(false);
  });

  it("lets gm and recepcion create any order type", () => {
    expect(canCreatePosPedido("gm", "delivery", true)).toBe(true);
    expect(canCreatePosPedido("recepcion", "pickup", false)).toBe(true);
    expect(canCreatePosPedido("cocina", "local", false)).toBe(false);
    expect(canCreatePosPedido("viewer", "local", false)).toBe(false);
  });
});

describe("canDeletePedido", () => {
  it("lets the counter and GM wipe a mistaken order", () => {
    expect(canDeletePedido("gm")).toBe(true);
    expect(canDeletePedido("recepcion")).toBe(true);
  });

  it("never lets cocina, mesero or viewer delete", () => {
    expect(canDeletePedido("cocina")).toBe(false);
    expect(canDeletePedido("mesero")).toBe(false);
    expect(canDeletePedido("viewer")).toBe(false);
  });
});
