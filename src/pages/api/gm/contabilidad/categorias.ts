import type { APIRoute } from "astro";
import { z } from "zod";
import { authorizePermission } from "../../../../lib/staffAuth";
import { createServiceClient } from "../../../../lib/supabase/client";
import { logError } from "../../../../lib/observability";

export const prerender = false;

const HEADERS = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: HEADERS });

function slugifyCategoria(nombre: string): string {
  return nombre
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
}

const createCategoriaSchema = z.object({
  nombre: z.string().trim().min(2, "Indicá el nombre de la categoría.").max(60),
  orden: z.number().int().min(0).max(999).optional(),
});

const updateCategoriaSchema = z.object({
  id: z.string().trim().min(1).max(60),
  nombre: z.string().trim().min(2).max(60).optional(),
  orden: z.number().int().min(0).max(999).optional(),
  activa: z.boolean().optional(),
});

export const GET: APIRoute = async ({ request }) => {
  const auth = await authorizePermission(request, "contabilidad.ver");
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  const { data, error } = await supabase
    .from("categorias_gasto")
    .select("id, nombre, orden, activa")
    .order("orden", { ascending: true })
    .order("nombre", { ascending: true });

  if (error) {
    logError("api.gm.contabilidad.categorias.get", error, { userId: auth.userId });
    return json({ ok: false, error: "No pudimos cargar las categorías." }, 500);
  }
  return json({ ok: true, categorias: data ?? [] });
};

export const POST: APIRoute = async ({ request }) => {
  const auth = await authorizePermission(request, "contabilidad.editar");
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const parsed = createCategoriaSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return json({ ok: false, error: parsed.error.issues[0]?.message || "Datos inválidos" }, 400);
  }

  const id = slugifyCategoria(parsed.data.nombre);
  if (!id) return json({ ok: false, error: "Nombre de categoría inválido." }, 400);

  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  const { data, error } = await supabase
    .from("categorias_gasto")
    .insert({
      id,
      nombre: parsed.data.nombre,
      orden: parsed.data.orden ?? 100,
      activa: true,
    })
    .select("id, nombre, orden, activa")
    .single();

  if (error) {
    if (error.code === "23505") {
      return json({ ok: false, error: "Ya existe una categoría con ese nombre." }, 409);
    }
    logError("api.gm.contabilidad.categorias.post", error, { userId: auth.userId });
    return json({ ok: false, error: "No pudimos crear la categoría." }, 500);
  }

  return json({ ok: true, categoria: data }, 201);
};

export const PATCH: APIRoute = async ({ request }) => {
  const auth = await authorizePermission(request, "contabilidad.editar");
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const parsed = updateCategoriaSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return json({ ok: false, error: parsed.error.issues[0]?.message || "Datos inválidos" }, 400);
  }

  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  const patch: { nombre?: string; orden?: number; activa?: boolean } = {};
  if (parsed.data.nombre !== undefined) patch.nombre = parsed.data.nombre;
  if (parsed.data.orden !== undefined) patch.orden = parsed.data.orden;
  if (parsed.data.activa !== undefined) patch.activa = parsed.data.activa;

  const { data, error } = await supabase
    .from("categorias_gasto")
    .update(patch)
    .eq("id", parsed.data.id)
    .select("id, nombre, orden, activa")
    .single();

  if (error) {
    logError("api.gm.contabilidad.categorias.patch", error, { userId: auth.userId, id: parsed.data.id });
    return json({ ok: false, error: "No pudimos actualizar la categoría." }, 500);
  }
  return json({ ok: true, categoria: data });
};
