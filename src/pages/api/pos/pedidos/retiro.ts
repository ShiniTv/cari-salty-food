import type { APIRoute } from "astro";
import { z } from "zod";
import { createServiceClient } from "../../../../lib/supabase/client";
import { authorizeStaff } from "../../../../lib/staffAuth";
import { requireCajaUnlock } from "../../../../lib/cajaUnlock";
import { checkRateLimitDurable } from "../../../../lib/ratelimit";
import { logError } from "../../../../lib/observability";
import {
  ejecutarOperacion,
  idempotenciaInvalida,
  leerIdempotencia,
  leerOperacionPrevia,
  respuestaErrorOperacion,
} from "../../../../lib/operaciones";

const bodySchema = z.object({ pedido_id: z.uuid() });

/** Turns an unclaimed external delivery into a customer pickup. Service role: caja cannot change tipo. */
export const POST: APIRoute = async ({ request }) => {
  const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });

  try {
    const auth = await authorizeStaff(request, ["gm", "recepcion"]);
    if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
    if (!(await checkRateLimitDurable(`pos-retiro:${auth.userId}`, 30, 60_000))) {
      return json({ ok: false, error: "Demasiados intentos. Esperá un momento." }, 429);
    }

    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return json({ ok: false, error: "Pedido inválido" }, 400);

    const supabase = createServiceClient();
    if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

    const unlock = await requireCajaUnlock(request, auth, supabase);
    if (!unlock.ok) return json({ ok: false, error: unlock.error }, unlock.status);

    const idem = leerIdempotencia(request, parsed.data);
    if (idem.invalida) return idempotenciaInvalida();
    const previous = await leerOperacionPrevia(supabase, "actualizar_pedido", auth.userId, idem);
    if (previous.error) return respuestaErrorOperacion(previous.error, "No pudimos verificar el cambio");
    if (previous.data) return json(previous.data);

    const { data: pedido, error } = await supabase
      .from("pedidos")
      .select("id, codigo, tipo, estado, reparto_modo, repartidor_id")
      .eq("id", parsed.data.pedido_id)
      .maybeSingle();
    if (error) throw error;
    if (!pedido) return json({ ok: false, error: "Pedido no encontrado" }, 404);
    if (pedido.tipo !== "delivery" || pedido.reparto_modo !== "externo") {
      return json({ ok: false, error: "Solo un motorizado externo sin asignar puede pasar a retiro" }, 409);
    }
    if (pedido.repartidor_id) return json({ ok: false, error: "Ese pedido ya tiene motorizado" }, 409);
    if (pedido.estado === "entregado" || pedido.estado === "cancelado" || pedido.estado === "en_camino") {
      return json({ ok: false, error: "Ese pedido ya no puede pasar a retiro" }, 409);
    }

    const { error: updErr } = await ejecutarOperacion(
      supabase,
      "actualizar_pedido",
      {
        id: pedido.id,
        respuesta: { ok: true, codigo: pedido.codigo },
        esperado: {
          tipo: pedido.tipo,
          estado: pedido.estado,
          reparto_modo: pedido.reparto_modo,
          repartidor_id: null,
        },
        patch: {
          tipo: "pickup",
          retiro_tercero: true,
          reparto_modo: null,
          repartidor_id: null,
          asignado_at: null,
        },
      },
      auth.userId,
      idem,
    );
    if (updErr) return respuestaErrorOperacion(updErr, "No pudimos pasar el pedido a retiro");

    return json({ ok: true, codigo: pedido.codigo });
  } catch (err) {
    logError("api.pos.pedidos.retiro", err);
    return json({ ok: false, error: "No pudimos pasar el pedido a retiro" }, 500);
  }
};
