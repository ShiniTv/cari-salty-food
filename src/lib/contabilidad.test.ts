import { describe, expect, it } from "vitest";
import {
  buildResumen,
  createFacturaSchema,
  createGastoSchema,
  estadoFacturaFromPagos,
  montoUsd,
  periodoRangeCaracas,
} from "./contabilidad";

describe("montoUsd", () => {
  it("returns USD amount rounded to 2 decimals without requiring tasa", () => {
    expect(montoUsd("USD", 25.5)).toBe(25.5);
    expect(montoUsd("USD", 10.126)).toBe(10.13);
  });

  it("converts VES to USD using tasa (Bs per 1 USD)", () => {
    expect(montoUsd("VES", 5000, 50)).toBe(100);
    expect(montoUsd("VES", 1000, 36.5)).toBe(27.4);
  });

  it("throws when VES has no positive tasa", () => {
    expect(() => montoUsd("VES", 1000, null)).toThrow();
    expect(() => montoUsd("VES", 1000, 0)).toThrow();
  });
});

describe("estadoFacturaFromPagos", () => {
  it("computes pendiente, parcial, pagada and anulada", () => {
    expect(estadoFacturaFromPagos(100, 0)).toBe("pendiente");
    expect(estadoFacturaFromPagos(100, 40)).toBe("parcial");
    expect(estadoFacturaFromPagos(100, 100)).toBe("pagada");
    expect(estadoFacturaFromPagos(100, 99.996)).toBe("pagada");
    expect(estadoFacturaFromPagos(100, 0, true)).toBe("anulada");
  });
});

describe("periodoRangeCaracas", () => {
  it("computes day range with Caracas -04:00 offset", () => {
    const r = periodoRangeCaracas("dia", "2026-11-28");
    expect(r.startDate).toBe("2026-11-28");
    expect(r.endDate).toBe("2026-11-28");
    expect(r.startIso).toBe("2026-11-28T00:00:00-04:00");
    expect(r.endIso).toBe("2026-11-29T00:00:00-04:00");
  });

  it("computes month range across December rollover", () => {
    const r = periodoRangeCaracas("mes", "2026-12-15");
    expect(r.startDate).toBe("2026-12-01");
    expect(r.endDate).toBe("2026-12-31");
    expect(r.startIso).toBe("2026-12-01T00:00:00-04:00");
    expect(r.endIso).toBe("2027-01-01T00:00:00-04:00");
  });

  it("computes year range", () => {
    const r = periodoRangeCaracas("ano", "2026-06-10");
    expect(r.startDate).toBe("2026-01-01");
    expect(r.endDate).toBe("2026-12-31");
    expect(r.startIso).toBe("2026-01-01T00:00:00-04:00");
    expect(r.endIso).toBe("2027-01-01T00:00:00-04:00");
  });
});

describe("zod schemas", () => {
  it("rejects VES gasto without tasa", () => {
    const parsed = createGastoSchema.safeParse({
      fecha: "2026-11-28",
      categoria_id: "insumos",
      concepto: "Carne",
      moneda: "VES",
      monto: 1000,
      metodo_pago: "pago_movil",
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects VES factura without tasa", () => {
    const parsed = createFacturaSchema.safeParse({
      proveedor_id: "00000000-0000-4000-8000-000000000001",
      numero: "F-001",
      fecha: "2026-11-28",
      categoria_id: "insumos",
      moneda: "VES",
      monto: 2000,
    });
    expect(parsed.success).toBe(false);
  });
});

describe("buildResumen", () => {
  it("ignores unpaid/canceled pedidos and voided gastos, and calculates balance", () => {
    const periodo = periodoRangeCaracas("dia", "2026-11-28");
    const res = buildResumen({
      periodo,
      pedidos: [
        // Paid on 2026-11-28 Caracas time -> counts
        { total_estimado: 30, estado: "pagado", metodo_pago: "efectivo_usd", pagado_at: "2026-11-28T15:00:00-04:00" },
        // Paid on 2026-11-28 23:30 Caracas (which is 2026-11-29 03:30 UTC) -> counts
        { total_estimado: 20, estado: "entregado", metodo_pago: "pago_movil", pagado_at: "2026-11-29T03:30:00Z" },
        // Open tab without pagado_at -> ignored
        { total_estimado: 50, estado: "entregado", metodo_pago: null, pagado_at: null },
        // Canceled even with pagado_at -> ignored
        { total_estimado: 40, estado: "cancelado", metodo_pago: "efectivo_usd", pagado_at: "2026-11-28T16:00:00-04:00" },
      ],
      gastos: [
        { fecha: "2026-11-28", categoria_id: "insumos", monto_usd: 18, anulado: false },
        // Voided -> ignored
        { fecha: "2026-11-28", categoria_id: "insumos", monto_usd: 99, anulado: true },
        // Different day -> ignored
        { fecha: "2026-11-27", categoria_id: "alquiler", monto_usd: 200, anulado: false },
      ],
      facturas: [
        {
          id: "f1",
          proveedor_id: "p1",
          numero: "FAC-1",
          fecha: "2026-11-28",
          vencimiento: "2026-12-05",
          monto_usd: 100,
          estado: "parcial",
        },
        {
          id: "f2",
          proveedor_id: "p1",
          numero: "FAC-2",
          fecha: "2026-11-28",
          vencimiento: null,
          monto_usd: 50,
          estado: "pagada",
        },
      ],
      pagosPorFactura: new Map([["f1", 40]]),
      categorias: new Map([["insumos", "Insumos"]]),
    });

    expect(res.ingresos_usd).toBe(50);
    expect(res.ingresos_count).toBe(2);
    expect(res.egresos_usd).toBe(18);
    expect(res.egresos_count).toBe(1);
    expect(res.resultado_usd).toBe(32);
    expect(res.por_pagar_usd).toBe(60);
    expect(res.facturas_por_pagar).toHaveLength(1);
    expect(res.facturas_por_pagar[0].saldo_usd).toBe(60);
  });
});
