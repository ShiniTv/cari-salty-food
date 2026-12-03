import { describe, expect, it } from "vitest";
import {
  applyClienteAjuste,
  buildAjusteJson,
  buildAjusteWhatsAppText,
  clienteAjusteRequestSchema,
  nextEstadoAfterAjuste,
  parseAjusteJson,
  staffAjusteRequestSchema,
} from "./ajuste";

describe("staffAjusteRequestSchema", () => {
  it("requires id or codigo and at least one line", () => {
    expect(
      staffAjusteRequestSchema.safeParse({
        codigo: "CARI-A3F2",
        lineas: [{ index: 0, motivo: "No hay" }],
      }).success,
    ).toBe(true);
    expect(staffAjusteRequestSchema.safeParse({ lineas: [{ index: 0, motivo: "x" }] }).success).toBe(
      false,
    );
    expect(staffAjusteRequestSchema.safeParse({ codigo: "CARI-A3F2", lineas: [] }).success).toBe(
      false,
    );
  });
});

describe("buildAjusteJson / parseAjusteJson", () => {
  const items = [
    { id: "cari", title: "Cari" },
    { id: "tequenos", title: "Tequeños" },
  ];

  it("builds stored payload from indexes", () => {
    const built = buildAjusteJson(items, [{ index: 1, motivo: "Agotado" }], { "1": ["papas"] });
    expect("ok" in built && built.ok === false).toBe(false);
    if ("ok" in built) return;
    expect(built.lineas).toEqual([
      { index: 1, id: "tequenos", titulo: "Tequeños", motivo: "Agotado" },
    ]);
    expect(built.sugerencias?.["1"]).toEqual(["papas"]);
    const parsed = parseAjusteJson(built);
    expect(parsed?.lineas[0]?.titulo).toBe("Tequeños");
  });

  it("rejects out-of-range indexes", () => {
    const bad = buildAjusteJson(items, [{ index: 9, motivo: "x" }]);
    expect(bad).toEqual({ ok: false, error: "Ítem inválido en la posición 10" });
  });
});

describe("applyClienteAjuste", () => {
  const lines = [
    { id: "cari", qty: 1 },
    { id: "tequenos", qty: 2 },
    { id: "soda", qty: 1 },
  ];
  const marked = new Set([0, 1]);

  it("requires every marked line to be resolved", () => {
    const parsed = clienteAjusteRequestSchema.parse({ accion: "quitar", indices: [0] });
    const res = applyClienteAjuste(lines, parsed, marked);
    expect(res.ok).toBe(false);
  });

  it("quita marked lines and keeps the rest", () => {
    const parsed = clienteAjusteRequestSchema.parse({ accion: "quitar", indices: [0, 1] });
    const res = applyClienteAjuste(lines, parsed, marked);
    expect(res.ok && !res.cancel && res.lines.map((l) => l.id)).toEqual(["soda"]);
  });

  it("sustituye and optionally quita", () => {
    const parsed = clienteAjusteRequestSchema.parse({
      accion: "sustituir",
      quitar: [0],
      sustituir: [{ index: 1, id: "papas", qty: 1 }],
    });
    const res = applyClienteAjuste(lines, parsed, marked);
    expect(res.ok && !res.cancel).toBe(true);
    if (!res.ok || res.cancel) return;
    expect(res.lines.map((l) => l.id)).toEqual(["soda", "papas"]);
  });

  it("cancels the order", () => {
    const parsed = clienteAjusteRequestSchema.parse({ accion: "cancelar" });
    const res = applyClienteAjuste(lines, parsed, marked);
    expect(res).toEqual({ ok: true, cancel: true, motivo: "Cancelado por el cliente" });
  });
});

describe("nextEstadoAfterAjuste", () => {
  it("routes local to kitchen and others to payment", () => {
    expect(nextEstadoAfterAjuste("local", 2)).toBe("en_preparacion");
    expect(nextEstadoAfterAjuste("delivery", 2)).toBe("esperando_pago");
    expect(nextEstadoAfterAjuste("pickup", 0)).toBe("cancelado");
  });
});

describe("buildAjusteWhatsAppText", () => {
  it("includes portal link and product list", () => {
    const text = buildAjusteWhatsAppText({
      codigo: "CARI-A3F2",
      portalUrl: "https://example.com/pedido/CARI-A3F2",
      lineas: [{ index: 0, id: "cari", titulo: "Cari", motivo: "Sin stock" }],
    });
    expect(text).toContain("CARI-A3F2");
    expect(text).toContain("Cari");
    expect(text).toContain("https://example.com/pedido/CARI-A3F2");
  });
});
