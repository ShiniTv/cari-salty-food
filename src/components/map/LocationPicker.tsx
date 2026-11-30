import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap, Marker } from "leaflet";
import { CITY_CENTER, isValidLatLng, type LatLng } from "../../lib/geo";
import { loadLeaflet, pinIcon, TILE_ATTRIBUTION, TILE_URL, type LeafletLib } from "./mapCore";

const ghostBtn =
  "inline-flex min-h-11 items-center justify-center border border-white/15 px-3 text-[12px] font-semibold text-white/80 transition hover:text-white disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]";

/**
 * Checkout pin: the customer taps or drags a marker to show where to deliver. Optional
 * on purpose: the typed address stays the source the kitchen reads, the pin is a help.
 */
export function LocationPicker({
  value,
  onChange,
}: {
  value: LatLng | null;
  onChange: (next: LatLng | null) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const libRef = useRef<LeafletLib | null>(null);
  const onChangeRef = useRef(onChange);
  const [ready, setReady] = useState(false);
  const [locating, setLocating] = useState(false);
  const [message, setMessage] = useState("");
  const [touchInteractive, setTouchInteractive] = useState(false);
  const isTouch = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    let cancelled = false;
    let map: LeafletMap | null = null;

    void loadLeaflet().then((L) => {
      if (cancelled || !containerRef.current) return;
      libRef.current = L;
      const start = isValidLatLng(value) ? value : CITY_CENTER;
      map = L.map(containerRef.current, {
        scrollWheelZoom: false,
        dragging: !isTouch,
        tapHold: false,
      }).setView([start.lat, start.lng], isValidLatLng(value) ? 16 : 14);
      L.tileLayer(TILE_URL, { maxZoom: 19, attribution: TILE_ATTRIBUTION }).addTo(map);
      map.on("click", (e) => onChangeRef.current({ lat: e.latlng.lat, lng: e.latlng.lng }));
      mapRef.current = map;
      // The map mounts inside a sheet that animates in; re-measure once it settles.
      window.setTimeout(() => map?.invalidateSize(), 200);
      setReady(true);
    });

    return () => {
      cancelled = true;
      map?.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // The map is created once; the marker effect below keeps it in sync with `value`.
  }, []);

  useEffect(() => {
    const L = libRef.current;
    const map = mapRef.current;
    if (!ready || !L || !map) return;

    if (!isValidLatLng(value)) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }

    if (!markerRef.current) {
      const marker = L.marker([value.lat, value.lng], {
        icon: pinIcon(L, "destino"),
        draggable: true,
        keyboard: false,
      }).addTo(map);
      marker.on("dragend", () => {
        const ll = marker.getLatLng();
        onChangeRef.current({ lat: ll.lat, lng: ll.lng });
      });
      markerRef.current = marker;
    } else {
      markerRef.current.setLatLng([value.lat, value.lng]);
    }
  }, [value, ready]);

  function locate() {
    if (!("geolocation" in navigator)) {
      setMessage("Tu navegador no comparte la ubicación. Marcá el pin en el mapa.");
      return;
    }
    setLocating(true);
    setMessage("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        if (!isValidLatLng(next)) {
          setMessage("No obtuvimos una ubicación válida. Marcá el pin en el mapa.");
          return;
        }
        onChangeRef.current(next);
        mapRef.current?.setView([next.lat, next.lng], 17);
      },
      (err) => {
        setLocating(false);
        setMessage(
          err.code === err.PERMISSION_DENIED
            ? "Permiso denegado. Marcá el pin en el mapa."
            : "No pudimos ubicarte. Marcá el pin en el mapa.",
        );
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  }

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isTouch) return;
    if (touchInteractive) map.dragging.enable();
    else map.dragging.disable();
  }, [touchInteractive, isTouch, ready]);

  return (
    <div className="space-y-2">
      <div className="relative">
        <div
          ref={containerRef}
          className="cari-map h-[200px] w-full overflow-hidden border border-white/10"
          style={isTouch && !touchInteractive ? { touchAction: "pan-y" } : undefined}
          role="application"
          aria-label="Mapa para marcar el punto de entrega"
        />
        {isTouch && (
          <button
            type="button"
            onClick={() => setTouchInteractive((v) => !v)}
            className="absolute bottom-2 right-2 z-[400] min-h-9 border border-white/20 bg-black/80 px-2.5 text-[11px] font-semibold text-white backdrop-blur-sm"
          >
            {touchInteractive ? "Bloquear mapa" : "Mover mapa"}
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={locate} disabled={locating} className={ghostBtn}>
          {locating ? "Ubicando…" : "Usar mi ubicación"}
        </button>
        {isValidLatLng(value) && (
          <button type="button" onClick={() => onChange(null)} className={ghostBtn}>
            Quitar pin
          </button>
        )}
        <p className="text-[12px] text-white/60">
          {isValidLatLng(value) ? "Tocá o mové el mapa para ajustar el pin." : "Tocá el mapa para marcar la entrega."}
        </p>
      </div>
      {message && (
        <p role="status" className="text-[12px] text-amber-200/90">
          {message}
        </p>
      )}
    </div>
  );
}
