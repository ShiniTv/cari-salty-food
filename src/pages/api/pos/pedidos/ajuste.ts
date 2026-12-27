import type { APIRoute } from "astro";
import { createServiceClient } from "../../../../lib/supabase/client";
import { authorizeStaff } from "../../../../lib/staffAuth";
import { requireCajaUnlock } from "../../../../lib/cajaUnlock";
import { buildAjusteJson, staffAjusteRequestSchema } from "../../../../lib/ajuste";
import { isValidPedidoCodigo } from "../../../../lib/portalPrivacy";
import { checkRateLimitDurable } from "../../../../lib/ratelimit";
import { logError } from "../../../../lib/observability";
import {
  ejecutarOperacion,
  idempotenciaInvalida,
  leerIdempotencia,
  leerOperacionPrevia,
  respuestaErrorOperacion,
} from "../../../../lib/operaciones";

const HEADERS = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};

/**
 * Recepción marks specific lines unavailable and asks the customer to respond
 * in the portal. Does not rewrite prices — that happens when the customer replies.
 */
export const POST: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizeStaff(request, ["gm", "recepcion"]);
    if (!auth.ok) {
      return new Response(JSON.stringify({ ok: false, error: auth.error }), {
        status: auth.status,
        headers: HEADERS,
      });
    }

    if (!(await checkRateLimitDurable(`pos-ajuste:${auth.userId}`, 60, 60_000))) {
      return new Response(JSON.stringify({ ok: false, error: "Demasiados intentos" }), {
        status: 429,
        headers: HEADERS,
      });
    }

    const parsed = staffAjusteRequestSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return new Response(
        JSON.stringify({ ok: false, error: parsed.error.issues[0]?.message || "Payload inválido" }),
        { status: 400, headers: HEADERS },
      );
    }
    const body = parsed.data;

    if (body.codigo && !isValidPedidoCodigo(body.codigo.toUpperCase().trim())) {
      return new Response(JSON.stringify({ ok: false, error: "Código inválido" }), {
        status: 400,
        headers: HEADERS,
      });
    }

    const supabase = createServiceClient();
    if (!supabase) {
      return new Response(JSON.stringify({ ok: false, error: "Backend no configurado" }), {
        status: 503,
        headers: HEADERS,
      });
    }

    const unlock = await requireCajaUnlock(request, auth, supabase);
    if (!unlock.ok) {
      return new Response(JSON.stringify({ ok: false, error: unlock.error }), {
        status: unlock.status,
        headers: HEADERS,
      });
    }

    const idem = leerIdempotencia(request, body);
    if (idem.invalida) return idempotenciaInvalida();
    const previous = await leerOperacionPrevia(supabase, "actualizar_pedido", auth.userId, idem);
    if (previous.error) return respuestaErrorOperacion(previous.error, "No pudimos verificar el ajuste", 502);
    if (previous.data) {
      return new Response(JSON.stringify(previous.data), { status: 200, headers: HEADERS });
    }

    let query = supabase
      .from("pedidos")
      .select("id, codigo, estado, items_json, canal, telefono, version")
      .limit(1);
    if (body.id) query = query.eq("id", body.id);
    else query = query.eq("codigo", body.codigo!.toUpperCase().trim());

    const { data: pedido, error: lookupErr } = await query.maybeSingle();
    if (lookupErr) {
      logError("api.pos.pedidos.ajuste.lookup", lookupErr, { userId: auth.userId });
      return new Response(JSON.stringify({ ok: false, error: "No pudimos cargar el pedido" }), {
        status: 502,
        headers: HEADERS,
      });
    }
    if (!pedido) {
      return new Response(JSON.stringify({ ok: false, error: "Pedido no encontrado" }), {
        status: 404,
        headers: HEADERS,
      });
    }

    if (pedido.estado !== "nuevo" && pedido.estado !== "ajuste_pendiente") {
      return new Response(
        JSON.stringify({
          ok: false,
          error: "Solo se pueden pedir cambios en pedidos nuevos o ya en ajuste",
        }),
        { status: 409, headers: HEADERS },
      );
    }

    if (pedido.canal === "pos" || pedido.canal === "salon") {
      return new Response(
        JSON.stringify({ ok: false, error: "Los pedidos de caja/salón se ajustan en el mostrador" }),
        { status: 400, headers: HEADERS },
      );
    }

    const items = Array.isArray(pedido.items_json)
      ? (pedido.items_json as Array<{ id?: string; title?: string }>)
      : [];
    const built = buildAjusteJson(items, body.lineas, body.sugerencias);
    if ("ok" in built && built.ok === false) {
      return new Response(JSON.stringify({ ok: false, error: built.error }), {
        status: 400,
        headers: HEADERS,
      });
    }
    const ajuste = built as Exclude<typeof built, { ok: false; error: string }>;

    const respuesta = {
      ok: true,
      codigo: pedido.codigo,
      estado: "ajuste_pendiente",
      ajuste,
      telefono: pedido.telefono,
    };
    const { error: updErr } = await ejecutarOperacion(
      supabase,
      "actualizar_pedido",
      {
        id: pedido.id,
        respuesta,
        esperado: { version: pedido.version },
        patch: {
          estado: "ajuste_pendiente",
          ajuste_json: ajuste,
          motivo: ajuste.lineas.map((l) => `${l.titulo}: ${l.motivo}`).join(" · ").slice(0, 500),
        },
        agotados: body.marcar_agotados
          ? [...new Set(ajuste.lineas.map((l) => l.id).filter(Boolean))]
          : [],
      },
      auth.userId,
      idem,
    );

    if (updErr) {
      logError("api.pos.pedidos.ajuste.update", updErr, { userId: auth.userId, pedidoId: pedido.id });
      return respuestaErrorOperacion(updErr, "No pudimos guardar el ajuste", 502);
    }

    return new Response(JSON.stringify(respuesta), { status: 200, headers: HEADERS });
  } catch (err) {
    logError("api.pos.pedidos.ajuste", err);
    return new Response(JSON.stringify({ ok: false, error: "Error interno" }), {
      status: 500,
      headers: HEADERS,
    });
  }
};
