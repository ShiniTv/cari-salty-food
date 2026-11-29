import { useEffect, useState } from "react";
import { resolveBrand, type BrandConfig } from "./brand";

let cachedBrand: BrandConfig | null = null;

/**
 * Loads the live white-label BrandConfig (including RIF, razón social, IVA/IGTF,
 * thermal ticket width & footer) from `/api/catalog` with immediate fallback to defaults.
 */
export function useBrand(): BrandConfig {
  const [brand, setBrand] = useState<BrandConfig>(() => cachedBrand ?? resolveBrand());

  useEffect(() => {
    let alive = true;
    fetch("/api/catalog")
      .then((r) => r.json())
      .then((data) => {
        if (!alive || !data?.ok || !data?.brand) return;
        const b = data.brand as Partial<BrandConfig>;
        const merged: BrandConfig = {
          ...resolveBrand(),
          ...b,
        };
        cachedBrand = merged;
        setBrand(merged);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  return brand;
}
