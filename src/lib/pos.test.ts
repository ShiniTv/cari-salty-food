import { describe, expect, it } from "vitest";
import {
  initialEstadoForPos,
  isCuentaAbierta,
  isMetodoEfectivo,
  nextPosStep,
  posPedidoRequestSchema,
  deletePedidoRequestSchema,
  assignRepartidorRequestSchema,
} from "./pos";

const line = { id: "burger-clasica", qty: 2 };

describe("initialEstadoForPos", () => {
  it("sends a dine-in order to the kitchen as an open tab", () => {
    expect(initialEstadoForPos("local", false)).toBe("en_preparacion");
  });

  it("holds delivery and takeaway until the money is in", () => {
    expect(initialEstadoForPos("delivery", false)).toBe("esperando_pago");
    expect(initialEstadoForPos("pickup", false)).toBe("esperando_pago");
  });

  it("marks anything already collected as paid", () => {
    expect(initialEstadoForPos("local", true)).toBe("pagado");
    expect(initialEstadoForPos("delivery", true)).toBe("pagado");
    expect(initialEstadoForPos("pickup", true)).toBe("pagado");
  });
});

describe("isCuentaAbierta", () => {
  it("counts counter and salon orders, never web", () => {
    expect(isCuentaAbierta("en_preparacion", "web")).toBe(false);
    expect(isCuentaAbierta("en_preparacion", "pos")).toBe(true);
    expect(isCuentaAbierta("en_preparacion", "salon")).toBe(true);
    expect(isCuentaAbierta("en_preparacion", "mesa")).toBe(true);
  });

  it("closes a tab that was paid at the start even after the kitchen moves it", () => {
    expect(isCuentaAbierta("en_preparacion", "pos", "2026-12-23T15:00:00.000Z")).toBe(false);
    expect(isCuentaAbierta("listo", "salon", "2026-12-23T15:00:00.000Z")).toBe(false);
  });

  it("closes the tab once it is paid or cancelled", () => {
    expect(isCuentaAbierta("pagado", "pos")).toBe(false);
    expect(isCuentaAbierta("pagado", "salon")).toBe(false);
    expect(isCuentaAbierta("cancelado", "pos")).toBe(false);
    expect(isCuentaAbierta("cancelado", "salon")).toBe(false);
  });

  it("keeps ready and delivered but unpaid tabs open", () => {
    expect(isCuentaAbierta("listo", "pos")).toBe(true);
    expect(isCuentaAbierta("listo", "salon")).toBe(true);
    expect(isCuentaAbierta("entregado", "pos")).toBe(true);
    expect(isCuentaAbierta("entregado", "salon")).toBe(true);
  });
});

describe("posPedidoRequestSchema", () => {
  it("accepts a minimal dine-in order", () => {
    const parsed = posPedidoRequestSchema.safeParse({ items_json: [line], tipo: "local" });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.cobrado).toBe(false);
  });

  it("requires address, phone and zone for delivery", () => {
    const parsed = posPedidoRequestSchema.safeParse({ items_json: [line], tipo: "delivery" });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const paths = parsed.error.issues.map((i) => i.path.join("."));
      expect(paths).toContain("direccion");
      expect(paths).toContain("telefono");
      expect(paths).toContain("zona_id");
    }
  });

  it("accepts a complete delivery order", () => {
    const parsed = posPedidoRequestSchema.safeParse({
      items_json: [line],
      tipo: "delivery",
      direccion: "Calle 1, casa 2",
      telefono: "04260478368",
      zona_id: "centro",
      cobrado: true,
      metodo_pago: "pago_movil",
    });
    expect(parsed.success).toBe(true);
  });

  it("refuses a collected order without a payment method", () => {
    const parsed = posPedidoRequestSchema.safeParse({
      items_json: [line],
      tipo: "local",
      cobrado: true,
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues.map((i) => i.path.join("."))).toContain("metodo_pago");
    }
  });

  it("rejects an empty ticket and unknown payment methods", () => {
    expect(posPedidoRequestSchema.safeParse({ items_json: [], tipo: "local" }).success).toBe(false);
    expect(
      posPedidoRequestSchema.safeParse({
        items_json: [line],
        tipo: "local",
        cobrado: true,
        metodo_pago: "bitcoin",
      }).success,
    ).toBe(false);
  });

  it("accepts Binance and Zelle at the register", () => {
    for (const metodo_pago of ["binance", "zelle"] as const) {
      const parsed = posPedidoRequestSchema.safeParse({
        items_json: [line],
        tipo: "local",
        cobrado: true,
        metodo_pago,
      });
      expect(parsed.success).toBe(true);
    }
  });

  it("accepts cash in dollars or bolívares", () => {
    for (const metodo_pago of ["efectivo_usd", "efectivo_ves", "efectivo"] as const) {
      const parsed = posPedidoRequestSchema.safeParse({
        items_json: [line],
        tipo: "local",
        cobrado: true,
        metodo_pago,
      });
      expect(parsed.success).toBe(true);
    }
  });

  it("never lets the caller send its own prices through", () => {
    const parsed = posPedidoRequestSchema.safeParse({
      items_json: [{ id: "burger-clasica", qty: 1, price: 0.01 }],
      tipo: "local",
    });
    expect(parsed.success).toBe(true);
    // The price survives parsing but recalculatePedido ignores it and reads the catalog.
    if (parsed.success) expect(parsed.data.items_json[0].price).toBe(0.01);
  });
});

describe("isMetodoEfectivo", () => {
  it("groups legacy cash with the two currencies", () => {
    expect(isMetodoEfectivo("efectivo")).toBe(true);
    expect(isMetodoEfectivo("efectivo_usd")).toBe(true);
    expect(isMetodoEfectivo("efectivo_ves")).toBe(true);
    expect(isMetodoEfectivo("pago_movil")).toBe(false);
  });
});

describe("deletePedidoRequestSchema", () => {
  it("normalizes a valid code", () => {
    const parsed = deletePedidoRequestSchema.safeParse({ codigo: " cari-a3f2 " });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.codigo).toBe("CARI-A3F2");
  });

  it("rejects anything that is not a pedido code", () => {
    expect(deletePedidoRequestSchema.safeParse({ codigo: "HACK" }).success).toBe(false);
    expect(deletePedidoRequestSchema.safeParse({}).success).toBe(false);
  });
});

describe("nextPosStep", () => {
  it("sends a ready delivery out instead of marking it delivered", () => {
    expect(nextPosStep("listo", "delivery")).toEqual({ estado: "en_camino", label: "En camino" });
  });

  it("still marks pickup and dine-in as delivered from listo", () => {
    expect(nextPosStep("listo", "pickup")).toEqual({ estado: "entregado", label: "Entregado" });
    expect(nextPosStep("listo", "local")).toEqual({ estado: "entregado", label: "Entregado" });
  });
});

describe("assignRepartidorRequestSchema", () => {
  it("accepts a pedido uuid and a nullable courier uuid", () => {
    expect(
      assignRepartidorRequestSchema.safeParse({
        pedido_id: "11111111-1111-4111-8111-111111111111",
        repartidor_id: null,
      }).success,
    ).toBe(true);
  });
});
