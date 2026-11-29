import { describe, expect, it } from "vitest";
import {
  driverStatus,
  entregaRequiereCobro,
  firstName,
  formatHace,
  hasDestinoPin,
  isLocationFresh,
  publicTracking,
  repartidorUbicacionSchema,
} from "./reparto";

const NOW = Date.parse("2026-11-28T20:00:00.000Z");

describe("location freshness", () => {
  it("treats a fix younger than the limit as fresh", () => {
    const recent = new Date(NOW - 30_000).toISOString();
    expect(isLocationFresh(recent, 60_000, NOW)).toBe(true);
  });

  it("treats an old or unparseable fix as stale", () => {
    expect(isLocationFresh(new Date(NOW - 120_000).toISOString(), 60_000, NOW)).toBe(false);
    expect(isLocationFresh("no-es-fecha", 60_000, NOW)).toBe(false);
  });

  it("maps a courier to en_linea, sin_senal or fuera_de_turno", () => {
    const fresh = { en_turno: true, updated_at: new Date(NOW - 5_000).toISOString() };
    const stale = { en_turno: true, updated_at: new Date(NOW - 300_000).toISOString() };
    const off = { en_turno: false, updated_at: new Date(NOW - 5_000).toISOString() };
    expect(driverStatus(fresh, NOW)).toBe("en_linea");
    expect(driverStatus(stale, NOW)).toBe("sin_senal");
    expect(driverStatus(off, NOW)).toBe("fuera_de_turno");
  });
});

describe("formatHace", () => {
  it("reads naturally in Spanish", () => {
    expect(formatHace(3_000)).toBe("ahora");
    expect(formatHace(45_000)).toBe("hace 45 s");
    expect(formatHace(180_000)).toBe("hace 3 min");
    expect(formatHace(7_200_000)).toBe("hace 2 h");
  });
});

describe("entregaRequiereCobro", () => {
  it("asks for the money only on an en_camino order nobody has paid", () => {
    expect(entregaRequiereCobro("en_camino", null)).toBe(true);
    expect(entregaRequiereCobro("en_camino", "2026-11-28T19:00:00.000Z")).toBe(false);
    expect(entregaRequiereCobro("listo", null)).toBe(false);
  });
});

describe("customer-facing helpers", () => {
  it("shows only the first name of the courier", () => {
    expect(firstName("  Carlos Pérez ")).toBe("Carlos");
    expect(firstName("")).toBeNull();
    expect(firstName(null)).toBeNull();
  });

  it("detects whether a delivery has a usable pin", () => {
    expect(hasDestinoPin({ lat: 7.88, lng: -67.47 })).toBe(true);
    expect(hasDestinoPin({ lat: null, lng: null })).toBe(false);
  });
});

describe("publicTracking (customer view)", () => {
  const fresh = new Date(NOW - 20_000).toISOString();
  const base = { estado: "en_camino" as const, tipo: "delivery", repartidorId: "rep-1", nowMs: NOW };

  it("hides the courier when the order is not on the road", () => {
    expect(publicTracking({ ...base, estado: "listo", ubicacion: null }).state).toBe("no_disponible");
    expect(publicTracking({ ...base, tipo: "pickup", ubicacion: null }).state).toBe("no_disponible");
    expect(publicTracking({ ...base, repartidorId: null, ubicacion: null }).state).toBe("no_disponible");
  });

  it("shows a rounded position while on the road with a fresh fix", () => {
    const t = publicTracking({
      ...base,
      ubicacion: { en_turno: true, lat: 7.883612, lng: -67.470544, updated_at: fresh },
    });
    expect(t.state).toBe("en_ruta");
    expect(t.position).toEqual({ lat: 7.884, lng: -67.471 });
    expect(t.updated_at).toBe(fresh);
  });

  it("reports sin_senal when the courier is off shift or the fix is stale", () => {
    const off = publicTracking({
      ...base,
      ubicacion: { en_turno: false, lat: 7.88, lng: -67.47, updated_at: fresh },
    });
    expect(off.state).toBe("sin_senal");
    expect(off.position).toBeNull();

    const stale = publicTracking({
      ...base,
      ubicacion: { en_turno: true, lat: 7.88, lng: -67.47, updated_at: new Date(NOW - 10 * 60_000).toISOString() },
    });
    expect(stale.state).toBe("sin_senal");
    expect(stale.position).toBeNull();
  });
});

describe("repartidorUbicacionSchema", () => {
  it("rejects coordinates outside the planet", () => {
    expect(repartidorUbicacionSchema.safeParse({ lat: 95, lng: 0, en_turno: true }).success).toBe(false);
  });

  it("accepts a normal position update", () => {
    expect(
      repartidorUbicacionSchema.safeParse({ lat: 7.88, lng: -67.47, precision_m: 12, en_turno: true }).success,
    ).toBe(true);
  });
});
