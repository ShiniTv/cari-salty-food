import { useEffect, useState } from "react";

const CACHE_TTL_MS = 5 * 60 * 1000;
let cachedRate: { tasa: number; at: number } | null = null;
let inFlight: Promise<number | null> | null = null;

function fetchRate(): Promise<number | null> {
  if (cachedRate && Date.now() - cachedRate.at < CACHE_TTL_MS) {
    return Promise.resolve(cachedRate.tasa);
  }
  if (!inFlight) {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeout =
      typeof window !== "undefined" && ctrl
        ? window.setTimeout(() => ctrl.abort(), 15_000)
        : undefined;
    inFlight = fetch("/api/tasa", ctrl ? { signal: ctrl.signal } : undefined)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.ok && typeof d.tasa === "number" && d.tasa > 0) {
          cachedRate = { tasa: d.tasa, at: Date.now() };
          return d.tasa;
        }
        return null;
      })
      .catch(() => null)
      .finally(() => {
        if (timeout !== undefined) window.clearTimeout(timeout);
        inFlight = null;
      });
  }
  return inFlight;
}

/**
 * Official BCV USD/VES rate for quoting cash amounts. Deduplicated across mounted components
 * with a 5-minute TTL. Pass `enabled = false` to defer fetching until actually needed.
 */
export function useUsdVesRate(enabled = true): number | null {
  const [tasa, setTasa] = useState<number | null>(() =>
    cachedRate && Date.now() - cachedRate.at < CACHE_TTL_MS ? cachedRate.tasa : null,
  );

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void fetchRate().then((val) => {
      if (!cancelled && val !== null) setTasa(val);
    });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return tasa;
}
