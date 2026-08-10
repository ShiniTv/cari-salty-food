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
