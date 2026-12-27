import type { APIRoute } from "astro";
import { createServiceClient } from "../../../lib/supabase/client";
import { authorizeStaff } from "../../../lib/staffAuth";
import { requireCajaUnlock } from "../../../lib/cajaUnlock";
import { checkRateLimitDurable } from "../../../lib/ratelimit";
import { logError } from "../../../lib/observability";
import { assignRepartidorRequestSchema } from "../../../lib/pos";
import { schemaEntregaAusente } from "../../../lib/entrega";

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

/**
 * Lists courier accounts for caja/GM assignment. Reception cannot read other
 * `profiles` rows (RLS is self-or-GM), so this stays on the server and returns
 * only `user_id` + `display_name`.
 */
export const GET: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizeStaff(request, ["gm", "recepcion"]);
    if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
    if (!(await checkRateLimitDurable(`pos-repartidores:${auth.userId}`, 60, 60_000))) {
      return json({ ok: false, error: "Demasiadas consultas. Esperá un momento." }, 429);
    }

    const supabase = createServiceClient();
    if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

    let { data, error } = await supabase
      .from("profiles")
      .select("user_id, display_name, alcance_reparto")
      .eq("role", "repartidor")
      .order("display_name", { ascending: true });
    if (error) {
      const fallback = await supabase
        .from("profiles")
        .select("user_id, display_name")
        .eq("role", "repartidor")
        .order("display_name", { ascending: true });
      if (fallback.error) throw fallback.error;
      data = (fallback.data ?? []).map((row) => ({ ...row, alcance_reparto: "local" }));
      error = null;
    }

    return json({
      ok: true,
      repartidores: (data ?? []).map((row) => ({
        user_id: row.user_id,
        display_name: row.display_name,
        alcance_reparto: row.alcance_reparto === "externo" ? "externo" : "local",
      })),
    });
  } catch (err) {
    logError("api.pos.repartidores.get", err);
    return json({ ok: false, error: "No se pudieron cargar los repartidores" }, 500);
  }
};

/** Assigns or clears the courier on a delivery. Target must be a `repartidor` profile. */
export const PATCH: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizeStaff(request, ["gm", "recepcion"]);
    if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
    if (!(await checkRateLimitDurable(`pos-asignar:${auth.userId}`, 60, 60_000))) {
      return json({ ok: false, error: "Demasiados intentos. Esperá un momento." }, 429);
    }

    const parsed = assignRepartidorRequestSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return json({ ok: false, error: "Asignación inválida" }, 400);

    const supabase = createServiceClient();
    if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

    const unlock = await requireCajaUnlock(request, auth, supabase);
    if (!unlock.ok) return json({ ok: false, error: unlock.error }, unlock.status);

    let { data: pedido, error: pedidoErr } = await supabase
      .from("pedidos")
      .select("id, codigo, tipo, estado, pagado_at, reparto_modo")
      .eq("id", parsed.data.pedido_id)
      .maybeSingle();
    if (pedidoErr && schemaEntregaAusente(pedidoErr.message)) {
      const fallback = await supabase
        .from("pedidos")
        .select("id, codigo, tipo, estado, pagado_at")
        .eq("id", parsed.data.pedido_id)
        .maybeSingle();
      pedido = fallback.data ? { ...fallback.data, reparto_modo: "local" } : null;
      pedidoErr = fallback.error;
    }
    if (pedidoErr) throw pedidoErr;
    if (!pedido) return json({ ok: false, error: "Pedido no encontrado" }, 404);
    if (pedido.tipo !== "delivery") return json({ ok: false, error: "Solo se asigna repartidor a un delivery" }, 400);
    if (pedido.estado === "entregado" || pedido.estado === "cancelado") {
      return json({ ok: false, error: "Ese pedido ya no admite asignación" }, 409);
    }
    if (!pedido.pagado_at) {
      return json({ ok: false, error: "Asigná el repartidor cuando el pedido esté cobrado" }, 409);
    }

    if (parsed.data.repartidor_id) {
      let { data: rider, error: riderErr } = await supabase
        .from("profiles")
        .select("user_id, role, alcance_reparto")
        .eq("user_id", parsed.data.repartidor_id)
        .maybeSingle();
      if (riderErr && schemaEntregaAusente(riderErr.message)) {
        const fallback = await supabase
          .from("profiles")
          .select("user_id, role")
          .eq("user_id", parsed.data.repartidor_id)
          .maybeSingle();
        rider = fallback.data ? { ...fallback.data, alcance_reparto: "local" } : null;
        riderErr = fallback.error;
      }
      if (riderErr) throw riderErr;
      if (!rider || rider.role !== "repartidor") {
        return json({ ok: false, error: "Esa cuenta no es de repartidor" }, 400);
      }
      const modo = pedido.reparto_modo === "externo" ? "externo" : "local";
      const alcance = rider.alcance_reparto === "externo" ? "externo" : "local";
      if (alcance !== modo) {
        return json({ ok: false, error: "Ese repartidor no corresponde a este tipo de entrega" }, 400);
      }
    }

    const { data: updated, error: updErr } = await supabase
      .from("pedidos")
      .update({
        repartidor_id: parsed.data.repartidor_id,
        asignado_at: parsed.data.repartidor_id ? new Date().toISOString() : null,
      })
      .eq("id", pedido.id)
      .select("id, codigo, repartidor_id")
      .maybeSingle();
    if (updErr) throw updErr;
    if (!updated) return json({ ok: false, error: "No pudimos asignar el repartidor" }, 500);

    return json({ ok: true, codigo: updated.codigo, repartidor_id: updated.repartidor_id });
  } catch (err) {
    logError("api.pos.repartidores.patch", err);
    return json({ ok: false, error: "No pudimos asignar el repartidor" }, 500);
  }
};
