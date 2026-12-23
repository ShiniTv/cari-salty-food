import { describe, expect, it } from "vitest";
import { canKitchenRecall, RECALL_WINDOW_MS } from "./kitchenRecall";

describe("recall de cocina", () => {
  const now = Date.parse("2026-12-23T18:00:00.000Z");

  it("permite devolver un listo reciente sin repartidor", () => {
    expect(
      canKitchenRecall({
        estado: "listo",
        listoAt: new Date(now - 60_000).toISOString(),
        repartidorId: null,
        nowMs: now,
      }),
    ).toBe(true);
  });

  it("rechaza fuera de la ventana, con repartidor o si ya no está listo", () => {
    expect(
      canKitchenRecall({
        estado: "listo",
        listoAt: new Date(now - RECALL_WINDOW_MS - 1).toISOString(),
        repartidorId: null,
        nowMs: now,
      }),
    ).toBe(false);
    expect(
      canKitchenRecall({
        estado: "listo",
        listoAt: new Date(now - 60_000).toISOString(),
        repartidorId: "rider",
        nowMs: now,
      }),
    ).toBe(false);
    expect(
      canKitchenRecall({
        estado: "en_camino",
        listoAt: new Date(now - 60_000).toISOString(),
        repartidorId: null,
        nowMs: now,
      }),
    ).toBe(false);
  });
});
