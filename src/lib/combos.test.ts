import { describe, expect, it } from "vitest";
import { comboCatalogId, comboDisponible, comboStock, comboUuid } from "./combos";

describe("combos", () => {
  it("usa un id de catálogo que no choca con un ítem", () => {
    expect(comboCatalogId("abc")).toBe("combo:abc");
    expect(comboUuid("combo:abc")).toBe("abc");
    expect(comboUuid("cari")).toBeNull();
  });

  it("apaga el combo si falta un componente", () => {
    expect(
      comboDisponible(true, [
        { disponible: true, stock: 2, cantidad: 1 },
        { disponible: false, stock: 4, cantidad: 1 },
      ]),
    ).toBe(false);
    expect(comboDisponible(true, [{ disponible: true, stock: 1, cantidad: 2 }])).toBe(false);
    expect(comboDisponible(true, [{ disponible: true, stock: null, cantidad: 2 }])).toBe(true);
  });

  it("limita el combo al componente más escaso", () => {
    expect(comboStock([{ stock: 5, cantidad: 2 }, { stock: null, cantidad: 1 }])).toBe(2);
    expect(comboStock([{ stock: null, cantidad: 1 }])).toBeNull();
  });
});
