import type { APIRoute } from "astro";
import { getUsdVesRate, getUsdtVesRate } from "../../../lib/rates";
import { flushAlerts, logError } from "../../../lib/observability";
import { authorizeCron } from "../../../lib/cronAuth";

/**
 * Vercel Cron: force-refresh the official BCV rate and the USDT/VES rate.
 * Requires CRON_SECRET — Vercel sends `Authorization: Bearer <CRON_SECRET>`.
 * Without the secret configured, the endpoint refuses all requests (503).
 */
export const GET: APIRoute = async ({ request }) => {
  const headers = { "Content-Type": "application/json" };

  try {
    const secret =
      (import.meta.env.CRON_SECRET as string | undefined) ||
      (typeof process !== "undefined" ? process.env.CRON_SECRET : undefined);

    const auth = authorizeCron(secret, request.headers.get("authorization"));
    if (!auth.ok) {
      return new Response(JSON.stringify({ ok: false, error: auth.error }), {
        status: auth.status,
        headers,
      });
    }

    const [rate, usdt] = await Promise.all([
      getUsdVesRate({ force: true }),
      getUsdtVesRate({ force: true }),
    ]);
    await flushAlerts();
    if (!rate) {
      return new Response(JSON.stringify({ ok: false, error: "No se pudo refrescar la tasa" }), {
        status: 502,
        headers,
      });
    }
    return new Response(
      JSON.stringify({
        ok: true,
        tasa: rate.tasa,
        fecha: rate.fecha,
        fuente: rate.fuente,
        stale: rate.stale === true,
        usdt: usdt ? { tasa: usdt.tasa, fecha: usdt.fecha, fuente: usdt.fuente } : null,
      }),
      { status: 200, headers },
    );
  } catch (err) {
    logError("api.cron.tasa", err);
    return new Response(JSON.stringify({ ok: false, error: "Error interno" }), {
      status: 500,
      headers,
    });
  }
};
