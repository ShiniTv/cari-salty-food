import type { APIRoute } from "astro";
import { createServiceClient } from "../../../lib/supabase/client";
import { authorizeStaff } from "../../../lib/staffAuth";
import { requireCajaUnlock } from "../../../lib/cajaUnlock";
import { checkRateLimitDurable } from "../../../lib/ratelimit";
import { logError } from "../../../lib/observability";
import { assertLoteCobro, cobrarPedidoRequestSchema, planCobro, type CobroPedidoInput } from "../../../lib/pedidoCobro";
import type { PedidoEstado } from "../../../lib/orders";

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

/**
 * Records a counter or GM payment. The browser never writes `pagado_at`:
 * recepción is blocked from that column, and forcing `estado = pagado` would
 * send a cooked ticket back to the kitchen queue.
 */
export const POST: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizeStaff(request, ["gm", "recepcion"]);
    if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
    if (!(await checkRateLimitDurable(`pos-cobrar:${auth.userId}`, 60, 60_000))) {
      return json({ ok: false, error: "Demasiados cobros seguidos. Esperá un momento." }, 429);
    }

    const parsed = cobrarPedidoRequestSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return json({ ok: false, error: "Cobro inválido" }, 400);

    const supabase = createServiceClient();
    if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

    const unlock = await requireCajaUnlock(request, auth, supabase);
    if (!unlock.ok) return json({ ok: false, error: unlock.error }, unlock.status);

    const ids = [...new Set(parsed.data.pedido_ids)];
    const { data, error } = await supabase
      .from("pedidos")
      .select("id, codigo, estado, canal, mesa_id, pagado_at, metodo_pago")
      .in("id", ids);
    if (error) throw error;

    const rows = (data ?? []) as CobroPedidoInput[];
    if (rows.length !== ids.length) return json({ ok: false, error: "Pedido no encontrado" }, 404);

    const lote = assertLoteCobro(rows);
    if (!lote.ok) return json({ ok: false, error: lote.error }, lote.status);

    const nowIso = new Date().toISOString();
    const planned: { row: CobroPedidoInput; patch: { metodo_pago: string; pagado_at: string; estado?: PedidoEstado } }[] = [];
    for (const row of rows) {
      const plan = planCobro(row, parsed.data.metodo_pago, nowIso);
      if (!plan.ok) return json({ ok: false, error: plan.error }, plan.status);
      planned.push({ row, patch: plan.patch });
    }

    const written: CobroPedidoInput[] = [];
    for (const item of planned) {
      const { data: updated, error: updErr } = await supabase
        .from("pedidos")
        .update(item.patch)
        .eq("id", item.row.id)
        .is("pagado_at", null)
        .select("id, codigo, estado, canal, mesa_id, pagado_at, metodo_pago")
        .maybeSingle();
      if (updErr || !updated) {
        for (const prev of written) {
          await supabase
            .from("pedidos")
            .update({
              estado: prev.estado,
              metodo_pago: prev.metodo_pago,
              pagado_at: prev.pagado_at,
            })
            .eq("id", prev.id);
        }
        if (updErr) throw updErr;
        return json({ ok: false, error: `${item.row.codigo} ya está cobrado` }, 409);
      }
      written.push(item.row);
    }

    return json({
      ok: true,
      cobrados: planned.map((item) => ({
        id: item.row.id,
        codigo: item.row.codigo,
        estado: item.patch.estado ?? item.row.estado,
        metodo_pago: parsed.data.metodo_pago,
        pagado_at: nowIso,
      })),
    });
  } catch (err) {
    logError("api.pos.cobrar", err);
    return json({ ok: false, error: "No pudimos registrar el cobro" }, 500);
  }
};
