import type { APIRoute } from "astro";
import { z } from "zod";
import { authorizePermission } from "../../../lib/staffAuth";
import { createServiceClient } from "../../../lib/supabase/client";
import { insumoSchema } from "../../../lib/foodCost";
import { logError } from "../../../lib/observability";

export const prerender = false;

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

const updateInsumoSchema = insumoSchema.partial().extend({
  id: z.uuid("ID inválido."),
  activo: z.boolean().optional(),
});

const deleteInsumoSchema = z.object({
  id: z.uuid("ID inválido."),
});

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

function isMissingRelation(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return err.code === "42P01" || err.code === "PGRST205" || /insumos|receta_items/i.test(err.message ?? "");
}

export const GET: APIRoute = async ({ request }) => {
  const auth = await authorizePermission(request, "inventario.editar");
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  const db = supabase as any;
  const { data, error } = await db
    .from("insumos")
    .select("id, nombre, unidad, costo_unitario_usd, stock_actual, stock_minimo, activo, updated_at, created_at")
    .order("activo", { ascending: false })
    .order("nombre", { ascending: true })
    .limit(500);

  if (isMissingRelation(error)) {
    return json({ ok: true, migrated: false, insumos: [] });
  }
  if (error) {
    logError("api.gm.insumos.get", error, { userId: auth.userId });
    return json({ ok: false, error: "No pudimos cargar los insumos." }, 500);
  }

  return json({ ok: true, migrated: true, insumos: data ?? [] });
};

export const POST: APIRoute = async ({ request }) => {
  const auth = await authorizePermission(request, "inventario.editar");
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const raw = await request.json().catch(() => null);
  const parsed = insumoSchema.safeParse(raw);
  if (!parsed.success) {
    return json({ ok: false, error: parsed.error.issues[0]?.message || "Datos inválidos" }, 400);
  }

  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  const db = supabase as any;
  const { data, error } = await db
    .from("insumos")
    .insert({
      nombre: parsed.data.nombre,
      unidad: parsed.data.unidad,
      costo_unitario_usd: parsed.data.costo_unitario_usd,
      stock_actual: parsed.data.stock_actual,
      stock_minimo: parsed.data.stock_minimo,
      activo: true,
      updated_at: new Date().toISOString(),
    })
    .select("id, nombre, unidad, costo_unitario_usd, stock_actual, stock_minimo, activo, updated_at, created_at")
    .single();

  if (isMissingRelation(error)) {
    return json({ ok: false, error: "Aplicá la migración 52.0 (recetas_insumos) para crear insumos." }, 503);
  }
  if (error) {
    logError("api.gm.insumos.post", error, { userId: auth.userId });
    return json({ ok: false, error: "No pudimos crear el insumo." }, 500);
  }

  return json({ ok: true, insumo: data }, 201);
};

export const PATCH: APIRoute = async ({ request }) => {
  const auth = await authorizePermission(request, "inventario.editar");
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const raw = await request.json().catch(() => null);
  const parsed = updateInsumoSchema.safeParse(raw);
  if (!parsed.success) {
    return json({ ok: false, error: parsed.error.issues[0]?.message || "Datos inválidos" }, 400);
  }

  const { id, ...fields } = parsed.data;
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (fields.nombre !== undefined) patch.nombre = fields.nombre;
  if (fields.unidad !== undefined) patch.unidad = fields.unidad;
  if (fields.costo_unitario_usd !== undefined) patch.costo_unitario_usd = fields.costo_unitario_usd;
  if (fields.stock_actual !== undefined) patch.stock_actual = fields.stock_actual;
  if (fields.stock_minimo !== undefined) patch.stock_minimo = fields.stock_minimo;
  if (fields.activo !== undefined) patch.activo = fields.activo;

  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  const db = supabase as any;
  const { data, error } = await db
    .from("insumos")
    .update(patch)
    .eq("id", id)
    .select("id, nombre, unidad, costo_unitario_usd, stock_actual, stock_minimo, activo, updated_at, created_at")
    .maybeSingle();

  if (isMissingRelation(error)) {
    return json({ ok: false, error: "Aplicá la migración 52.0 (recetas_insumos) para editar insumos." }, 503);
  }
  if (error) {
    logError("api.gm.insumos.patch", error, { userId: auth.userId });
    return json({ ok: false, error: "No pudimos actualizar el insumo." }, 500);
  }
  if (!data) return json({ ok: false, error: "Insumo no encontrado." }, 404);

  return json({ ok: true, insumo: data });
};

export const DELETE: APIRoute = async ({ request }) => {
  const auth = await authorizePermission(request, "inventario.editar");
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const raw = await request.json().catch(() => null);
  const parsed = deleteInsumoSchema.safeParse(raw);
  if (!parsed.success) {
    return json({ ok: false, error: parsed.error.issues[0]?.message || "ID inválido" }, 400);
  }

  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  const db = supabase as any;
  const { error } = await db.from("insumos").delete().eq("id", parsed.data.id);
  if (isMissingRelation(error)) {
    return json({ ok: false, error: "Aplicá la migración 52.0 (recetas_insumos)." }, 503);
  }
  if (error) {
    if (error.code === "23503") {
      return json(
        { ok: false, error: "Este insumo está usado en una receta. Quitalo de la receta o desactivalo." },
        409,
      );
    }
    logError("api.gm.insumos.delete", error, { userId: auth.userId });
    return json({ ok: false, error: "No pudimos eliminar el insumo." }, 500);
  }

  return json({ ok: true });
};
