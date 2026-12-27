import type { APIRoute } from "astro";
import { authorizeCron } from "../../../lib/cronAuth";
import { getHealth } from "../../../lib/health";
import { flushAlerts } from "../../../lib/observability";

export const GET: APIRoute = async ({ request }) => {
  const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
  const secret = process.env.CRON_SECRET || (import.meta.env.CRON_SECRET as string | undefined);
  const auth = authorizeCron(secret, request.headers.get("authorization"));
  if (!auth.ok) {
    return new Response(JSON.stringify({ ok: false, error: auth.error }), {
      status: auth.status,
      headers,
    });
  }
  const health = await getHealth(true);
  await flushAlerts();
  return new Response(JSON.stringify(health), { status: health.ok ? 200 : 503, headers });
};
