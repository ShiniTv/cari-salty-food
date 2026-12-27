import { useEffect, useState } from "react";
import { resolveBrand, type BrandConfig } from "./brand";
import { currentInstallationBrand, isCleanInstallation, setInstallationBrand } from "./installation";

const CACHE_TTL_MS = 5 * 60 * 1000;
let cachedBrand: { value: BrandConfig; at: number } | null = null;
let inFlight: Promise<BrandConfig | null> | null = null;

function fetchBrand(): Promise<BrandConfig | null> {
  if (cachedBrand && Date.now() - cachedBrand.at < CACHE_TTL_MS) {
    return Promise.resolve(cachedBrand.value);
  }
  if (!inFlight) {
    inFlight = fetch("/api/catalog")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data?.ok || !data?.brand) return null;
        const merged: BrandConfig = {
          ...resolveBrand(),
          ...(data.brand as Partial<BrandConfig>),
        };
        cachedBrand = { value: merged, at: Date.now() };
        if (isCleanInstallation()) setInstallationBrand(merged);
        return merged;
      })
      .catch(() => null)
      .finally(() => {
        inFlight = null;
      });
  }
  return inFlight;
}

/**
 * Loads the live white-label BrandConfig (including RIF, razón social, IVA/IGTF,
 * thermal ticket width & footer) from `/api/catalog` with TTL cache and shared in-flight
 * deduplication so mounting N cards never triggers N simultaneous fetches.
 */
export function useBrand(): BrandConfig {
  const [brand, setBrand] = useState<BrandConfig>(
    () => cachedBrand?.value ?? (isCleanInstallation() ? currentInstallationBrand() : null) ?? resolveBrand(),
  );

  useEffect(() => {
    let alive = true;
    void fetchBrand().then((merged) => {
      if (alive && merged) setBrand(merged);
    });
    return () => {
      alive = false;
    };
  }, []);

  return brand;
}
