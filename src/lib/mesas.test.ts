import { describe, expect, it } from "vitest";
import {
  createMesaSchema,
  formatMesaLabel,
  generateMesaQrToken,
  mesaPublicPath,
  mesaStatusFromEstados,
  updateMesaSchema,
} from "./mesas";

describe("formatMesaLabel", () => {
  it("formats number only when no label", () => {
    expect(formatMesaLabel({ numero: 3, etiqueta: null })).toBe("3");
    expect(formatMesaLabel({ numero: 3, etiqueta: "   " })).toBe("3");
  });

  it("includes label when present", () => {
    expect(formatMesaLabel({ numero: 5, etiqueta: "Terraza" })).toBe("5 · Terraza");
  });
});

describe("mesaStatusFromEstados", () => {
  it("returns libre when there are no open orders", () => {
    expect(mesaStatusFromEstados([])).toBe("libre");
  });

  it("prioritizes listo over cocina and servido", () => {
    expect(mesaStatusFromEstados(["en_preparacion", "listo", "entregado"])).toBe("listo");
  });

  it("returns cocina when orders are preparing", () => {
    expect(mesaStatusFromEstados(["en_preparacion", "entregado"])).toBe("cocina");
  });

  it("treats ajuste_pendiente as cocina", () => {
    expect(mesaStatusFromEstados(["ajuste_pendiente"])).toBe("cocina");
  });

  it("returns servido when all orders are delivered", () => {
    expect(mesaStatusFromEstados(["entregado"])).toBe("servido");
  });
});

describe("mesa QR helpers", () => {
  it("generates opaque tokens and public paths", () => {
    const token = generateMesaQrToken();
    expect(token.length).toBeGreaterThanOrEqual(16);
    expect(mesaPublicPath(token)).toBe(`/m/${encodeURIComponent(token)}`);
  });
});

describe("mesa schemas", () => {
  it("validates createMesaSchema", () => {
    const ok = createMesaSchema.safeParse({ numero: 1, etiqueta: "Ventana", capacidad: 4 });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.zona).toBe("salon");
      expect(ok.data.activa).toBe(true);
    }
    expect(createMesaSchema.safeParse({ numero: 0 }).success).toBe(false);
  });

  it("validates updateMesaSchema", () => {
    expect(
      updateMesaSchema.safeParse({
        id: "6f2a1e7c-3b4d-4c5e-9a8b-1d2e3f4a5b6c",
        activa: false,
      }).success,
    ).toBe(true);
    expect(updateMesaSchema.safeParse({ id: "bad-id" }).success).toBe(false);
  });
});
