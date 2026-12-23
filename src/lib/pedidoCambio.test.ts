import { describe, expect, it } from "vitest";
import {
  appendClienteCambio,
  canClientePedirCambio,
  clienteCambioRequestSchema,
} from "./pedidoCambio";

describe("pedidoCambio", () => {
  it("allows a change request before the kitchen starts", () => {
    expect(canClientePedirCambio("nuevo")).toBe(true);
    expect(canClientePedirCambio("pagado")).toBe(true);
    expect(canClientePedirCambio("en_preparacion")).toBe(false);
    expect(canClientePedirCambio("en_camino")).toBe(false);
  });

  it("rejects empty or oversized messages", () => {
    expect(clienteCambioRequestSchema.safeParse({ mensaje: "ok" }).success).toBe(false);
    expect(clienteCambioRequestSchema.safeParse({ mensaje: "Sin cebolla" }).success).toBe(true);
  });

  it("appends the request to existing notes", () => {
    expect(appendClienteCambio(null, "Sin cebolla")).toBe("Cambio pedido: Sin cebolla");
    expect(appendClienteCambio("Tocar timbre", "Sin cebolla")).toBe(
      "Tocar timbre\nCambio pedido: Sin cebolla",
    );
    expect(appendClienteCambio("Tocar timbre\nCambio pedido: Sin tomate", "Sin cebolla")).toBe(
      "Tocar timbre\nCambio pedido: Sin cebolla",
    );
  });

  it("refuses notes that would exceed the column limit", () => {
    expect(appendClienteCambio("x".repeat(490), "Sin cebolla")).toBeNull();
  });
});
