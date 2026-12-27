import type { APIRoute } from "astro";
import { portalErrorResponse, precheckPortal, resolvePortalAccess } from "../../../../lib/portalAccess";
import { createServiceClient } from "../../../../lib/supabase/client";
import { getClientIp } from "../../../../lib/orders";
import { checkRateLimitDurable } from "../../../../lib/ratelimit";
import { logError } from "../../../../lib/observability";
import {
  ejecutarOperacion,
  idempotenciaInvalida,
  leerIdempotencia,
  leerOperacionPrevia,
  respuestaErrorOperacion,
} from "../../../../lib/operaciones";
import {
  appendClienteCambio,
  canClientePedirCambio,
  clienteCambioRequestSchema,
} from "../../../../lib/pedidoCambio";

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

/** Customer asks the shop for a change from the order portal. No WhatsApp hop. */
export const POST: APIRoute = async ({ params, request }) => {
  try {
    const ip = getClientIp(request);
    if (!(await checkRateLimitDurable(`pedido-cambio:${ip}`, 8, 60_000))) {
      return json({ ok: false, error: "Demasiados intentos. Probá en un minuto." }, 429);
    }

    const invalid = precheckPortal(params.codigo);
    if (invalid) return invalid;

    const parsed = clienteCambioRequestSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return json({ ok: false, error: parsed.error.issues[0]?.message || "Escribí qué querés cambiar" }, 400);
    }

    const supabase = createServiceClient();
    if (!supabase) return json({ ok: false, error: "Servicio no configurado" }, 503);

    const access = await resolvePortalAccess(supabase, params.codigo);
    if (!access.ok) return portalErrorResponse(access.status, access.error);
    const codigo = access.codigo;

    const idem = leerIdempotencia(request, { accion: "cliente_cambio", codigo, body: parsed.data });
    if (idem.invalida) return idempotenciaInvalida();
    const previous = await leerOperacionPrevia(supabase, "actualizar_pedido", null, idem);
    if (previous.error) return respuestaErrorOperacion(previous.error, "No se pudo guardar el cambio");
    if (previous.data) return json(previous.data, 200);

    const { data: pedido, error } = await supabase
      .from("pedidos")
      .select("id, estado, notas")
      .eq("codigo", codigo)
      .maybeSingle();
    if (error) {
      logError("api.pedidos.cambio.lookup", error, { codigo });
      return json({ ok: false, error: "No se pudo guardar el cambio" }, 500);
    }
    if (!pedido) return json({ ok: false, error: "Pedido no encontrado" }, 404);
    if (!canClientePedirCambio(pedido.estado)) {
      return json({ ok: false, error: "Este pedido ya está en cocina. Escribile al local si es urgente." }, 409);
    }

    const notas = appendClienteCambio(pedido.notas, parsed.data.mensaje);
    if (!notas) {
      return json({ ok: false, error: "Las notas del pedido ya están llenas. Acortá el mensaje." }, 400);
    }

    const { error: updateErr } = await ejecutarOperacion(supabase, "actualizar_pedido", {
      id: pedido.id,
      esperado: { estado: pedido.estado, notas: pedido.notas },
      patch: { notas },
      respuesta: { ok: true, notas },
    }, null, idem);
    if (updateErr) {
      logError("api.pedidos.cambio.update", updateErr, { codigo });
      return json({ ok: false, error: "No se pudo guardar el cambio" }, 500);
    }

    return json({ ok: true, notas }, 200);
  } catch (err) {
    logError("api.pedidos.cambio", err, { codigo: params.codigo });
    return json({ ok: false, error: "Error interno" }, 500);
  }
};
