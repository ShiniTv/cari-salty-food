import type { APIRoute } from "astro";
import { z } from "zod";
import { authorizePermission } from "../../../lib/staffAuth";
import {
  getUsdVesRate,
  getUsdtVesRate,
  resetUsdtRateToAuto,
  setManualUsdtRate,
} from "../../../lib/rates";
import { logError } from "../../../lib/observability";

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

const postSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("manual"),
    tasa: z.number().positive("La tasa debe ser mayor a 0").max(1_000_000),
  }),
  z.object({ mode: z.literal("auto") }),
  z.object({ mode: z.literal("refresh") }),
]);

/** GM-only control for BCV and USDT/VES rates (manual override or force refresh). */
export const GET: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizePermission(request, "metodos_pago.editar");
    if (!auth.ok) return json(auth.status, { ok: false, error: auth.error });

    const [bcv, usdt] = await Promise.all([getUsdVesRate(), getUsdtVesRate()]);
    return json(200, { ok: true, bcv, usdt });
  } catch (err) {
    logError("api.gm.tasa_usdt.get", err);
    return json(500, { ok: false, error: "No pudimos leer las tasas" });
  }
};

export const POST: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizePermission(request, "metodos_pago.editar");
    if (!auth.ok) return json(auth.status, { ok: false, error: auth.error });

    const parsed = postSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return json(400, { ok: false, error: parsed.error.issues[0]?.message || "Datos inválidos" });
    }

    if (parsed.data.mode === "manual") {
      const usdt = await setManualUsdtRate(parsed.data.tasa);
      if (!usdt) return json(503, { ok: false, error: "No pudimos guardar la tasa manual" });
      const bcv = await getUsdVesRate();
      return json(200, { ok: true, bcv, usdt });
    }

    if (parsed.data.mode === "auto") {
      const [bcv, usdt] = await Promise.all([getUsdVesRate(), resetUsdtRateToAuto()]);
      if (!usdt) {
        return json(502, { ok: false, error: "No pudimos consultar la tasa USDT automática ahora" });
      }
      return json(200, { ok: true, bcv, usdt });
    }

    const [bcv, usdt] = await Promise.all([
      getUsdVesRate({ force: true }),
      getUsdtVesRate({ force: true }),
    ]);
    return json(200, { ok: true, bcv, usdt });
  } catch (err) {
    logError("api.gm.tasa_usdt.post", err);
    return json(500, { ok: false, error: "Error actualizando las tasas" });
  }
};
