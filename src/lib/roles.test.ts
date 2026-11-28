import { describe, expect, it } from "vitest";
import {
  allowedEstadoTransitions,
  canAccessRoute,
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

  it("keeps mesero locked to /salon and opens /salon to gm and recepcion", () => {
    expect(canAccessRoute("mesero", "/salon")).toBe(true);
    expect(canAccessRoute("mesero", "/pos")).toBe(false);
    expect(canAccessRoute("mesero", "/cocina")).toBe(false);
    expect(canAccessRoute("gm", "/salon")).toBe(true);
    expect(canAccessRoute("recepcion", "/salon")).toBe(true);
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
    expect(allowedEstadoTransitions("cocina", "listo")).toEqual([]);
  });

  it("never lets the kitchen cancel or take payment", () => {
    expect(canSetEstado("cocina", "en_preparacion", "cancelado")).toBe(false);
    expect(canSetEstado("cocina", "esperando_pago", "pagado")).toBe(false);
    expect(canSetEstado("cocina", "listo", "entregado")).toBe(false);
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
