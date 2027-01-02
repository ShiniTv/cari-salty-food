import type { APIRoute } from "astro";
import { z } from "zod";
import { authorizePermission } from "../../../lib/staffAuth";
import { createServiceClient } from "../../../lib/supabase/client";
import { checkRateLimitDurable } from "../../../lib/ratelimit";
import { logError } from "../../../lib/observability";

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS });

const upsertSchema = z.object({
  id: z.uuid().optional(),
  titulo: z.string().trim().min(1).max(120),
  descripcion: z.string().trim().max(240).nullable().optional(),
  precio: z.number().nonnegative(),
  categoria: z.string().min(1).max(40),
  disponible: z.boolean().optional(),
  componentes: z.array(z.object({ item_id: z.string().min(1).max(80), cantidad: z.number().int().min(1).max(20) })).min(1).max(12),
});

async function gate(request: Request) {
  const auth = await authorizePermission(request, "promos.editar");
  if (!auth.ok) return { ok: false as const, response: json({ ok: false, error: auth.error }, auth.status) };
  if (!(await checkRateLimitDurable(`gm-combos:${auth.userId}`, 40, 60_000))) {
    return { ok: false as const, response: json({ ok: false, error: "Demasiadas solicitudes" }, 429) };
  }
  const supabase = createServiceClient();
  if (!supabase) return { ok: false as const, response: json({ ok: false, error: "Backend no configurado" }, 503) };
  return { ok: true as const, supabase };
}

export const GET: APIRoute = async ({ request }) => {
  const ready = await gate(request);
  if (!ready.ok) return ready.response;
  const { data, error } = await ready.supabase
    .from("combos")
    .select("id, titulo, descripcion, precio, categoria, disponible, combo_componentes(item_id, cantidad)")
    .order("titulo");
  if (error) {
    logError("api.gm.combos.get", error);
    return json({ ok: false, error: "No pudimos leer los combos" }, 503);
  }
  return json({ ok: true, combos: data ?? [] });
};

export const POST: APIRoute = async ({ request }) => {
  const ready = await gate(request);
  if (!ready.ok) return ready.response;
  const parsed = upsertSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ ok: false, error: parsed.error.issues[0]?.message || "Combo inválido" }, 400);

  const payload = {
    titulo: parsed.data.titulo,
    descripcion: parsed.data.descripcion ?? null,
    precio: parsed.data.precio,
    categoria: parsed.data.categoria,
    disponible: parsed.data.disponible ?? true,
  };

  const saved = parsed.data.id
    ? await ready.supabase.from("combos").update(payload).eq("id", parsed.data.id).select("id").maybeSingle()
    : await ready.supabase.from("combos").insert(payload).select("id").maybeSingle();
  if (saved.error || !saved.data) {
    logError("api.gm.combos.save", saved.error);
    return json({ ok: false, error: "No pudimos guardar el combo" }, 500);
  }

  await ready.supabase.from("combo_componentes").delete().eq("combo_id", saved.data.id);
  const { error: compErr } = await ready.supabase.from("combo_componentes").insert(
    parsed.data.componentes.map((c) => ({ combo_id: saved.data!.id, item_id: c.item_id, cantidad: c.cantidad })),
  );
  if (compErr) {
    logError("api.gm.combos.componentes", compErr);
    return json({ ok: false, error: "El combo se guardó sin componentes" }, 500);
  }
  return json({ ok: true, id: saved.data.id });
};
