import { describe, expect, it } from "vitest";
import { cuponCreateSchema, evaluateCupon, normalizeCuponCodigo, type CuponRow } from "./cupones";

const BASE: CuponRow = {
  id: "11111111-1111-1111-1111-111111111111",
  codigo: "BIENVENIDO10",
  descripcion: "10% en tu primer pedido",
  tipo: "pct",
  valor: 10,
  minimo_usd: 10,
  max_usos: 50,
  usos_actuales: 3,
  activo: true,
  starts_at: null,
  ends_at: null,
};

describe("cupones", () => {
  it("normalizes coupon codes to uppercase without whitespace", () => {
    expect(normalizeCuponCodigo("  cari 10 ")).toBe("CARI10");
  });

  it("evaluates percentage and fixed coupons accurately", () => {
    const pct = evaluateCupon(BASE, 25);
    expect(pct).toEqual({ valid: true, descuento_usd: 2.5, label: "10% OFF" });

    const fixed = evaluateCupon({ ...BASE, tipo: "fijo", valor: 5, minimo_usd: 0 }, 12);
    expect(fixed).toEqual({ valid: true, descuento_usd: 5, label: "-$5.00" });

    // Caps fixed discount at subtotal
    const capped = evaluateCupon({ ...BASE, tipo: "fijo", valor: 20, minimo_usd: 0 }, 8);
    expect(capped).toEqual({ valid: true, descuento_usd: 8, label: "-$20.00" });
  });

  it("rejects inactive, expired, maxed-out, or below-minimum coupons", () => {
    expect(evaluateCupon({ ...BASE, activo: false }, 20).valid).toBe(false);
    expect(evaluateCupon({ ...BASE, usos_actuales: 50 }, 20).valid).toBe(false);
    expect(evaluateCupon(BASE, 8).valid).toBe(false);
    expect(
      evaluateCupon({ ...BASE, ends_at: "2020-01-01T00:00:00.000Z" }, 20, new Date("2026-11-29")).valid,
    ).toBe(false);
  });

  it("rejects percentage coupons above 100%", () => {
    expect(
      cuponCreateSchema.safeParse({ codigo: "BAD150", tipo: "pct", valor: 150 }).success,
    ).toBe(false);
    expect(
      cuponCreateSchema.safeParse({ codigo: "GOOD20", tipo: "pct", valor: 20 }).success,
    ).toBe(true);
  });
});
