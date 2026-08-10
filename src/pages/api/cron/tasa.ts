import type { APIRoute } from "astro";
import { getUsdVesRate } from "../../../lib/rates";

/**
 * Vercel Cron: force-refresh the official BCV rate daily.
 * Vercel sends `Authorization: Bearer <CRON_SECRET>` when CRON_SECRET is set.
 * Without a secret the endpoint still works but is rate-limited to avoid abuse.
 */
export const GET: APIRoute = async ({ request }) => {
  const secret = import.meta.env.CRON_SECRET as string | undefined;
  const auth = request.headers.get("authorization") || "";
  if (secret && auth !== `Bearer ${secret}`) {
    return new Response(JSON.stringify({ ok: false, error: "No autorizado" }), { status: 401 });
  }

  const rate = await getUsdVesRate({ force: true });
  if (!rate) {
    return new Response(JSON.stringify({ ok: false, error: "No se pudo refrescar la tasa" }), {
      status: 502,
    });
  }
  return new Response(
    JSON.stringify({ ok: true, tasa: rate.tasa, fecha: rate.fecha, fuente: rate.fuente }),
    { status: 200 },
  );
};
