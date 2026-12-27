export const MFA_REQUIRED_ERROR = "Se requiere verificación en dos pasos para administradores.";

/** Decodes JWT claims. The caller must first verify the token with Supabase Auth. */
export function decodeJwtClaims(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3 || !parts[1]) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function hasAal2(token: string | null | undefined, userId: string, now = Date.now()): boolean {
  if (!token) return false;
  const claims = decodeJwtClaims(token);
  if (!claims || claims.sub !== userId || claims.aal !== "aal2") return false;
  return typeof claims.exp === "number" && claims.exp * 1000 > now;
}
