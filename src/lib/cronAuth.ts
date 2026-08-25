/** Cron endpoint auth — testable without Astro Request. */

export function authorizeCron(
  secret: string | undefined,
  authorizationHeader: string | null,
): { ok: true } | { ok: false; status: 401 | 503; error: string } {
  if (!secret) {
    return { ok: false, status: 503, error: "CRON_SECRET no configurado" };
  }
  if (authorizationHeader !== `Bearer ${secret}`) {
    return { ok: false, status: 401, error: "No autorizado" };
  }
  return { ok: true };
}
