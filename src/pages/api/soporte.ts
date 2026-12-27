import type { APIRoute } from "astro";
import { createHash } from "node:crypto";
import { z } from "zod";
import { bearerToken } from "../../lib/staffAuth";
import { createServiceClient } from "../../lib/supabase/client";
import { jsonSuscripcion as json } from "../../lib/suscripcionServer";
import { checkRateLimitDurable } from "../../lib/ratelimit";
import { getClientIp } from "../../lib/orders";
import { logError } from "../../lib/observability";

const querySchema = z.object({ recurso: z.enum(["diagnostico", "pedidos"]) });

/** Lectura temporal de soporte. La base verifica el vencimiento y audita cada consulta. */
export const GET: APIRoute = async ({ request }) => {
  try {
    if (!(await checkRateLimitDurable(`soporte:${getClientIp(request)}`, 60, 60_000))) {
      return json({ ok: false, error: "Demasiadas solicitudes. Probá en un minuto." }, 429);
    }
    const token = bearerToken(request);
    if (!token || !/^sp_[0-9a-f]{64}$/.test(token)) {
      return json({ ok: false, error: "Acceso de soporte inválido o vencido" }, 401);
    }
    const parsed = querySchema.safeParse({
      recurso: new URL(request.url).searchParams.get("recurso") ?? "diagnostico",
    });
    if (!parsed.success) return json({ ok: false, error: "Consulta inválida" }, 400);

    const db = createServiceClient();
    if (!db) return json({ ok: false, error: "Backend no configurado" }, 503);
    const { data, error } = await db.rpc("saas_soporte_leer", {
      p_token_hash: createHash("sha256").update(token).digest("hex"),
      p_recurso: parsed.data.recurso,
    });
    if (error) throw new Error(error.message);
    const result = data as { ok?: boolean; status?: number; expires_at?: string; datos?: unknown } | null;
    if (!result?.ok) {
      const status = result?.status === 403 ? 403 : 401;
      return json({
        ok: false,
        error: status === 403 ? "Este acceso no incluye esa consulta" : "Acceso de soporte inválido o vencido",
      }, status);
    }
    return json({ ok: true, expires_at: result.expires_at, datos: result.datos });
  } catch (error) {
    logError("api.soporte.get", error);
    return json({ ok: false, error: "No pudimos completar la consulta de soporte" }, 500);
  }
};
