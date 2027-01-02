import type { APIRoute } from "astro";
import { authorizePermission } from "../../../../lib/staffAuth";
import { createServiceClient } from "../../../../lib/supabase/client";
import { periodoContableSchema } from "../../../../lib/contabilidad";
import { logError } from "../../../../lib/observability";

export const prerender = false;

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

export const GET: APIRoute = async ({ request }) => {
  const auth = await authorizePermission(request, "contabilidad.ver");
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  const db = supabase as any;
  const { data, error } = await db
    .from("periodos_contables")
    .select("periodo, estado, cerrado_at, cerrado_por, notas, updated_at")
    .order("periodo", { ascending: false })
    .limit(60);

  if (error) {
    logError("api.gm.contabilidad.periodos.get", error, { userId: auth.userId });
    return json({ ok: false, error: "No pudimos cargar los períodos contables." }, 500);
  }

  return json({ ok: true, periodos: data ?? [] });
};

export const POST: APIRoute = async ({ request }) => {
  const auth = await authorizePermission(request, "contabilidad.editar");
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const raw = await request.json().catch(() => null);
  const parsed = periodoContableSchema.safeParse(raw);
  if (!parsed.success) {
    return json({ ok: false, error: parsed.error.issues[0]?.message || "Datos inválidos" }, 400);
  }

  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  const db = supabase as any;
  const now = new Date().toISOString();
  const payload = {
    periodo: parsed.data.periodo,
    estado: parsed.data.estado,
    cerrado_at: parsed.data.estado === "cerrado" ? now : null,
    cerrado_por: parsed.data.estado === "cerrado" ? auth.userId : null,
    notas: parsed.data.notas || null,
    updated_at: now,
  };

  const { data, error } = await db
    .from("periodos_contables")
    .upsert(payload, { onConflict: "periodo" })
    .select("periodo, estado, cerrado_at, cerrado_por, notas, updated_at")
    .single();

  if (error) {
    logError("api.gm.contabilidad.periodos.post", error, { userId: auth.userId });
    return json({ ok: false, error: "No pudimos guardar el estado del período." }, 500);
  }

  return json({ ok: true, periodo: data });
};
