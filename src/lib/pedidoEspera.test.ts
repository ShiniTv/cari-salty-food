import { describe, expect, it } from "vitest";
import { estimatePedidoEspera, nextStepCopy, shouldShowPedidoEspera } from "./pedidoEspera";

describe("pedidoEspera", () => {
  it("gives a shorter orientative window for pickup than for far delivery", () => {
    expect(estimatePedidoEspera("pickup", null).texto).toBe("20–30 min");
    expect(estimatePedidoEspera("delivery", "centro").texto).toBe("30–40 min");
    expect(estimatePedidoEspera("delivery", "afuera").max).toBeGreaterThan(
      estimatePedidoEspera("delivery", "centro").max,
    );
  });

  it("shows the wait only while the order is still being prepared", () => {
    expect(shouldShowPedidoEspera("nuevo")).toBe(true);
    expect(shouldShowPedidoEspera("en_preparacion")).toBe(true);
    expect(shouldShowPedidoEspera("listo")).toBe(false);
    expect(shouldShowPedidoEspera("entregado")).toBe(false);
  });

  it("tells the customer to keep the link instead of promising a push notice", () => {
    expect(nextStepCopy("nuevo")).toMatch(/Guardá este enlace/);
    expect(nextStepCopy("nuevo")).not.toMatch(/Te avisamos/);
  });
});
