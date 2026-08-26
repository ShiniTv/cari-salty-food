/** Client-side helpers for the staff login screen. RLS remains the real gate. */

export const STAFF_AUTH_GENERIC =
  "No pudimos entrar. Revisá el correo y la contraseña.";

export const STAFF_AUTH_LOCKED =
  "Demasiados intentos seguidos. Esperá un momento e intentá de nuevo.";

export const STAFF_FAIL_LIMIT = 5;
export const STAFF_LOCK_MS = 20_000;

export function normalizeStaffEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function nextStaffFailState(
  fails: number,
  now = Date.now(),
): { fails: number; lockedUntil: number } {
  const nextFails = fails + 1;
  if (nextFails >= STAFF_FAIL_LIMIT) {
    return { fails: 0, lockedUntil: now + STAFF_LOCK_MS };
  }
  return { fails: nextFails, lockedUntil: 0 };
}

/**
 * Map Supabase Auth errors to a single Spanish line.
 * Never echo the provider message: it can confirm whether an email exists.
 */
export function staffAuthMessage(error: { message?: string; status?: number } | null | undefined): string {
  const raw = (error?.message || "").toLowerCase();
  if (raw.includes("too many") || raw.includes("rate limit") || error?.status === 429) {
    return STAFF_AUTH_LOCKED;
  }
  if (raw.includes("failed to fetch") || raw.includes("networkerror") || raw.includes("network request failed")) {
    return "Sin conexión. Revisá la red e intentá de nuevo.";
  }
  return STAFF_AUTH_GENERIC;
}
