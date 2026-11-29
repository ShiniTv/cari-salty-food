import type { APIRoute } from "astro";
import { getUsdVesRate, getUsdtVesRate } from "../../lib/rates";

/**
 * Public: current official USD/VES rate (BCV) + USDT/VES rate for the client.
 * Stale-while-revalidate: refreshes when stale and falls back to the last known value.
 */
export const GET: APIRoute = async () => {
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  };
  const [rate, usdt] = await Promise.all([getUsdVesRate(), getUsdtVesRate()]);
  if (!rate) {
    return new Response(JSON.stringify({ ok: false, error: "Tasa no disponible" }), {
      status: 503,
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
      usdt: usdt
        ? { tasa: usdt.tasa, fecha: usdt.fecha, fuente: usdt.fuente, stale: usdt.stale === true }
        : null,
    }),
    { status: 200, headers },
  );
};
