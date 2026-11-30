import { describe, expect, it } from "vitest";
import { buildContabilidadWorkbook, buildVentasWorkbook } from "./exportExcel";

describe("exportExcel", () => {
  it("builds a 4-sheet Ventas workbook with brand banner, formulas, and product ranking", async () => {
    const wb = await buildVentasWorkbook({
      brand: {
        nombre: "Cari Salty Food",
        razonSocial: "INVERSIONES CARI, C.A.",
        rif: "J-50123456-7",
      },
      periodoLabel: "01/11/2026 al 29/11/2026",
      pedidos: [
        {
          codigo: "CARI-1001",
          created_at: "2026-11-29T15:00:00.000Z",
          origen: "web",
          tipo: "delivery",
          nombre_cliente: "María",
          estado: "entregado",
          subtotal: 15,
          descuento: 1.5,
          cupon_codigo: "CARI10",
          costo_envio: 2,
          total_estimado: 15.5,
          tasa_usd_ves: 500,
          total_bs: 7750,
          metodo_pago: "pago_movil",
          items_json: [{ title: "Pepito Mixto", qty: 2, price: 7.5 }],
        },
        {
          codigo: "CARI-1002",
          created_at: "2026-11-29T16:00:00.000Z",
          origen: "pos",
          tipo: "local",
          estado: "cancelado",
          total_estimado: 8,
          items_json: [{ title: "Burger", qty: 1, price: 8 }],
        },
      ],
      turnos: [
        {
          abierto_at: "2026-11-29T12:00:00.000Z",
          cerrado_at: "2026-11-29T22:00:00.000Z",
          estado: "cerrado",
          abierto_por_email: "caja@cari.com",
          cerrado_por_email: "caja@cari.com",
          fondo_inicial_usd: 20,
          fondo_inicial_bs: 0,
          esperado_usd: 35.5,
          esperado_bs: 7750,
          contado_usd: 35.5,
          contado_bs: 7750,
          diferencia_usd: 0,
          diferencia_bs: 0,
          notas_cierre: "Cuadrado",
        },
      ],
    });

    expect(wb.worksheets.map((w) => w.name)).toEqual([
      "Resumen Ejecutivo",
      "Detalle de Pedidos",
      "Ranking de Productos",
      "Arqueos de Caja",
    ]);

    const res = wb.getWorksheet("Resumen Ejecutivo")!;
    expect(String(res.getCell(1, 1).value)).toContain("INVERSIONES CARI, C.A.");
    expect(String(res.getCell(1, 1).value)).toContain("J-50123456-7");
    expect(res.getCell(6, 2).value).toBe(15.5); // excludes cancelled order

    const det = wb.getWorksheet("Detalle de Pedidos")!;
    expect(det.getCell(5, 1).value).toBe("CARI-1001");
    expect(det.getCell(7, 13).value).toEqual({ formula: "SUM(M5:M6)" });

    const prod = wb.getWorksheet("Ranking de Productos")!;
    expect(prod.getCell(5, 2).value).toBe("Pepito Mixto");
    expect(prod.getCell(5, 3).value).toBe(2);

    const buf = await wb.xlsx.writeBuffer();
    expect(buf.byteLength).toBeGreaterThan(3000);
  }, 15_000);

  it("builds a 4-sheet Contabilidad workbook with P&L, expenses, invoices, and suppliers", async () => {
    const wb = await buildContabilidadWorkbook({
      brand: { razonSocial: "INVERSIONES CARI, C.A.", rif: "J-50123456-7" },
      periodoLabel: "2026-11",
      ingresosUsd: 1200,
      ingresosPedidos: 80,
      gastosUsd: 450,
      resultadoNetoUsd: 750,
      porPagarUsd: 120,
      porPagarFacturas: 1,
      gastosPorCategoria: { insumos: 300, servicios: 150 },
      gastos: [
        {
          fecha: "2026-11-10",
          categoria: "insumos",
          concepto: "Carne y pan",
          moneda: "USD",
          monto_original: 300,
          tasa_ves: null,
          monto_usd: 300,
          metodo_pago: "efectivo_usd",
          referencia: "F-001",
          notas: null,
        },
      ],
      facturas: [
        {
          numero: "FAC-99",
          fecha_emision: "2026-11-15",
          fecha_vencimiento: "2026-11-30",
          monto_usd: 120,
          monto_pagado_usd: 0,
          estado: "pendiente",
          proveedores: { nombre: "Distribuidora Central" },
        },
      ],
      proveedores: [
        {
          nombre: "Distribuidora Central",
          rif: "J-11111111-1",
          telefono: "0414-1234567",
          categoria: "insumos",
          notas: null,
        },
      ],
    });

    expect(wb.worksheets.map((w) => w.name)).toEqual([
      "Estado de Resultados",
      "Libro de Gastos",
      "Facturas Proveedores",
      "Proveedores",
    ]);

    const pnl = wb.getWorksheet("Estado de Resultados")!;
    expect(pnl.getCell(6, 2).value).toBe(1200);
    expect(pnl.getCell(8, 2).value).toBe(750);

    const buf = await wb.xlsx.writeBuffer();
    expect(buf.byteLength).toBeGreaterThan(3000);
  }, 15_000);
});
