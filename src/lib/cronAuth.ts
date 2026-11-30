import { createHash, timingSafeEqual } from "node:crypto";

/** Cron endpoint auth — constant-time comparison, testable without Astro Request. */
export function authorizeCron(
  secret: string | undefined,
  authorizationHeader: string | null,
): { ok: true } | { ok: false; status: 401 | 503; error: string } {
  if (!secret) {
    return { ok: false, status: 503, error: "CRON_SECRET no configurado" };
  }
  const provided = authorizationHeader ?? "";
  const expected = `Bearer ${secret}`;
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  if (!timingSafeEqual(a, b)) {
    return { ok: false, status: 401, error: "No autorizado" };
  }
  return { ok: true };
}
