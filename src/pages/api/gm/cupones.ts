import type { APIRoute } from "astro";
import { z } from "zod";
import { createServiceClient, type Database } from "../../../lib/supabase/client";
import { authorizePermission } from "../../../lib/staffAuth";
import { cuponCreateSchema, cuponUpdateSchema } from "../../../lib/cupones";
import { logError } from "../../../lib/observability";

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

export const GET: APIRoute = async ({ request }) => {
  const auth = await authorizePermission(request, "promos.editar");
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  const { data, error } = await supabase
    .from("cupones")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(200);

  if (error) {
    logError("gm.cupones.get", error);
    return json({ ok: false, error: "No se pudieron cargar los cupones" }, 500);
  }

  return json({ ok: true, cupones: data ?? [] });
};

export const POST: APIRoute = async ({ request }) => {
  const auth = await authorizePermission(request, "promos.editar");
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  const raw = await request.json().catch(() => null);
  const parsed = cuponCreateSchema.safeParse(raw);
  if (!parsed.success) {
    return json({ ok: false, error: parsed.error.issues[0]?.message || "Datos inválidos" }, 400);
  }

  const { data, error } = await supabase
    .from("cupones")
    .insert({
      ...(parsed.data.id ? { id: parsed.data.id } : {}),
      ...(parsed.data.usos_actuales != null ? { usos_actuales: parsed.data.usos_actuales } : {}),
      codigo: parsed.data.codigo,
      descripcion: parsed.data.descripcion ?? null,
      tipo: parsed.data.tipo,
      valor: parsed.data.valor,
      minimo_usd: parsed.data.minimo_usd,
      max_usos: parsed.data.max_usos ?? null,
      activo: parsed.data.activo,
      starts_at: parsed.data.starts_at || null,
      ends_at: parsed.data.ends_at || null,
    })
    .select("*")
    .single();

  if (error) {
    if (error.code === "23505") {
      return json({ ok: false, error: `Ya existe un cupón con el código ${parsed.data.codigo}` }, 409);
    }
    logError("gm.cupones.post", error);
    return json({ ok: false, error: "No se pudo crear el cupón" }, 500);
  }

  return json({ ok: true, cupon: data }, 201);
};

export const PATCH: APIRoute = async ({ request }) => {
  const auth = await authorizePermission(request, "promos.editar");
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  const raw = await request.json().catch(() => null);
  const parsed = cuponUpdateSchema.safeParse(raw);
  if (!parsed.success) {
    return json({ ok: false, error: parsed.error.issues[0]?.message || "Datos inválidos" }, 400);
  }

  const { id, ...rest } = parsed.data;
  const patch: Database["public"]["Tables"]["cupones"]["Update"] = {};
  if (rest.codigo !== undefined) patch.codigo = rest.codigo;
  if (rest.descripcion !== undefined) patch.descripcion = rest.descripcion;
  if (rest.tipo !== undefined) patch.tipo = rest.tipo;
  if (rest.valor !== undefined) patch.valor = rest.valor;
  if (rest.minimo_usd !== undefined) patch.minimo_usd = rest.minimo_usd;
  if (rest.max_usos !== undefined) patch.max_usos = rest.max_usos;
  if (rest.activo !== undefined) patch.activo = rest.activo;
  if (rest.starts_at !== undefined) patch.starts_at = rest.starts_at;
  if (rest.ends_at !== undefined) patch.ends_at = rest.ends_at;

  const { data, error } = await supabase
    .from("cupones")
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();

  if (error) {
    if (error.code === "23505") {
      return json({ ok: false, error: "Ya existe otro cupón con ese código" }, 409);
    }
    logError("gm.cupones.patch", error);
    return json({ ok: false, error: "No se pudo actualizar el cupón" }, 500);
  }

  return json({ ok: true, cupon: data });
};

const deleteSchema = z.object({ id: z.uuid() });

export const DELETE: APIRoute = async ({ request }) => {
  const auth = await authorizePermission(request, "promos.editar");
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  const raw = await request.json().catch(() => null);
  const parsed = deleteSchema.safeParse(raw);
  if (!parsed.success) return json({ ok: false, error: "ID inválido" }, 400);

  const { error } = await supabase.from("cupones").delete().eq("id", parsed.data.id);
  if (error) {
    logError("gm.cupones.delete", error);
    return json({ ok: false, error: "No se pudo eliminar el cupón" }, 500);
  }

  return json({ ok: true });
};
