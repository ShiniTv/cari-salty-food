import { describe, expect, it } from "vitest";
import { assertLoteCobro, planCobro, vueltoEfectivo, type CobroPedidoInput } from "./pedidoCobro";

const base: CobroPedidoInput = {
  id: "11111111-1111-4111-8111-111111111111",
  codigo: "CARI-A3F2",
  estado: "listo",
  canal: "pos",
  mesa_id: "22222222-2222-4222-8222-222222222222",
  pagado_at: null,
  metodo_pago: null,
};

describe("planCobro", () => {
  it("keeps a cooked ticket in place and only stamps the payment", () => {
    const plan = planCobro(base, "efectivo_usd", "2026-12-23T15:00:00.000Z");
    expect(plan).toEqual({
      ok: true,
      patch: { metodo_pago: "efectivo_usd", pagado_at: "2026-12-23T15:00:00.000Z" },
    });
  });

  it("moves a waiting payment to pagado so the stamp and the kitchen line stay aligned", () => {
    const plan = planCobro({ ...base, estado: "esperando_pago" }, "binance", "2026-12-23T15:00:00.000Z");
    expect(plan.ok).toBe(true);
    if (plan.ok) expect(plan.patch.estado).toBe("pagado");
  });

  it("rejects a second charge", () => {
    const plan = planCobro({ ...base, pagado_at: "2026-12-23T14:00:00.000Z" }, "zelle", "now");
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.status).toBe(409);
  });

  it("refuses a ticket that has not reached payment", () => {
    expect(planCobro({ ...base, estado: "nuevo" }, "tarjeta", "now").ok).toBe(false);
  });
});

describe("assertLoteCobro", () => {
  it("accepts rounds of the same table", () => {
    expect(assertLoteCobro([base, { ...base, id: "33333333-3333-4333-8333-333333333333", codigo: "CARI-B1C2" }])).toEqual({
      ok: true,
    });
  });

  it("rejects rounds from different tables", () => {
    const other = { ...base, id: "33333333-3333-4333-8333-333333333333", mesa_id: null };
    expect(assertLoteCobro([base, other]).ok).toBe(false);
  });
});

describe("vueltoEfectivo", () => {
  it("returns dollar change and blocks a short payment", () => {
    expect(vueltoEfectivo({ metodo: "efectivo_usd", totalUsd: 10, totalBs: 400, recibido: 20 })).toEqual({
      ok: true,
      vuelto: 10,
      moneda: "USD",
    });
    expect(vueltoEfectivo({ metodo: "efectivo_usd", totalUsd: 10, totalBs: 400, recibido: 9 }).ok).toBe(false);
  });

  it("does not block cobro when the bolívar total is unknown", () => {
    expect(vueltoEfectivo({ metodo: "efectivo_ves", totalUsd: 10, totalBs: null, recibido: 500 })).toEqual({
      ok: true,
      vuelto: 0,
      moneda: null,
    });
  });
});
