import { describe, expect, it } from "vitest";
import {
  abrirCajaSchema,
  normalizeCajaMetodo,
  totalContadoUsd,
} from "./caja";

describe("caja arqueo calculations", () => {
  it("normalizes legacy efectivo into efectivo_usd", () => {
    expect(normalizeCajaMetodo("efectivo")).toBe("efectivo_usd");
    expect(normalizeCajaMetodo("binance")).toBe("binance");
    expect(normalizeCajaMetodo("desconocido")).toBe("otro");
  });

  it("computes totalContadoUsd converting efectivo_ves using BCV rate", () => {
    const total = totalContadoUsd(
      {
        efectivo_usd: 35,
        efectivo_ves: 6000,
        pago_movil: 12.5,
        transferencia: 0,
        tarjeta: 0,
        binance: 8,
        zelle: 0,
        otro: 0,
      },
      500,
    );
    expect(total).toBe(67.5);
  });

  it("rejects negative opening funds", () => {
    expect(abrirCajaSchema.safeParse({ fondo_usd: -5, fondo_ves: 0 }).success).toBe(false);
    expect(abrirCajaSchema.safeParse({ fondo_usd: 20, fondo_ves: 500 }).success).toBe(true);
  });
});
