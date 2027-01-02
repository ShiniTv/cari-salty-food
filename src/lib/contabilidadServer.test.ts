import { describe, expect, it } from "vitest";
import { periodoKeyFromDate } from "./contabilidadServer";

describe("contabilidadServer", () => {
  it("extrae la clave YYYY-MM de una fecha válida", () => {
    expect(periodoKeyFromDate("2027-01-15")).toBe("2027-01");
    expect(periodoKeyFromDate("2026-12-31")).toBe("2026-12");
  });

  it("retorna null para fechas inválidas", () => {
    expect(periodoKeyFromDate("2027-13-01")).toBeNull();
    expect(periodoKeyFromDate("")).toBeNull();
    expect(periodoKeyFromDate("01/01/2027")).toBeNull();
  });
});
