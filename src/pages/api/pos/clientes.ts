import type { APIRoute } from "astro";
import { authorizeStaff } from "../../../lib/staffAuth";
import { createServiceClient } from "../../../lib/supabase/client";
import { checkRateLimitDurable } from "../../../lib/ratelimit";
import { logError } from "../../../lib/observability";
import { listRecentClientes, lookupClientes } from "../../../lib/clienteFicha";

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
    const query = (url.searchParams.get("q") ?? url.searchParams.get("telefono") ?? "").trim();
    if (!query) {
      const recientes = await listRecentClientes(supabase);
      return json({ ok: true, recientes });
    }

    const result = await lookupClientes(supabase, query);
    if ("error" in result) return json({ ok: false, error: result.error }, 400);
    if ("coincidencias" in result) return json({ ok: true, coincidencias: result.coincidencias });
    return json({ ok: true, ...result.ficha });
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
    const body = (await request.json().catch(() => null)) as { id?: string; notas?: string; nombre?: string } | null;
    if (!body?.id) return json({ ok: false, error: "Ficha inválida" }, 400);

    const patch: { notas?: string | null; nombre?: string | null } = {};
    if (body.notas !== undefined) {
      if (typeof body.notas !== "string" || body.notas.length > 500) {
        return json({ ok: false, error: "Nota inválida" }, 400);
      }
      patch.notas = body.notas.trim() || null;
    }
    if (body.nombre !== undefined) {
      if (typeof body.nombre !== "string" || body.nombre.length > 80) {
        return json({ ok: false, error: "Nombre inválido" }, 400);
      }
      patch.nombre = body.nombre.trim() || null;
    }
    if (patch.notas === undefined && patch.nombre === undefined) {
      return json({ ok: false, error: "Nada para guardar" }, 400);
    }

    const { error } = await supabase.from("clientes").update(patch).eq("id", body.id);
    if (error) throw error;
    return json({ ok: true });
  } catch (err) {
    logError("api.pos.clientes.patch", err);
    return json({ ok: false, error: "No pudimos guardar la ficha" }, 500);
  }
};
