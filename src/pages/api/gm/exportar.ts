import type { APIRoute } from "astro";
import { z } from "zod";
import { authorizePermission } from "../../../lib/staffAuth";
import { createServiceClient } from "../../../lib/supabase/client";
import { checkRateLimitDurable } from "../../../lib/ratelimit";
import { cursorExportacionSchema, exportacionQuerySchema } from "../../../lib/exportarDatos";
import { jsonSuscripcion as json } from "../../../lib/suscripcionServer";
import { respuestaErrorOperacion } from "../../../lib/operaciones";
import { logError } from "../../../lib/observability";

async function acceso(request: Request) {
  const auth = await authorizePermission(request, "suscripcion.ver");
  if (!auth.ok) return { response: json({ ok: false, error: auth.error, code: auth.code }, auth.status) };
  const db = createServiceClient();
  if (!db) return { response: json({ ok: false, error: "Backend no configurado" }, 503) };
  return { auth, db };
}

/** Inicia y audita una exportación. Disponible también con la suscripción suspendida o cancelada. */
export const POST: APIRoute = async ({ request }) => {
  try {
    const a = await acceso(request);
    if (a.response) return a.response;
    if (!(await checkRateLimitDurable(`exportar:${a.auth.userId}`, 10, 60_000))) {
      return json({ ok: false, error: "Demasiadas exportaciones. Probá en un minuto." }, 429);
    }
    const { data: tablas, error } = await a.db.rpc("saas_exportar_tablas", {});
    if (error) return respuestaErrorOperacion(error, "No pudimos preparar la exportación", 502);
    const audit = await a.db.rpc("saas_registrar_exportacion", {
      p_actor: a.auth.userId,
      p_detalle: { formato: "json" },
    });
    if (audit.error) return respuestaErrorOperacion(audit.error, "No pudimos registrar la exportación", 502);
    return json({ ok: true, tablas });
  } catch (error) {
    logError("api.gm.exportar.post", error);
    return json({ ok: false, error: "No pudimos preparar la exportación" }, 500);
  }
};

export const GET: APIRoute = async ({ request }) => {
  try {
    const a = await acceso(request);
    if (a.response) return a.response;
    const url = new URL(request.url);

    if (url.searchParams.get("archivos") === "1") {
      const cursor = url.searchParams.get("cursor");
      const parsed = z.uuid().nullable().safeParse(cursor);
      if (!parsed.success) return json({ ok: false, error: "Cursor de exportación inválido" }, 400);
      const { data, error } = await a.db.rpc("saas_exportar_archivos", {
        p_cursor: parsed.data,
        p_limite: 500,
      });
      if (error) return respuestaErrorOperacion(error, "No pudimos exportar los archivos", 502);
      return json({ ok: true, ...(data as Record<string, unknown>) });
    }

    const parsed = exportacionQuerySchema.safeParse({
      tabla: url.searchParams.get("tabla"),
      cursor: url.searchParams.get("cursor") ?? undefined,
    });
    if (!parsed.success) return json({ ok: false, error: "Solicitud de exportación inválida" }, 400);

    let cursor: z.infer<typeof cursorExportacionSchema> | null = null;
    if (parsed.data.cursor) {
      try {
        const c = cursorExportacionSchema.safeParse(JSON.parse(parsed.data.cursor));
        if (!c.success) return json({ ok: false, error: "Cursor de exportación inválido" }, 400);
        cursor = c.data;
      } catch {
        return json({ ok: false, error: "Cursor de exportación inválido" }, 400);
      }
    }

    const { data, error } = await a.db.rpc("saas_exportar_pagina", {
      p_tabla: parsed.data.tabla,
      p_cursor: cursor,
      p_limite: 500,
    });
    if (error) return respuestaErrorOperacion(error, "No pudimos exportar los datos", 502);
    return json({ ok: true, ...(data as Record<string, unknown>) });
  } catch (error) {
    logError("api.gm.exportar.get", error);
    return json({ ok: false, error: "No pudimos exportar los datos" }, 500);
  }
};
