import type { APIRoute } from "astro";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { authorizePermission } from "../../../lib/staffAuth";
import { createServiceClient } from "../../../lib/supabase/client";
import { jsonSuscripcion as json } from "../../../lib/suscripcionServer";
import { respuestaErrorOperacion } from "../../../lib/operaciones";
import { checkRateLimitDurable } from "../../../lib/ratelimit";
import { logError } from "../../../lib/observability";

const schema = z.discriminatedUnion("accion", [
  z.object({
    accion: z.literal("otorgar"),
    agente: z.string().trim().min(1).max(120),
    motivo: z.string().trim().min(1).max(500),
    alcance: z.enum(["diagnostico", "pedidos"]),
    minutos: z.number().int().min(5).max(1440),
  }).strict(),
  z.object({ accion: z.literal("revocar"), id: z.uuid() }).strict(),
]);

export const GET: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizePermission(request, "suscripcion.ver");
    if (!auth.ok) return json({ ok: false, error: auth.error, code: auth.code }, auth.status);
    const db = createServiceClient();
    if (!db) return json({ ok: false, error: "Backend no configurado" }, 503);
    const { data, error } = await db.rpc("saas_soporte_administrar", {
      p_accion: "listar", p_datos: {}, p_actor: auth.userId,
    });
    if (error) return respuestaErrorOperacion(error, "No pudimos cargar los accesos de soporte", 502);
    return json({ ok: true, accesos: data ?? [] });
  } catch (error) {
    logError("api.gm.soporte.get", error);
    return json({ ok: false, error: "No pudimos cargar los accesos de soporte" }, 500);
  }
};

export const POST: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizePermission(request, "suscripcion.ver");
    if (!auth.ok) return json({ ok: false, error: auth.error, code: auth.code }, auth.status);
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return json({ ok: false, error: parsed.error.issues[0]?.message || "Datos inválidos" }, 400);
    if (!(await checkRateLimitDurable(`soporte-gm:${auth.userId}`, 30, 60_000))) {
      return json({ ok: false, error: "Demasiadas solicitudes. Probá en un minuto." }, 429);
    }
    const db = createServiceClient();
    if (!db) return json({ ok: false, error: "Backend no configurado" }, 503);

    if (parsed.data.accion === "revocar") {
      const { data, error } = await db.rpc("saas_soporte_administrar", {
        p_accion: "revocar", p_datos: { id: parsed.data.id }, p_actor: auth.userId,
      });
      if (error) return respuestaErrorOperacion(error, "No pudimos revocar el acceso", 502);
      return json({ ok: true, acceso: data });
    }

    const token = `sp_${randomBytes(32).toString("hex")}`;
    const { agente, motivo, alcance, minutos } = parsed.data;
    const { data, error } = await db.rpc("saas_soporte_administrar", {
      p_accion: "otorgar",
      p_datos: {
        agente, motivo, alcance, minutos,
        token_hash: createHash("sha256").update(token).digest("hex"),
      },
      p_actor: auth.userId,
    });
    if (error) return respuestaErrorOperacion(error, "No pudimos otorgar el acceso", 502);
    return json({ ok: true, acceso: data, token }, 201);
  } catch (error) {
    logError("api.gm.soporte.post", error);
    return json({ ok: false, error: "No pudimos actualizar el acceso de soporte" }, 500);
  }
};
