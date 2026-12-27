import type { APIRoute } from "astro";
import { getHealth } from "../../lib/health";
import { authorizeCron } from "../../lib/cronAuth";
import { authorizeStaff } from "../../lib/staffAuth";
import {
  flushAlerts,
  getErrorSummary,
  getLatencyMetrics,
} from "../../lib/observability";

const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };

/** Public liveness/readiness summary. Detailed metrics require cron or GM authorization. */
export const GET: APIRoute = async ({ request, url }) => {
  const detailed = url.searchParams.get("details") === "1";
  if (detailed) {
    const secret = process.env.CRON_SECRET || (import.meta.env.CRON_SECRET as string | undefined);
    const cron = authorizeCron(secret, request.headers.get("authorization"));
    if (!cron.ok) {
      const staff = await authorizeStaff(request, ["gm"]);
      if (!staff.ok) {
        return new Response(JSON.stringify({ ok: false, error: staff.error }), {
          status: staff.status,
          headers,
        });
      }
    }
  }

  const health = await getHealth();
  await flushAlerts();
  return new Response(
    JSON.stringify(
      detailed
        ? {
            ok: health.ok,
            status: health.ok ? "ok" : "unavailable",
            checks: health.checks,
            latency: getLatencyMetrics(),
            errors: getErrorSummary(),
          }
        : { ok: health.ok, status: health.ok ? "ok" : "unavailable" },
    ),
    { status: health.ok ? 200 : 503, headers },
  );
};
