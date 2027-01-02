import { describe, expect, it } from "vitest";
import {
  computeSaldosPorCuenta,
  createMovimientoTesoreriaSchema,
  parseExtractoCsv,
  type TesoreriaCuentaRow,
  type TesoreriaMovimientoRow,
} from "./tesoreria";

describe("tesoreria", () => {
  it("calcula saldos con ingresos, egresos, comisiones y transferencias internas", () => {
    const cuentas: TesoreriaCuentaRow[] = [
      { id: "c1", nombre: "Caja USD", tipo: "efectivo", moneda: "USD", saldo_inicial: 100, titular: null, numero_cuenta: null, activa: true },
      { id: "c2", nombre: "Binance", tipo: "binance", moneda: "USDT", saldo_inicial: 50, titular: null, numero_cuenta: null, activa: true },
    ];
    const movs: TesoreriaMovimientoRow[] = [
      { id: "m1", cuenta_id: "c1", cuenta_destino_id: null, fecha: "2027-01-01", tipo: "ingreso", monto: 40, tasa: null, referencia: null, concepto: "Ventas", conciliado: true, conciliado_at: null, created_at: "" },
      { id: "m2", cuenta_id: "c1", cuenta_destino_id: null, fecha: "2027-01-01", tipo: "egreso", monto: 20, tasa: null, referencia: null, concepto: "Hielo", conciliado: false, conciliado_at: null, created_at: "" },
      { id: "m3", cuenta_id: "c1", cuenta_destino_id: "c2", fecha: "2027-01-01", tipo: "transferencia", monto: 50, tasa: 1, referencia: "TX1", concepto: "Fondeo Binance", conciliado: true, conciliado_at: null, created_at: "" },
      { id: "m4", cuenta_id: "c2", cuenta_destino_id: null, fecha: "2027-01-01", tipo: "comision", monto: 1, tasa: null, referencia: null, concepto: "Fee red", conciliado: true, conciliado_at: null, created_at: "" },
    ];

    const saldos = computeSaldosPorCuenta(cuentas, movs);
    expect(saldos.get("c1")).toBe(70); // 100 + 40 - 20 - 50
    expect(saldos.get("c2")).toBe(99); // 50 + 50 - 1
  });

  it("exige cuenta destino distinta en transferencias", () => {
    expect(
      createMovimientoTesoreriaSchema.safeParse({
        cuenta_id: "11111111-1111-4111-8111-111111111111",
        cuenta_destino_id: "11111111-1111-4111-8111-111111111111",
        fecha: "2027-01-01",
        tipo: "transferencia",
        monto: 10,
        concepto: "Misma cuenta",
      }).success,
    ).toBe(false);

    expect(
      createMovimientoTesoreriaSchema.safeParse({
        cuenta_id: "11111111-1111-4111-8111-111111111111",
        cuenta_destino_id: "22222222-2222-4222-8222-222222222222",
        fecha: "2027-01-01",
        tipo: "transferencia",
        monto: 10,
        concepto: "Cambio de caja",
      }).success,
    ).toBe(true);
  });

  it("parsea extractos bancarios CSV con encabezados, fechas DD/MM/YYYY y montos negativos", () => {
    const csv = [
      "fecha;concepto;monto;referencia",
      "02/01/2027;Pago Movil cliente;1.250,50;REF-100",
      "2027-01-03;Comision bancaria;-15,25;FEE-1",
      "linea invalida",
    ].join("\n");
    const rows = parseExtractoCsv(csv);
    expect(rows).toEqual([
      { fecha: "2027-01-02", concepto: "Pago Movil cliente", referencia: "REF-100", tipo: "ingreso", monto: 1250.5 },
      { fecha: "2027-01-03", concepto: "Comision bancaria", referencia: "FEE-1", tipo: "egreso", monto: 15.25 },
    ]);
  });
});
