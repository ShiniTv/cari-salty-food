import { describe, expect, it } from "vitest";
import {
  buildLibroComprasRows,
  buildLibroVentasRows,
  computeAgingFacturas,
  type FacturaLibroInput,
} from "./librosFiscales";
import type { ProveedorRow } from "./contabilidad";
import type { ReportePago } from "./reportes";

describe("librosFiscales", () => {
  it("genera filas de Libro de Compras con RIF, N° Control e impuestos VE", () => {
    const provs: ProveedorRow[] = [
      { id: "p1", nombre: "Distribuidora ABC", rif: "J-50123456-7", telefono: null, nota: null, activo: true, created_at: "" },
    ];
    const facs: FacturaLibroInput[] = [
      {
        id: "f1",
        proveedor_id: "p1",
        numero: "FAC-001",
        numero_control: "00-001234",
        fecha: "2027-01-01",
        vencimiento: "2027-01-15",
        categoria_id: "insumos",
        moneda: "USD",
        monto: 116,
        tasa: null,
        monto_usd: 116,
        exento_usd: 0,
        iva_pct: 16,
        iva_usd: 16,
        retencion_iva_usd: 12,
        retencion_islr_usd: 0,
        estado: "parcial",
        notas: null,
        created_at: "",
        pagado_usd: 50,
        saldo_usd: 66,
      },
    ];
    const rows = buildLibroComprasRows(facs, provs);
    expect(rows).toHaveLength(1);
    expect(rows[0][1]).toBe("J-50123456-7");
    expect(rows[0][4]).toBe("00-001234");
    expect(rows[0][12]).toBe(16);
    expect(rows[0][13]).toBe(12);
    expect(rows[0][16]).toBe(66);
  });

  it("genera filas de Libro de Ventas desde pagos", () => {
    const pagos: ReportePago[] = [
      {
        id: "pg1",
        pedido_id: "o1",
        pedido_codigo: "CARI-123456",
        tipo: "cobro",
        pago_original_id: null,
        metodo_pago: "pago_movil",
        moneda: "VES",
        importe: 5000,
        tasa: 500,
        monto_usd: 10,
        monto_bs: 5000,
        referencia: null,
        usuario_id: null,
        usuario: null,
        turno_id: null,
        origen: "pos",
        motivo: null,
        created_at: "2027-01-01T15:00:00Z",
      },
    ];
    const rows = buildLibroVentasRows(pagos);
    expect(rows).toHaveLength(1);
    expect(rows[0][0]).toBe("2027-01-01");
    expect(rows[0][1]).toBe("CARI-123456");
    expect(rows[0][7]).toBe(10);
  });

  it("calcula antigüedad de saldos (aging) de facturas abiertas", () => {
    const base = {
      proveedor_id: "p1",
      categoria_id: "insumos",
      moneda: "USD" as const,
      monto: 100,
      tasa: null,
      notas: null,
      created_at: "",
      pagado_usd: 0,
    };
    const facs: FacturaLibroInput[] = [
      { ...base, id: "1", numero: "1", fecha: "2027-01-01", vencimiento: "2027-01-20", monto_usd: 10, estado: "pendiente" },
      { ...base, id: "2", numero: "2", fecha: "2026-12-01", vencimiento: "2026-12-20", monto_usd: 25, estado: "parcial", saldo_usd: 20 },
      { ...base, id: "3", numero: "3", fecha: "2026-10-01", vencimiento: "2026-11-15", monto_usd: 40, estado: "pendiente" },
      { ...base, id: "4", numero: "4", fecha: "2026-09-01", vencimiento: "2026-10-01", monto_usd: 60, estado: "pendiente" },
      { ...base, id: "5", numero: "5", fecha: "2026-09-01", vencimiento: "2026-10-01", monto_usd: 99, estado: "pagada" },
    ];
    const aging = computeAgingFacturas(facs, "2027-01-01");
    expect(aging.al_dia).toEqual({ count: 1, saldo_usd: 10 });
    expect(aging.vencida_1_30).toEqual({ count: 1, saldo_usd: 20 });
    expect(aging.vencida_31_60).toEqual({ count: 1, saldo_usd: 40 });
    expect(aging.vencida_60_mas).toEqual({ count: 1, saldo_usd: 60 });
  });
});
