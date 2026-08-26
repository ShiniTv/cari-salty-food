import { describe, expect, it } from "vitest";
import {
  allowedEstadoTransitions,
  canAccessRoute,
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
    expect(canAccessRoute("viewer", "/gm")).toBe(false);
  });

  it("keeps cocina locked to the kitchen board", () => {
    expect(canAccessRoute("cocina", "/cocina")).toBe(true);
    expect(canAccessRoute("cocina", "/pos")).toBe(false);
  });

  it("lands each role on its own screen", () => {
    expect(homeRouteForRole("gm")).toBe("/gm");
    expect(homeRouteForRole("recepcion")).toBe("/pos");
    expect(homeRouteForRole("cocina")).toBe("/cocina");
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

  it("gives viewer nothing", () => {
    expect(allowedEstadoTransitions("viewer", "nuevo")).toEqual([]);
  });
});

describe("canDeletePedido", () => {
  it("lets the counter and GM wipe a mistaken order", () => {
    expect(canDeletePedido("gm")).toBe(true);
    expect(canDeletePedido("recepcion")).toBe(true);
  });

  it("never lets the kitchen delete", () => {
    expect(canDeletePedido("cocina")).toBe(false);
    expect(canDeletePedido("viewer")).toBe(false);
  });
});
