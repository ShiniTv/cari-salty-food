import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap, Marker } from "leaflet";
import { CITY_CENTER } from "../../lib/geo";
import { loadLeaflet, pinIcon, TILE_ATTRIBUTION, TILE_URL, type LeafletLib, type PinVariant } from "./mapCore";

export type MapMarker = {
  id: string;
  lat: number;
  lng: number;
  variant: PinVariant;
  title?: string;
};

/**
 * Map that follows moving markers. Positions update in place every time `markers`
 * changes, but the viewport only re-fits when the set of markers changes. That way a
 * courier moving every few seconds does not yank the map away from the user.
 */
export function LiveMap({
  markers,
  label,
  height = 320,
  className,
}: {
  markers: MapMarker[];
  label: string;
  height?: number;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const libRef = useRef<LeafletLib | null>(null);
  const registryRef = useRef(new Map<string, Marker>());
  const fitSignatureRef = useRef("");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let map: LeafletMap | null = null;
    const registry = registryRef.current;

    void loadLeaflet().then((L) => {
      if (cancelled || !containerRef.current) return;
      libRef.current = L;
      map = L.map(containerRef.current).setView([CITY_CENTER.lat, CITY_CENTER.lng], 14);
      L.tileLayer(TILE_URL, { maxZoom: 19, attribution: TILE_ATTRIBUTION }).addTo(map);
      mapRef.current = map;
      window.setTimeout(() => map?.invalidateSize(), 150);
      setReady(true);
    });

    return () => {
      cancelled = true;
      registry.clear();
      map?.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!ready || !containerRef.current || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => mapRef.current?.invalidateSize());
    ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, [ready]);

  useEffect(() => {
    const L = libRef.current;
    const map = mapRef.current;
    if (!ready || !L || !map) return;

    const registry = registryRef.current;
    const nextIds = new Set(markers.map((m) => m.id));

    for (const [id, marker] of registry) {
      if (!nextIds.has(id)) {
        marker.remove();
        registry.delete(id);
      }
    }

    for (const m of markers) {
      const existing = registry.get(m.id);
      if (existing) {
        existing.setLatLng([m.lat, m.lng]);
      } else {
        const marker = L.marker([m.lat, m.lng], {
          icon: pinIcon(L, m.variant),
          title: m.title,
          keyboard: false,
        }).addTo(map);
        registry.set(m.id, marker);
      }
    }

    const signature = [...nextIds].sort().join("|");
    if (signature !== fitSignatureRef.current) {
      fitSignatureRef.current = signature;
      if (markers.length === 1) {
        map.setView([markers[0].lat, markers[0].lng], 16);
      } else if (markers.length > 1) {
        map.fitBounds(
          markers.map((m) => [m.lat, m.lng] as [number, number]),
          { padding: [40, 40], maxZoom: 16 },
        );
      }
    }
  }, [markers, ready]);

  return (
    <div
      ref={containerRef}
      className={`cari-map w-full overflow-hidden border border-white/10 ${className ?? ""}`}
      style={className ? undefined : { height }}
      role="region"
      aria-label={label}
    />
  );
}
