import type { APIRoute } from "astro";
import { z } from "zod";
import { authorizeStaff } from "../../../../lib/staffAuth";
import { requireCajaUnlock } from "../../../../lib/cajaUnlock";
import { createServiceClient } from "../../../../lib/supabase/client";
import { checkRateLimitDurable } from "../../../../lib/ratelimit";
import { logError } from "../../../../lib/observability";
import { PEDIDO_ESTADOS, type PedidoEstado } from "../../../../lib/orders";
import {
  ejecutarOperacion,
  idempotenciaInvalida,
  leerIdempotencia,
  leerOperacionPrevia,
  respuestaErrorOperacion,
} from "../../../../lib/operaciones";

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

const bodySchema = z.object({
  id: z.uuid(),
  estado: z.enum(PEDIDO_ESTADOS),
  motivo: z.string().trim().max(240).optional(),
  devolver: z.boolean().optional(),
  estado_anterior: z.enum(PEDIDO_ESTADOS).optional(),
});

/** Caja changes an order state through the server so a locked register cannot do it from the browser. */
export const PATCH: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizeStaff(request, ["gm", "recepcion"]);
    if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
    if (!(await checkRateLimitDurable(`pos-estado:${auth.userId}`, 90, 60_000))) {
      return json({ ok: false, error: "Demasiados cambios seguidos" }, 429);
    }

    const supabase = createServiceClient();
    if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

    const unlock = await requireCajaUnlock(request, auth, supabase);
    if (!unlock.ok) return json({ ok: false, error: unlock.error }, unlock.status);

    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return json({ ok: false, error: "Cambio de estado inválido" }, 400);

    const idem = leerIdempotencia(request, parsed.data);
    if (idem.invalida) return idempotenciaInvalida();
    const previous = await leerOperacionPrevia(supabase, "actualizar_pedido", auth.userId, idem);
    if (previous.error) return respuestaErrorOperacion(previous.error, "No pudimos actualizar el pedido");
    if (previous.data) return json(previous.data);

    const { data: current, error: readErr } = await supabase
      .from("pedidos")
      .select("id, codigo, estado, pagado_at")
      .eq("id", parsed.data.id)
      .maybeSingle();
    if (readErr) throw readErr;
    if (!current) return json({ ok: false, error: "Pedido no encontrado" }, 404);
    if (parsed.data.estado === "pagado" && !current.pagado_at) {
      return json({ ok: false, error: "El cobro pasa por caja" }, 409);
    }

    const patch: { estado: PedidoEstado; motivo?: string } = { estado: parsed.data.estado };
    if (parsed.data.motivo) patch.motivo = parsed.data.motivo;

    const cancelando = parsed.data.estado === "cancelado" || parsed.data.estado === "no_disponible";
    if (parsed.data.devolver && !cancelando) {
      return json({ ok: false, error: "Solo se puede devolver el pago al cancelar un pedido" }, 400);
    }
    const { data, error } = await ejecutarOperacion(
      supabase,
      "actualizar_pedido",
      {
        id: parsed.data.id,
        patch,
        esperado: {
          estado: parsed.data.estado_anterior ?? current.estado,
          pagado_at: current.pagado_at,
        },
        devolver: parsed.data.devolver ?? false,
      },
      auth.userId,
      idem,
    );
    if (error) return respuestaErrorOperacion(error, "No pudimos actualizar el pedido");
    if (!data) return json({ ok: false, error: "Pedido no encontrado" }, 404);
    return json(data);
  } catch (err) {
    logError("api.pos.pedidos.estado", err);
    return json({ ok: false, error: "No pudimos actualizar el pedido" }, 500);
  }
};
