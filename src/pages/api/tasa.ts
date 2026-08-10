import type { APIRoute } from "astro";
import { getUsdVesRate } from "../../lib/rates";

/**
 * Public: current official USD/VES rate (BCV) for the client (cart, etc.).
 * Stale-while-revalidate: refreshes from BCV when the stored rate is not
 * from today; falls back to the last known value without failing.
 */
export const GET: APIRoute = async () => {
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  };
  const rate = await getUsdVesRate();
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
    }),
    { status: 200, headers },
  );
};
