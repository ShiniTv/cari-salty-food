import type * as LeafletNs from "leaflet";
import "leaflet/dist/leaflet.css";
import "./map.css";

/**
 * Shared Leaflet glue. Leaflet touches `window` on import, so it is loaded lazily from
 * the browser only (never during SSR). Tiles come from OpenStreetMap: free, no billing,
 * but their usage policy does not allow heavy production traffic. Swap `TILE_URL` for a
 * paid tile provider before scaling (see docs/ORDERS.md, "Mapas").
 */
export type LeafletLib = typeof LeafletNs;

export const TILE_URL = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
export const TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>';

export function loadLeaflet(): Promise<LeafletLib> {
  return import("leaflet");
}

export type PinVariant = "destino" | "repartidor";

/** Square diamond pin drawn with CSS, so no marker image assets are needed. */
export function pinIcon(lib: LeafletLib, variant: PinVariant = "destino") {
  return lib.divIcon({
    className: `cari-map-pin cari-map-pin--${variant}`,
    html: "<span></span>",
    iconSize: [18, 18],
    iconAnchor: [9, 9],
  });
}
