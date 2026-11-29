import { describe, expect, it } from "vitest";
import {
  abrirCajaSchema,
  computeArqueoEsperado,
  normalizeCajaMetodo,
  totalContadoUsd,
} from "./caja";

describe("caja arqueo calculations", () => {
  it("normalizes legacy efectivo into efectivo_usd", () => {
    expect(normalizeCajaMetodo("efectivo")).toBe("efectivo_usd");
    expect(normalizeCajaMetodo("binance")).toBe("binance");
    expect(normalizeCajaMetodo("desconocido")).toBe("otro");
  });

  it("includes opening funds and separates efectivo_ves in Bs", () => {
    const res = computeArqueoEsperado({
      fondoUsd: 20,
      fondoVes: 1000,
      tasaBcv: 500,
      pedidos: [
        { total_estimado: 15, total_bs: 7500, metodo_pago: "efectivo_usd", estado: "entregado" },
        { total_estimado: 10, total_bs: 5000, metodo_pago: "efectivo_ves", estado: "entregado" },
        { total_estimado: 12.5, total_bs: 6250, metodo_pago: "pago_movil", estado: "pagado" },
        { total_estimado: 8, total_bs: 4000, metodo_pago: "binance", estado: "pagado" },
        { total_estimado: 99, total_bs: 49500, metodo_pago: "zelle", estado: "cancelado" },
      ],
    });

    expect(res.total_pedidos).toBe(4);
    expect(res.ventas_usd).toBe(45.5);
    expect(res.esperado_map.efectivo_usd).toBe(35); // 20 fondo + 15 venta
    expect(res.esperado_map.efectivo_ves).toBe(6000); // 1000 fondo + 5000 venta
    expect(res.esperado_map.pago_movil).toBe(12.5);
    expect(res.esperado_map.binance).toBe(8);
    expect(res.esperado_map.zelle).toBe(0); // cancelled excluded
    // Total expected USD: 35 + (6000/500 = 12) + 12.5 + 8 = 67.5
    expect(res.total_esperado_usd).toBe(67.5);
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
