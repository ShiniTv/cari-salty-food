import type { APIRoute } from "astro";
import { createServiceClient } from "../../../../lib/supabase/client";
import { authorizePermission } from "../../../../lib/staffAuth";
import {
  caracasToday,
  periodoRangeCaracas,
  resumenContableFromSql,
  resumenQuerySchema,
} from "../../../../lib/contabilidad";
import { esFechaValida } from "../../../../lib/reportes";
import { logError } from "../../../../lib/observability";

const HEADERS = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

export const GET: APIRoute = async ({ request, url }) => {
  try {
    const auth = await authorizePermission(request, "contabilidad.ver");
    if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

    const parsed = resumenQuerySchema.safeParse({
      vista: url.searchParams.get("vista") ?? undefined,
      fecha: url.searchParams.get("fecha") ?? undefined,
    });
    if (!parsed.success) {
      return json({ ok: false, error: parsed.error.issues[0]?.message || "Parámetros inválidos" }, 400);
    }

    const fecha = parsed.data.fecha ?? caracasToday();
    if (!esFechaValida(fecha)) {
      return json({ ok: false, error: "Fecha inválida (usa YYYY-MM-DD)" }, 400);
    }

    const supabase = createServiceClient();
    if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

    const periodo = periodoRangeCaracas(parsed.data.vista, fecha);
    const { data, error } = await supabase.rpc("reporte_contabilidad", {
      p_desde: periodo.startDate,
      p_hasta: periodo.endDate,
    });

    if (error) {
      logError("api.gm.contabilidad.resumen.get", error, { userId: auth.userId });
      return json({ ok: false, error: "No pudimos armar el resumen" }, 500);
    }

    const resumen = resumenContableFromSql(periodo, data);
    return json({ ok: true, resumen });
  } catch (err) {
    logError("api.gm.contabilidad.resumen.get", err);
    return json({ ok: false, error: "Error interno" }, 500);
  }
};
