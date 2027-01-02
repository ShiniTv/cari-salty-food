import type { APIRoute } from "astro";
import { createServiceClient } from "../../../lib/supabase/client";
import { authorizeStaff } from "../../../lib/staffAuth";
import { requireCajaUnlock } from "../../../lib/cajaUnlock";
import { checkRateLimitDurable } from "../../../lib/ratelimit";
import { logError } from "../../../lib/observability";
import { descontarRecetaPedidoSafe } from "../../../lib/recetasServer";
import { guardarFiscalPedidoSafe, loadFiscalConfig } from "../../../lib/fiscalVeServer";
import { assertLoteCobro, cobrarPedidoRequestSchema, planCobro, type CobroPedidoInput } from "../../../lib/pedidoCobro";
import type { PedidoEstado } from "../../../lib/orders";
import {
  ejecutarOperacion,
  idempotenciaInvalida,
  leerIdempotencia,
  leerOperacionPrevia,
  respuestaErrorOperacion,
} from "../../../lib/operaciones";

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

/** Records a counter or GM payment atomically, including split payments. */
export const POST: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizeStaff(request, ["gm", "recepcion"]);
    if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
    if (!(await checkRateLimitDurable(`pos-cobrar:${auth.userId}`, 60, 60_000))) {
      return json({ ok: false, error: "Demasiados cobros seguidos. Esperá un momento." }, 429);
    }

    const parsed = cobrarPedidoRequestSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return json({ ok: false, error: "Cobro inválido" }, 400);
    const idem = leerIdempotencia(request, parsed.data);
    if (idem.invalida) return idempotenciaInvalida();

    const supabase = createServiceClient();
    if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

    const unlock = await requireCajaUnlock(request, auth, supabase);
    if (!unlock.ok) return json({ ok: false, error: unlock.error }, unlock.status);

    const previous = await leerOperacionPrevia(supabase, "cobrar", auth.userId, idem);
    if (previous.error) return respuestaErrorOperacion(previous.error, "No pudimos verificar el cobro");
    if (previous.data) return json(previous.data);

    const ids = [...new Set(parsed.data.pedido_ids)];
    const { data, error } = await supabase
      .from("pedidos")
      .select("id, codigo, estado, canal, mesa_id, pagado_at, metodo_pago, total_estimado")
      .in("id", ids);
    if (error) throw error;

    const rows = (data ?? []) as (CobroPedidoInput & { total_estimado: number })[];
    if (rows.length !== ids.length) return json({ ok: false, error: "Pedido no encontrado" }, 404);

    const lote = assertLoteCobro(rows);
    if (!lote.ok) return json({ ok: false, error: lote.error }, lote.status);

    const total = Math.round(rows.reduce((sum, row) => sum + Number(row.total_estimado), 0) * 100) / 100;
    if (parsed.data.total_esperado !== undefined && Math.abs(parsed.data.total_esperado - total) >= 0.005) {
      return json({ ok: false, error: "El total del pedido cambió. Actualizá e intentá de nuevo." }, 409);
    }

    const nowIso = new Date().toISOString();
    const planned: {
      id: string;
      esperado: Record<string, unknown>;
      patch: { metodo_pago: string; pagado_at: string; estado?: PedidoEstado };
    }[] = [];
    for (const row of rows) {
      const plan = planCobro(row, parsed.data.metodo_pago, nowIso);
      if (!plan.ok) {
        // Una solicitud idéntica pudo completarse entre la primera consulta y esta lectura.
        const replay = await leerOperacionPrevia(supabase, "cobrar", auth.userId, idem);
        if (replay.data) return json(replay.data);
        return json({ ok: false, error: plan.error }, plan.status);
      }
      planned.push({
        id: row.id,
        esperado: {
          estado: row.estado,
          total_estimado: row.total_estimado,
          canal: row.canal,
          mesa_id: row.mesa_id,
        },
        patch: plan.patch,
      });
    }

    const result = await ejecutarOperacion(
      supabase,
      "cobrar",
      {
        pedidos: planned,
        metodo_pago: parsed.data.metodo_pago,
        referencia: parsed.data.referencia ?? null,
        ...(parsed.data.partes ? { partes: parsed.data.partes } : {}),
      },
      auth.userId,
      idem,
    );
    if (result.error) {
      logError("api.pos.cobrar", result.error);
      return respuestaErrorOperacion(result.error, "No pudimos registrar el cobro");
    }
    await Promise.all(ids.map((id) => descontarRecetaPedidoSafe(supabase, id)));
    const fiscalConfig = await loadFiscalConfig(supabase);
    await Promise.all(
      rows.map((row) =>
        guardarFiscalPedidoSafe(supabase, {
          pedidoId: row.id,
          totalUsd: Number(row.total_estimado),
          metodoPago: parsed.data.metodo_pago,
          partes: parsed.data.partes,
          config: fiscalConfig,
        }),
      ),
    );
    return json(result.data);
  } catch (err) {
    logError("api.pos.cobrar", err);
    return json({ ok: false, error: "No pudimos registrar el cobro" }, 500);
  }
};
