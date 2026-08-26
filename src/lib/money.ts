/** Pure formatting helpers — safe to import from client components. */

/** Format VES e.g. 757.54 -> "757,54" (es-VE grouping). */
export function formatVes(amount: number): string {
  return new Intl.NumberFormat("es-VE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

/** USD -> VES for a given rate, rounded to 2 decimals. */
export function toVes(usd: number, rate: number): number {
  return Math.round(usd * rate * 100) / 100;
}

/**
 * Amount to quote the customer in bolívares. Prefers today's BCV rate so the
 * cashier reads the live figure; falls back to the Bs snapshotted on the order.
 */
export function resolveBsTotal(usd: number, tasa?: number | null, storedBs?: number | null): number | null {
  if (typeof tasa === "number" && Number.isFinite(tasa) && tasa > 0) return toVes(usd, tasa);
  if (storedBs != null && Number.isFinite(Number(storedBs))) return Number(storedBs);
  return null;
}
