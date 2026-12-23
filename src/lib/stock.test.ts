import { describe, expect, it } from "vitest";
import { disponibleFromStock, stockAllows, stockDemand } from "./stock";

describe("inventario por ítem", () => {
  it("null significa sin control y un número corta la venta", () => {
    expect(stockAllows(null, 3)).toBe(true);
    expect(stockAllows(2, 2)).toBe(true);
    expect(stockAllows(1, 2)).toBe(false);
  });

  it("un apagado manual no se reactiva solo porque haya stock", () => {
    expect(disponibleFromStock(4, false)).toBe(false);
    expect(disponibleFromStock(0, true)).toBe(false);
    expect(disponibleFromStock(2, true)).toBe(true);
    expect(disponibleFromStock(null, true)).toBe(true);
  });

  it("un combo pide cada componente por la cantidad de la línea", () => {
    const demand = stockDemand([
      { id: "combo-1", qty: 2, kind: "combo", componentes: [{ id: "cari", qty: 1 }, { id: "malta", qty: 2 }] },
      { id: "cari", qty: 1 },
    ]);
    expect(demand.get("cari")).toBe(3);
    expect(demand.get("malta")).toBe(4);
  });
});
