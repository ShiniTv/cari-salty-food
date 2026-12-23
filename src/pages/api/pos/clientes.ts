import type { APIRoute } from "astro";
import { authorizeStaff } from "../../../lib/staffAuth";
import { createServiceClient } from "../../../lib/supabase/client";
import { checkRateLimitDurable } from "../../../lib/ratelimit";
import { logError } from "../../../lib/observability";
import { normalizeTelefono } from "../../../lib/clientes";

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS });

export const GET: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizeStaff(request, ["gm", "recepcion"]);
    if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
    if (!(await checkRateLimitDurable(`clientes:${auth.userId}`, 60, 60_000))) {
      return json({ ok: false, error: "Demasiadas consultas" }, 429);
    }
    const supabase = createServiceClient();
    if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

    const url = new URL(request.url);
    const telefono = normalizeTelefono(url.searchParams.get("telefono"));
    if (!telefono) return json({ ok: false, error: "Teléfono inválido" }, 400);

    const { data: cliente, error } = await supabase
      .from("clientes")
      .select("id, telefono, nombre, notas, creado_at")
      .eq("telefono", telefono)
      .maybeSingle();
    if (error) throw error;
    if (!cliente) return json({ ok: true, cliente: null, pedidos: [], total_pagado: 0 });

    const { data: pedidos, error: pedErr } = await supabase
      .from("pedidos")
      .select("id, codigo, estado, total_estimado, pagado_at, created_at")
      .eq("cliente_id", cliente.id)
      .order("created_at", { ascending: false })
      .limit(12);
    if (pedErr) throw pedErr;

    const total = (pedidos ?? [])
      .filter((p) => p.pagado_at && p.estado !== "cancelado" && p.estado !== "no_disponible")
      .reduce((sum, p) => sum + Number(p.total_estimado || 0), 0);

    return json({
      ok: true,
      cliente,
      pedidos: pedidos ?? [],
      total_pagado: Math.round(total * 100) / 100,
    });
  } catch (err) {
    logError("api.pos.clientes", err);
    return json({ ok: false, error: "No pudimos leer la ficha" }, 500);
  }
};

export const PATCH: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizeStaff(request, ["gm", "recepcion"]);
    if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
    const supabase = createServiceClient();
    if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);
    const body = (await request.json().catch(() => null)) as { id?: string; notas?: string } | null;
    if (!body?.id || typeof body.notas !== "string" || body.notas.length > 500) {
      return json({ ok: false, error: "Nota inválida" }, 400);
    }
    const { error } = await supabase.from("clientes").update({ notas: body.notas.trim() || null }).eq("id", body.id);
    if (error) throw error;
    return json({ ok: true });
  } catch (err) {
    logError("api.pos.clientes.patch", err);
    return json({ ok: false, error: "No pudimos guardar la nota" }, 500);
  }
};
