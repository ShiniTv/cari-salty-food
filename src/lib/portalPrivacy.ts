/** Shared helpers for pedido portal responses (testable without Astro). */

/** Accepts order codes with a 2–6 character prefix. New codes use 6 characters; older 4-character codes remain valid. */
const CODIGO_RE = /^[A-Z0-9]{2,6}-[A-Z0-9]{4,6}$/;

export function maskPhoneLike(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 4) return "***";
  return `***${digits.slice(-4)}`;
}

/** Invalid format and missing both map to the same 404 shape (anti-enumeration). */
export function unifyNotFound(codigo: string): { status: 404; error: string } {
  void codigo;
  void CODIGO_RE;
  return { status: 404, error: "Pedido no encontrado" };
}

export function isValidPedidoCodigo(codigo: string): boolean {
  return CODIGO_RE.test(codigo);
}
