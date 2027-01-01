import { describe, expect, it } from "vitest";
import { computeMargenBruto, computeRecetaCosto, foodCostEstado, insumoSchema } from "./foodCost";

describe("foodCost (recetas y margen bruto)", () => {
  it("calcula el costo total de una receta", () => {
    const costo = computeRecetaCosto([
      { cantidad: 1, costo_unitario_usd: 0.45 }, // pan
      { cantidad: 0.15, costo_unitario_usd: 8 }, // carne 150g
      { cantidad: 2, costo_unitario_usd: 0.3 }, // queso
    ]);
    expect(costo).toBe(2.25);
  });

  it("calcula margen bruto, food cost y estado operativo", () => {
    const ok = computeMargenBruto(9, 2.25);
    expect(ok.utilidad_usd).toBe(6.75);
    expect(ok.food_cost_pct).toBe(25);
    expect(ok.margen_pct).toBe(75);
    expect(ok.estado).toBe("saludable");

    expect(foodCostEstado(40)).toBe("atencion");
    expect(foodCostEstado(52)).toBe("critico");
  });

  it("maneja precio 0 sin dividir por cero", () => {
    const zero = computeMargenBruto(0, 1.5);
    expect(zero.margen_pct).toBe(0);
    expect(zero.food_cost_pct).toBe(0);
  });

  it("valida insumos con Zod", () => {
    expect(
      insumoSchema.safeParse({
        nombre: "Carne molida",
        unidad: "kg",
        costo_unitario_usd: 8.5,
      }).success,
    ).toBe(true);
    expect(
      insumoSchema.safeParse({
        nombre: "X",
        unidad: "tonelada",
        costo_unitario_usd: -1,
      }).success,
    ).toBe(false);
  });
});
