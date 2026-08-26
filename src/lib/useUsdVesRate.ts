import { useEffect, useState } from "react";

/** Official BCV USD/VES rate for quoting cash amounts. Null until /api/tasa answers. */
export function useUsdVesRate(): number | null {
  const [tasa, setTasa] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    const ctrl = new AbortController();
    const timeout = window.setTimeout(() => ctrl.abort(), 15_000);
    fetch("/api/tasa", { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d?.ok && typeof d.tasa === "number" && d.tasa > 0) setTasa(d.tasa);
      })
      .catch(() => {})
      .finally(() => window.clearTimeout(timeout));
    return () => {
      cancelled = true;
      ctrl.abort();
    };
  }, []);

  return tasa;
}
