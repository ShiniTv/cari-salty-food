import { describe, expect, it } from "vitest";
import { computeFiscalBreakdown, esMetodoDivisa } from "./fiscalVe";

describe("fiscalVe", () => {
  it("detecta métodos de pago en divisa sujetos a IGTF", () => {
    expect(esMetodoDivisa("efectivo_usd")).toBe(true);
    expect(esMetodoDivisa("zelle")).toBe(true);
    expect(esMetodoDivisa("binance")).toBe(true);
    expect(esMetodoDivisa("USDT")).toBe(true);
    expect(esMetodoDivisa("pago_movil")).toBe(false);
    expect(esMetodoDivisa("punto")).toBe(false);
    expect(esMetodoDivisa("efectivo_bs")).toBe(false);
    expect(esMetodoDivisa(null)).toBe(false);
  });

  it("desglosa IVA 16% incluido correctamente", () => {
    const res = computeFiscalBreakdown({ totalUsd: 116, ivaPct: 16, aplicaIgtf: false });
    expect(res.exento_usd).toBe(0);
    expect(res.base_imponible_usd).toBe(100);
    expect(res.iva_usd).toBe(16);
    expect(res.igtf_usd).toBe(0);
    expect(res.total_con_impuestos_usd).toBe(116);
  });

  it("calcula IGTF 3% sobre monto con IVA cuando aplica divisa", () => {
    const res = computeFiscalBreakdown({ totalUsd: 116, ivaPct: 16, igtfPct: 3, aplicaIgtf: true });
    expect(res.base_imponible_usd).toBe(100);
    expect(res.iva_usd).toBe(16);
    expect(res.igtf_pct).toBe(3);
    expect(res.igtf_usd).toBe(3.48);
    expect(res.total_con_impuestos_usd).toBe(119.48);
  });

  it("trata monto completo como exento cuando IVA es 0", () => {
    const res = computeFiscalBreakdown({ totalUsd: 25, ivaPct: 0, igtfPct: 3, aplicaIgtf: true });
    expect(res.exento_usd).toBe(25);
    expect(res.base_imponible_usd).toBe(0);
    expect(res.iva_usd).toBe(0);
    expect(res.igtf_usd).toBe(0.75);
    expect(res.total_con_impuestos_usd).toBe(25.75);
  });

  it("calcula IGTF 3% solo sobre la porción pagada en divisas en pagos mixtos", () => {
    const res = computeFiscalBreakdown({
      totalUsd: 100,
      ivaPct: 16,
      igtfPct: 3,
      aplicaIgtf: true,
      montoDivisaUsd: 20,
    });
    expect(res.igtf_pct).toBe(3);
    expect(res.igtf_usd).toBe(0.6);
    expect(res.total_con_impuestos_usd).toBe(100.6);
  });

  it("acota el monto base de IGTF al total con IVA", () => {
    const res = computeFiscalBreakdown({
      totalUsd: 50,
      ivaPct: 0,
      igtfPct: 3,
      aplicaIgtf: true,
      montoDivisaUsd: 80,
    });
    expect(res.igtf_usd).toBe(1.5);
    expect(res.total_con_impuestos_usd).toBe(51.5);
  });
});
