import type { APIRoute } from "astro";
import { portalErrorResponse, precheckPortal, resolvePortalAccess } from "../../../../lib/portalAccess";
import { createServiceClient } from "../../../../lib/supabase/client";
import {
  applyClienteAjuste,
  clienteAjusteRequestSchema,
  nextEstadoAfterAjuste,
  parseAjusteJson,
} from "../../../../lib/ajuste";
import {
  getClientIp,
  recalculatePedido,
  type CartLineInput,
} from "../../../../lib/orders";
import { getActiveDiscountPct, getAllItemsForPricing } from "../../../../lib/catalog";
import { checkRateLimitDurable } from "../../../../lib/ratelimit";
import { getUsdVesRate, toVes } from "../../../../lib/rates";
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

/** Customer responds to a reception "item unavailable" prompt from the portal. */
export const POST: APIRoute = async ({ params, request }) => {
  try {
    const ip = getClientIp(request);
    if (!(await checkRateLimitDurable(`pedido-ajuste:${ip}`, 20, 60_000))) {
      return new Response(JSON.stringify({ ok: false, error: "Demasiados intentos. Probá en un minuto." }), {
        status: 429,
        headers: HEADERS,
      });
    }

    const invalid = precheckPortal(params.codigo);
    if (invalid) return invalid;

    const parsed = clienteAjusteRequestSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return new Response(
        JSON.stringify({ ok: false, error: parsed.error.issues[0]?.message || "Payload inválido" }),
        { status: 400, headers: HEADERS },
      );
    }
    const body = parsed.data;

    const supabase = createServiceClient();
    if (!supabase) {
      return new Response(JSON.stringify({ ok: false, error: "Servicio no configurado" }), {
        status: 503,
        headers: HEADERS,
      });
    }

    const access = await resolvePortalAccess(supabase, params.codigo);
    if (!access.ok) return portalErrorResponse(access.status, access.error);
    const codigo = access.codigo;

    const idem = leerIdempotencia(request, { accion: "cliente_ajuste", codigo, body });
    if (idem.invalida) return idempotenciaInvalida();
    const previous = await leerOperacionPrevia(supabase, "actualizar_pedido", null, idem);
    if (previous.error) return respuestaErrorOperacion(previous.error, "No pudimos verificar tu respuesta", 502);
    if (previous.data) {
      return new Response(JSON.stringify(previous.data), { status: 200, headers: HEADERS });
    }

    const { data: pedido, error: lookupErr } = await supabase
      .from("pedidos")
      .select(
        "id, codigo, estado, items_json, ajuste_json, tipo, costo_envio, descuento_pct, cupon_descuento, zona_id, version",
      )
      .eq("codigo", codigo)
      .maybeSingle();

    if (lookupErr) {
      logError("api.pedidos.ajuste.lookup", lookupErr, { codigo });
      return new Response(JSON.stringify({ ok: false, error: "No pudimos cargar el pedido" }), {
        status: 502,
        headers: HEADERS,
      });
    }
    if (!pedido || pedido.estado !== "ajuste_pendiente") {
      return new Response(
        JSON.stringify({ ok: false, error: "Este pedido no está esperando un cambio tuyo" }),
        { status: 409, headers: HEADERS },
      );
    }

    const ajuste = parseAjusteJson(pedido.ajuste_json);
    if (!ajuste) {
      return new Response(JSON.stringify({ ok: false, error: "No hay ajuste pendiente" }), {
        status: 409,
        headers: HEADERS,
      });
    }

    const currentLines = (
      Array.isArray(pedido.items_json) ? pedido.items_json : []
    ) as CartLineInput[];
    const marked = new Set(ajuste.lineas.map((l) => l.index));
    const applied = applyClienteAjuste(currentLines, body, marked);
    if (!applied.ok) {
      return new Response(JSON.stringify({ ok: false, error: applied.error }), {
        status: 400,
        headers: HEADERS,
      });
    }

    if (applied.cancel) {
      const { error: cancelErr } = await ejecutarOperacion(supabase, "actualizar_pedido", {
        id: pedido.id,
        esperado: { version: pedido.version },
        patch: {
          estado: "cancelado",
          motivo: applied.motivo || "Cancelado por el cliente",
          ajuste_json: null,
        },
        respuesta: { ok: true, estado: "cancelado", codigo },
      }, null, idem);

      if (cancelErr) {
        logError("api.pedidos.ajuste.cancel", cancelErr, { codigo });
        return new Response(JSON.stringify({ ok: false, error: "No pudimos cancelar el pedido" }), {
          status: 502,
          headers: HEADERS,
        });
      }

      return new Response(
        JSON.stringify({ ok: true, estado: "cancelado", codigo }),
        { status: 200, headers: HEADERS },
      );
    }

    const nextEstado = nextEstadoAfterAjuste(pedido.tipo, applied.lines.length);
    if (nextEstado === "cancelado" || applied.lines.length === 0) {
      const { error: emptyErr } = await ejecutarOperacion(supabase, "actualizar_pedido", {
        id: pedido.id,
        esperado: { version: pedido.version },
        patch: {
          estado: "cancelado",
          motivo: "Sin productos tras el ajuste",
          ajuste_json: null,
          items_json: [],
          total_estimado: 0,
          subtotal: 0,
          descuento: 0,
          total_bs: 0,
        },
        respuesta: { ok: true, estado: "cancelado", codigo },
      }, null, idem);

      if (emptyErr) {
        logError("api.pedidos.ajuste.empty", emptyErr, { codigo });
        return new Response(JSON.stringify({ ok: false, error: "No pudimos actualizar el pedido" }), {
          status: 502,
          headers: HEADERS,
        });
      }

      return new Response(
        JSON.stringify({ ok: true, estado: "cancelado", codigo }),
        { status: 200, headers: HEADERS },
      );
    }

    const [catalog, descuentoPct] = await Promise.all([getAllItemsForPricing(), getActiveDiscountPct()]);
    const priced = recalculatePedido(applied.lines, catalog, {
      descuentoPct: pedido.descuento_pct ?? descuentoPct,
      cuponDescuentoUsd: pedido.cupon_descuento ?? 0,
      costoEnvio: pedido.tipo === "delivery" ? Number(pedido.costo_envio || 0) : 0,
    });
    if (!priced.ok) {
      return new Response(JSON.stringify({ ok: false, error: priced.error }), {
        status: 400,
        headers: HEADERS,
      });
    }

    const rate = await getUsdVesRate();
    const totalBs = rate ? toVes(priced.total, rate.tasa) : null;

    const { error: updErr } = await ejecutarOperacion(supabase, "actualizar_pedido", {
      id: pedido.id,
      esperado: { version: pedido.version },
      patch: {
        estado: nextEstado,
        items_json: priced.items,
        total_estimado: priced.total,
        subtotal: priced.subtotal,
        descuento: priced.descuento,
        descuento_pct: priced.descuento_pct,
        costo_envio: priced.costo_envio,
        total_bs: totalBs,
        tasa_usd_ves: rate?.tasa ?? null,
        ajuste_json: null,
        motivo: null,
      },
      respuesta: {
        ok: true,
        codigo,
        estado: nextEstado,
        total: priced.total,
        items: priced.items,
      },
    }, null, idem);

    if (updErr) {
      logError("api.pedidos.ajuste.update", updErr, { codigo });
      return new Response(JSON.stringify({ ok: false, error: "No pudimos guardar tu respuesta" }), {
        status: 502,
        headers: HEADERS,
      });
    }

    return new Response(
      JSON.stringify({
        ok: true,
        codigo,
        estado: nextEstado,
        total: priced.total,
        items: priced.items,
      }),
      { status: 200, headers: HEADERS },
    );
  } catch (err) {
    logError("api.pedidos.ajuste", err);
    return new Response(JSON.stringify({ ok: false, error: "Error interno" }), {
      status: 500,
      headers: HEADERS,
    });
  }
};
