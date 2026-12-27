import { SITE } from "../data/site";
import { isCleanInstallation } from "./installation";

/** Plain WGS84 coordinates. Keep the order `lat, lng` everywhere in the app. */
export type LatLng = { lat: number; lng: number };

const EARTH_RADIUS_M = 6_371_000;

/** Center of the city, used when there is no pin yet. */
export const CITY_CENTER: LatLng = {
  get lat() {
    // Centro geográfico de Venezuela para negocios sin ubicación configurada.
    return isCleanInstallation() ? 8 : SITE.geo.lat;
  },
  get lng() {
    return isCleanInstallation() ? -66 : SITE.geo.lng;
  },
};

/**
 * True for a usable point. `0,0` is excluded: it is what an empty or failed geolocation
 * usually looks like, and it is in the ocean off Africa.
 */
export function isValidLatLng(p: Partial<LatLng> | null | undefined): p is LatLng {
  if (!p || typeof p.lat !== "number" || typeof p.lng !== "number") return false;
  if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return false;
  if (p.lat < -90 || p.lat > 90 || p.lng < -180 || p.lng > 180) return false;
  return !(p.lat === 0 && p.lng === 0);
}

/** Great-circle distance in meters (haversine). */
export function distanceMeters(a: LatLng, b: LatLng): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Coordinates for the customer view. Three decimals is roughly 110 m, enough to show
 * the street without publishing the exact spot of a courier to anyone with a tracking code.
 */
export function roundForPublic(p: LatLng, decimals = 3): LatLng {
  const factor = 10 ** decimals;
  return {
    lat: Math.round(p.lat * factor) / factor,
    lng: Math.round(p.lng * factor) / factor,
  };
}

/** Rough arrival time in whole minutes at a city riding speed. Never less than 1. */
export function etaMinutes(meters: number, kmh = 20): number {
  const metersPerMinute = (kmh * 1000) / 60;
  return Math.max(1, Math.ceil(meters / metersPerMinute));
}

/** Google Maps directions to a point. Opens the app on Android/iPhone when installed. */
export function mapsDirectionsUrl(dest: LatLng): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${dest.lat},${dest.lng}&travelmode=driving`;
}

/** Waze deep link. Most couriers already have it, so it is offered next to Maps. */
export function wazeUrl(dest: LatLng): string {
  return `https://waze.com/ul?ll=${dest.lat},${dest.lng}&navigate=yes`;
}

/**
 * Fallback when the customer gave no pin: search the typed address. Less exact than a
 * pin, but it still gets the courier to the right street most of the time.
 */
export function mapsSearchUrl(addressQuery: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addressQuery)}`;
}

export function wazeSearchUrl(addressQuery: string): string {
  return `https://waze.com/ul?q=${encodeURIComponent(addressQuery)}&navigate=yes`;
}
