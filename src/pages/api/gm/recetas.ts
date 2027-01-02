import type { APIRoute } from "astro";
import { z } from "zod";
import { authorizePermission } from "../../../lib/staffAuth";
import { createServiceClient } from "../../../lib/supabase/client";
import { logError } from "../../../lib/observability";

export const prerender = false;

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

const saveRecetaSchema = z.object({
  item_id: z.string().trim().min(1, "Producto inválido.").max(120),
  lineas: z
    .array(
      z.object({
        insumo_id: z.uuid("Insumo inválido."),
        cantidad: z.number().positive("La cantidad debe ser mayor a 0.").max(1_000_000),
      }),
    )
    .max(100),
});

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

function isMissingRelation(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return err.code === "42P01" || err.code === "PGRST205" || /insumos|receta_items/i.test(err.message ?? "");
}

export const GET: APIRoute = async ({ request, url }) => {
  const auth = await authorizePermission(request, "menu.editar");
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  const itemId = url.searchParams.get("item_id");
  const db = supabase as any;
  let query = db
    .from("receta_items")
    .select("id, item_id, insumo_id, cantidad, created_at")
    .order("created_at", { ascending: true });
  if (itemId) query = query.eq("item_id", itemId);

  const { data, error } = await query.limit(2000);
  if (isMissingRelation(error)) {
    return json({ ok: true, migrated: false, receta_items: [] });
  }
  if (error) {
    logError("api.gm.recetas.get", error, { userId: auth.userId });
    return json({ ok: false, error: "No pudimos cargar las recetas." }, 500);
  }

  return json({ ok: true, migrated: true, receta_items: data ?? [] });
};

export const PUT: APIRoute = async ({ request }) => {
  const auth = await authorizePermission(request, "menu.editar");
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const raw = await request.json().catch(() => null);
  const parsed = saveRecetaSchema.safeParse(raw);
  if (!parsed.success) {
    return json({ ok: false, error: parsed.error.issues[0]?.message || "Datos inválidos" }, 400);
  }

  // Deduplicate by insumo_id keeping the sum if repeated
  const qtyByInsumo = new Map<string, number>();
  for (const linea of parsed.data.lineas) {
    const prev = qtyByInsumo.get(linea.insumo_id) ?? 0;
    qtyByInsumo.set(linea.insumo_id, Math.round((prev + linea.cantidad) * 10000) / 10000);
  }

  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  const db = supabase as any;
  const { error: delErr } = await db
    .from("receta_items")
    .delete()
    .eq("item_id", parsed.data.item_id);

  if (isMissingRelation(delErr)) {
    return json({ ok: false, error: "Aplicá la migración 52.0 (recetas_insumos) para guardar recetas." }, 503);
  }
  if (delErr) {
    logError("api.gm.recetas.put.delete", delErr, { userId: auth.userId });
    return json({ ok: false, error: "No pudimos actualizar la receta." }, 500);
  }

  const rows = Array.from(qtyByInsumo.entries()).map(([insumo_id, cantidad]) => ({
    item_id: parsed.data.item_id,
    insumo_id,
    cantidad,
  }));

  if (rows.length > 0) {
    const { error: insErr } = await db.from("receta_items").insert(rows);
    if (insErr) {
      logError("api.gm.recetas.put.insert", insErr, { userId: auth.userId });
      return json({ ok: false, error: "No pudimos guardar los insumos de la receta." }, 500);
    }
  }

  const { data: saved } = await db
    .from("receta_items")
    .select("id, item_id, insumo_id, cantidad, created_at")
    .eq("item_id", parsed.data.item_id)
    .order("created_at", { ascending: true });

  return json({ ok: true, item_id: parsed.data.item_id, receta_items: saved ?? [] });
};
