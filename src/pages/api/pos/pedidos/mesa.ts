import type { APIRoute } from "astro";
import { z } from "zod";
import { createServiceClient } from "../../../../lib/supabase/client";
import { authorizeStaff } from "../../../../lib/staffAuth";
import { requireCajaUnlock } from "../../../../lib/cajaUnlock";
import { checkRateLimitDurable } from "../../../../lib/ratelimit";
import { logError } from "../../../../lib/observability";

export const prerender = false;

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

const transferMesaSchema = z.object({
  pedido_ids: z.array(z.uuid("Pedido inválido.")).min(1).max(30),
  mesa_id: z.uuid("Mesa destino inválida."),
});

const TERMINAL = new Set(["cancelado", "no_disponible"]);

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

/**
 * Transfers one or more open dine-in orders to another table.
 * Only gm, recepcion, and mesero can move tables; server validates table existence.
 */
export const PATCH: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizeStaff(request, ["gm", "recepcion", "mesero"]);
    if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
    if (!(await checkRateLimitDurable(`pos-mesa:${auth.userId}`, 60, 60_000))) {
      return json({ ok: false, error: "Demasiados intentos. Esperá un momento." }, 429);
    }

    const raw = await request.json().catch(() => null);
    const parsed = transferMesaSchema.safeParse(raw);
    if (!parsed.success) {
      return json({ ok: false, error: parsed.error.issues[0]?.message || "Datos inválidos" }, 400);
    }

    const supabase = createServiceClient();
    if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

    const unlock = await requireCajaUnlock(request, auth, supabase);
    if (!unlock.ok) return json({ ok: false, error: unlock.error }, unlock.status);

    const { data: mesa, error: mesaErr } = await supabase
      .from("mesas")
      .select("id, numero, activa")
      .eq("id", parsed.data.mesa_id)
      .maybeSingle();

    if (mesaErr) {
      logError("api.pos.pedidos.mesa.readMesa", mesaErr, { userId: auth.userId });
      return json({ ok: false, error: "No pudimos verificar la mesa destino." }, 500);
    }
    if (!mesa || !mesa.activa) {
      return json({ ok: false, error: "La mesa destino no existe o está inactiva." }, 404);
    }

    const { data: pedidos, error: pedErr } = await supabase
      .from("pedidos")
      .select("id, tipo, estado, pagado_at")
      .in("id", parsed.data.pedido_ids);

    if (pedErr) {
      logError("api.pos.pedidos.mesa.readPedidos", pedErr, { userId: auth.userId });
      return json({ ok: false, error: "No pudimos leer los pedidos." }, 500);
    }
    if (!pedidos?.length) {
      return json({ ok: false, error: "No se encontraron los pedidos indicados." }, 404);
    }

    for (const p of pedidos) {
      if (p.tipo !== "local") {
        return json({ ok: false, error: "Solo se pueden mover pedidos de salón (local)." }, 409);
      }
      if (TERMINAL.has(p.estado) || p.pagado_at) {
        return json({ ok: false, error: "No se pueden mover pedidos ya cobrados o anulados." }, 409);
      }
    }

    const mesaLabel = String(mesa.numero);
    const { error: updErr } = await supabase
      .from("pedidos")
      .update({ mesa_id: mesa.id, mesa: mesaLabel })
      .in("id", parsed.data.pedido_ids);

    if (updErr) {
      logError("api.pos.pedidos.mesa.update", updErr, { userId: auth.userId });
      return json({ ok: false, error: "No pudimos transferir la mesa." }, 500);
    }

    return json({
      ok: true,
      mesa_id: mesa.id,
      mesa: mesaLabel,
      moved_ids: parsed.data.pedido_ids,
    });
  } catch (err) {
    logError("api.pos.pedidos.mesa", err);
    return json({ ok: false, error: "Error interno" }, 500);
  }
};
