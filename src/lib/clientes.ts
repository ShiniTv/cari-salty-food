/** Digits only, so "0424 111 2233" and "04241112233" land on the same ficha. */
export function normalizeTelefono(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 20) return null;
  return digits;
}
