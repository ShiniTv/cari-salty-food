/** Digits only, with Venezuelan 58… and 0… collapsed onto the local form. */
export function normalizeTelefono(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("0058") && digits.length === 14) digits = digits.slice(2);
  if (digits.startsWith("58") && digits.length === 12) digits = `0${digits.slice(2)}`;
  if (digits.length === 10 && /^[24]\d{9}$/.test(digits)) digits = `0${digits}`;
  if (digits.length < 7 || digits.length > 20) return null;
  return digits;
}

/** Local form plus the 58… spelling that older fichas may still store. */
export function telefonoVariantes(raw: string | null | undefined): string[] {
  const canonical = normalizeTelefono(raw);
  if (!canonical) return [];
  if (canonical.startsWith("0") && canonical.length === 11) return [canonical, `58${canonical.slice(1)}`];
  return [canonical];
}

export function mismoTelefono(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = normalizeTelefono(a);
  const right = normalizeTelefono(b);
  return Boolean(left && right && left === right);
}

/** Digits for wa.me / tel:. Null when the phone cannot be normalized. */
export function telefonoWhatsApp(raw: string | null | undefined): string | null {
  const local = normalizeTelefono(raw);
  if (!local) return null;
  if (/^0\d{10}$/.test(local)) return `58${local.slice(1)}`;
  return local;
}

export function pareceTelefono(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(trimmed)) return false;
  return trimmed.replace(/\D/g, "").length >= 7;
}
