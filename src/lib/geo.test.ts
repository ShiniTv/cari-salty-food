import { describe, expect, it } from "vitest";
import {
  distanceMeters,
  etaMinutes,
  isValidLatLng,
  mapsDirectionsUrl,
  roundForPublic,
  wazeUrl,
} from "./geo";

describe("isValidLatLng", () => {
  it("accepts real coordinates", () => {
    expect(isValidLatLng({ lat: 7.88, lng: -67.47 })).toBe(true);
  });

  it("rejects missing, out of range and null-island points", () => {
    expect(isValidLatLng(null)).toBe(false);
    expect(isValidLatLng({ lat: 91, lng: 0 })).toBe(false);
    expect(isValidLatLng({ lat: 0, lng: 181 })).toBe(false);
    expect(isValidLatLng({ lat: 0, lng: 0 })).toBe(false);
    expect(isValidLatLng({ lat: Number.NaN, lng: 10 })).toBe(false);
  });
});

describe("distanceMeters", () => {
  it("is zero for the same point", () => {
    expect(distanceMeters({ lat: 7.88, lng: -67.47 }, { lat: 7.88, lng: -67.47 })).toBe(0);
  });

  it("is about 111 km per degree of latitude", () => {
    const d = distanceMeters({ lat: 0, lng: 0 }, { lat: 1, lng: 0 });
    expect(d).toBeGreaterThan(110_000);
    expect(d).toBeLessThan(112_000);
  });
});

describe("roundForPublic", () => {
  it("keeps three decimals so the courier is not pinned to the exact spot", () => {
    expect(roundForPublic({ lat: 7.883612, lng: -67.470599 })).toEqual({ lat: 7.884, lng: -67.471 });
  });
});

describe("etaMinutes", () => {
  it("uses a city riding speed and never returns less than one minute", () => {
    // 20 km/h is 333 m/min.
    expect(etaMinutes(3_330)).toBe(10);
    expect(etaMinutes(10)).toBe(1);
  });
});

describe("navigation links", () => {
  it("builds Google Maps and Waze links to the same point", () => {
    const dest = { lat: 7.8836, lng: -67.4706 };
    expect(mapsDirectionsUrl(dest)).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=7.8836,-67.4706&travelmode=driving",
    );
    expect(wazeUrl(dest)).toBe("https://waze.com/ul?ll=7.8836,-67.4706&navigate=yes");
  });
});
