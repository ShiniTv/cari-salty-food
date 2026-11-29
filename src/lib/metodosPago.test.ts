import { describe, expect, it } from "vitest";
import {
  computePaymentAmount,
  defaultMonedaForTipo,
  digitsOnly,
  extractCopyFields,
  formatCopyAll,
  metodoPagoCreateSchema,
} from "./metodosPago";

describe("metodosPago validation", () => {
  it("requires banco, cedula and telefono for pago_movil", () => {
    const bad = metodoPagoCreateSchema.safeParse({
      tipo: "pago_movil",
      nombre: "Banesco",
      moneda: "VES",
      datos_json: { banco: "Banesco" },
    });
    expect(bad.success).toBe(false);

    const good = metodoPagoCreateSchema.safeParse({
      tipo: "pago_movil",
      nombre: "Banesco Pago Móvil",
      moneda: "VES",
      datos_json: { codigo_banco: "0134", banco: "Banesco", cedula: "V-12.345.678", telefono: "0414-1234567" },
    });
    expect(good.success).toBe(true);
  });

  it("requires binance_id or correo for binance", () => {
    expect(
      metodoPagoCreateSchema.safeParse({
        tipo: "binance",
        nombre: "Binance Pay",
        moneda: "USDT",
        datos_json: {},
      }).success,
    ).toBe(false);

    expect(
      metodoPagoCreateSchema.safeParse({
        tipo: "binance",
        nombre: "Binance Pay",
        moneda: "USDT",
        datos_json: { binance_id: "123456789" },
      }).success,
    ).toBe(true);
  });

  it("requires correo or telefono for zelle", () => {
    expect(
      metodoPagoCreateSchema.safeParse({
        tipo: "zelle",
        nombre: "Zelle",
        moneda: "USD",
        datos_json: { correo: "pagos@cari.com", titular: "Cari LLC" },
      }).success,
    ).toBe(true);
  });

  it("picks sensible default currencies by type", () => {
    expect(defaultMonedaForTipo("pago_movil")).toBe("VES");
    expect(defaultMonedaForTipo("binance")).toBe("USDT");
    expect(defaultMonedaForTipo("zelle")).toBe("USD");
  });
});

describe("computePaymentAmount (BCV vs USDT)", () => {
  it("converts BCV Bs into USDT using the USDT/VES rate and reports savings", () => {
    const res = computePaymentAmount({
      moneda: "USDT",
      totalUsd: 10,
      totalBs: 7500,
      tasaBcv: 750,
      tasaUsdt: 950,
    });
    expect(res.currency).toBe("USDT");
    expect(res.amount).toBe(7.89);
    expect(res.display).toBe("7.89 USDT");
    expect(res.copyValue).toBe("7.89");
    expect(res.savingsUsd).toBe(2.11);
    expect(res.fallback).toBeUndefined();
  });

  it("falls back safely when USDT rate is missing", () => {
    const res = computePaymentAmount({
      moneda: "USDT",
      totalUsd: 10,
      totalBs: 7500,
      tasaBcv: 750,
      tasaUsdt: null,
    });
    expect(res.amount).toBe(10);
    expect(res.fallback).toBe(true);
  });

  it("formats VES amounts cleanly for banking copy", () => {
    const res = computePaymentAmount({
      moneda: "VES",
      totalUsd: 10,
      totalBs: 7540.2,
      tasaBcv: 754.02,
      tasaUsdt: 950,
    });
    expect(res.currency).toBe("VES");
    expect(res.copyValue).toBe("7540.20");
    expect(res.display).toContain("Bs ");
  });

  it("returns USD directly for Zelle / USD", () => {
    const res = computePaymentAmount({
      moneda: "USD",
      totalUsd: 12.5,
      totalBs: 9375,
      tasaBcv: 750,
      tasaUsdt: 950,
    });
    expect(res.currency).toBe("USD");
    expect(res.amount).toBe(12.5);
    expect(res.copyValue).toBe("12.50");
  });
});

describe("extractCopyFields & sanitization", () => {
  it("strips dashes, dots and prefixes from cedula and telefono for bank apps", () => {
    expect(digitsOnly("V-12.345.678")).toBe("12345678");
    const fields = extractCopyFields({
      tipo: "pago_movil",
      datos_json: {
        codigo_banco: "0134",
        banco: "Banesco",
        cedula: "V-12.345.678",
        telefono: "0414-123-4567",
        titular: "Cari Salty Food",
      },
    });
    const byKey = Object.fromEntries(fields.map((f) => [f.key, f]));
    expect(byKey.banco.copyValue).toBe("0134");
    expect(byKey.cedula.copyValue).toBe("12345678");
    expect(byKey.telefono.copyValue).toBe("04141234567");
    expect(byKey.titular.copyValue).toBe("Cari Salty Food");
  });

  it("formats a clean summary for Copy All", () => {
    const text = formatCopyAll(
      {
        nombre: "Binance Pay",
        tipo: "binance",
        datos_json: { binance_id: "987654321", titular: "Cari" },
      },
      "7.89 USDT",
    );
    expect(text).toContain("Binance Pay");
    expect(text).toContain("Monto: 7.89 USDT");
    expect(text).toContain("Binance Pay ID: 987654321");
  });
});
