import type { APIRoute } from "astro";
import { createServiceClient } from "../../../lib/supabase/client";
import { getActiveDiscountPct, getAllItemsForPricing, getDeliveryZonaById, getSiteContent } from "../../../lib/catalog";
import { resolveBrand } from "../../../lib/brand";
import { generatePedidoCodigo, getClientIp, recalculatePedido } from "../../../lib/orders";
import { initialEstadoForPos, posPedidoRequestSchema, deletePedidoRequestSchema } from "../../../lib/pos";
import { canCreatePosPedido } from "../../../lib/roles";
import { formatMesaLabel } from "../../../lib/mesas";
import { authorizeStaff } from "../../../lib/staffAuth";
import { requireCajaUnlock } from "../../../lib/cajaUnlock";
import { checkRateLimitDurable } from "../../../lib/ratelimit";
import { getUsdVesRate, toVes } from "../../../lib/rates";
import { logError, logWarn } from "../../../lib/observability";
import { attachCliente } from "../../../lib/clienteFicha";
import { costoEnvioDeModo, pedidoNecesitaModoNuevo, schemaEntregaAusente } from "../../../lib/entrega";

/**
 * Counter orders. Same guarantee as the public checkout: the employee's browser never
 * inserts into `pedidos` and never sets a price — the JWT is verified here and every
 * amount is recalculated against the catalog.
 *
 * Unlike the public endpoint this ignores opening hours: if the cashier is at the
 * register, the shop is open.
 */
export const POST: APIRoute = async ({ request }) => {
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  };

  try {
    const auth = await authorizeStaff(request, ["gm", "recepcion", "mesero"]);
    if (!auth.ok) {
      return new Response(JSON.stringify({ ok: false, error: auth.error }), {
        status: auth.status,
        headers,
      });
    }

    if (!(await checkRateLimitDurable(`pos:${auth.userId}`, 120, 60_000))) {
      return new Response(JSON.stringify({ ok: false, error: "Demasiados pedidos seguidos" }), {
        status: 429,
        headers,
      });
    }

    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > 48_000) {
      return new Response(JSON.stringify({ ok: false, error: "Payload demasiado grande" }), {
        status: 413,
        headers,
      });
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = posPedidoRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return new Response(
        JSON.stringify({ ok: false, error: parsed.error.issues[0]?.message || "Payload inválido" }),
        { status: 400, headers },
      );
    }
    const body = parsed.data;
    const isMesero = auth.role === "mesero";

    if (!canCreatePosPedido(auth.role, body.tipo, body.cobrado)) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: "Un mesero solo puede crear pedidos en local sin cobrar",
        }),
        { status: 403, headers },
      );
    }

    if (isMesero && !body.mesa_id) {
      return new Response(
        JSON.stringify({ ok: false, error: "Seleccioná una mesa para enviar el pedido" }),
        { status: 400, headers },
      );
    }

    const supabase = createServiceClient();
    if (!supabase) {
      return new Response(JSON.stringify({ ok: false, error: "Backend no configurado" }), {
        status: 503,
        headers,
      });
    }

    const unlock = await requireCajaUnlock(request, auth, supabase);
    if (!unlock.ok) {
      return new Response(JSON.stringify({ ok: false, error: unlock.error }), {
        status: unlock.status,
        headers,
      });
    }

    let mesaId: string | null = null;
    let mesaLabel: string | null = body.tipo === "local" ? body.mesa?.trim() || null : null;
    if (body.tipo === "local" && body.mesa_id) {
      const { data: mesaRow, error: mesaErr } = await supabase
        .from("mesas")
        .select("id, numero, etiqueta, activa")
        .eq("id", body.mesa_id)
        .maybeSingle();

      if (mesaErr) {
        logError("api.pos.pedidos.mesa_lookup", mesaErr, { userId: auth.userId, mesaId: body.mesa_id });
        return new Response(JSON.stringify({ ok: false, error: "No pudimos validar la mesa" }), {
          status: 502,
          headers,
        });
      }

      if (!mesaRow || !mesaRow.activa) {
        return new Response(JSON.stringify({ ok: false, error: "La mesa seleccionada no está disponible" }), {
          status: 400,
          headers,
        });
      }
      mesaId = mesaRow.id;
      mesaLabel = formatMesaLabel(mesaRow);
    }

    let costoEnvio = 0;
    let zonaId: string | null = null;
    const repartoModo: "local" | "externo" | null =
      !isMesero && body.tipo === "delivery" ? (body.reparto_modo === "externo" ? "externo" : "local") : null;
    const retiroTercero = !isMesero && body.tipo === "pickup" && Boolean(body.retiro_tercero);
    if (!isMesero && body.tipo === "delivery" && repartoModo === "local") {
      const zona = await getDeliveryZonaById(body.zona_id!.trim());
      if (!zona) {
        return new Response(JSON.stringify({ ok: false, error: "Zona de delivery no válida" }), {
          status: 400,
          headers,
        });
      }
      costoEnvio = costoEnvioDeModo(repartoModo, zona.costo_usd);
      zonaId = zona.id;
    }

    const [catalog, descuentoPct] = await Promise.all([getAllItemsForPricing(), getActiveDiscountPct()]);
    const priced = recalculatePedido(body.items_json, catalog, { descuentoPct, costoEnvio });
    if (!priced.ok) {
      return new Response(JSON.stringify({ ok: false, error: priced.error }), { status: 400, headers });
    }

    const [rate, siteContent] = await Promise.all([
      getUsdVesRate(),
      getSiteContent().catch(() => ({})),
    ]);
    const orderPrefix = resolveBrand(siteContent).prefijoPedido;
    const totalBs = rate ? toVes(priced.total, rate.tasa) : null;
    const cobrado = isMesero ? false : body.cobrado;
    const estado = initialEstadoForPos(body.tipo, cobrado);
    // The stamp trigger only fires on UPDATE, and a counter order is born already
    // paid or already cooking — set the clocks the kitchen reads from.
    const nowIso = new Date().toISOString();
    const preparacionAt = estado === "en_preparacion" ? nowIso : null;
    const pagadoAt = estado === "pagado" ? nowIso : null;

    let inserted: { id: string; codigo: string } | null = null;
    let lastError: string | null = null;

    for (let attempt = 0; attempt < 4; attempt++) {
      const codigo = generatePedidoCodigo(orderPrefix);
      const row = {
          codigo,
          items_json: priced.items,
          total_estimado: priced.total,
          subtotal: priced.subtotal,
          descuento: priced.descuento,
          descuento_pct: priced.descuento_pct,
          costo_envio: priced.costo_envio,
          zona_id: zonaId,
          total_bs: totalBs,
          tasa_usd_ves: rate?.tasa ?? null,
          nombre_cliente: body.nombre_cliente?.trim() || null,
          telefono: isMesero ? null : body.telefono?.trim() || null,
          notas: body.notas?.trim() || null,
          tipo: body.tipo,
          direccion:
            !isMesero && (body.tipo === "delivery" || retiroTercero) ? body.direccion?.trim() || null : null,
          retiro_tercero: retiroTercero,
          reparto_modo: repartoModo,
          mesa: mesaLabel,
          mesa_id: mesaId,
          canal: isMesero ? "salon" : "pos",
          metodo_pago: cobrado ? body.metodo_pago : null,
          atendido_por: auth.userId,
          estado,
          preparacion_at: preparacionAt,
          pagado_at: pagadoAt,
        };
      let { data, error } = await supabase.from("pedidos").insert(row).select("id, codigo").single();
      if (error && schemaEntregaAusente(error.message)) {
        if (pedidoNecesitaModoNuevo(retiroTercero, repartoModo)) {
          return new Response(
            JSON.stringify({ ok: false, error: "Ese modo de entrega todavía no está habilitado en el sistema" }),
            { status: 503, headers },
          );
        }
        const { retiro_tercero: _retiro, reparto_modo: _modo, ...legacy } = row;
        ({ data, error } = await supabase.from("pedidos").insert(legacy).select("id, codigo").single());
      }

      if (!error && data) {
        inserted = data as { id: string; codigo: string };
        await attachCliente(supabase, inserted.id, isMesero ? null : body.telefono, body.nombre_cliente);
        break;
      }
      lastError = error?.message || "insert failed";
      if (lastError.includes("Sin stock")) {
        return new Response(JSON.stringify({ ok: false, error: "Sin stock suficiente" }), {
          status: 409,
          headers,
        });
      }
      const isDup =
        error?.code === "23505" ||
        Boolean(
          error?.message?.includes("pedidos_codigo") || error?.message?.toLowerCase().includes("duplicate"),
        );
      if (!isDup) break;
    }

    if (!inserted) {
      logWarn(
        "api.pos.pedidos.insert_failed",
        lastError || "insert failed",
        { ip: getClientIp(request), userId: auth.userId, tipo: body.tipo },
        { alert: true },
      );
      return new Response(
        JSON.stringify({ ok: false, error: "No pudimos guardar el pedido. Reintentá." }),
        { status: 502, headers },
      );
    }

    return new Response(
      JSON.stringify({
        ok: true,
        id: inserted.id,
        codigo: inserted.codigo,
        estado,
        subtotal: priced.subtotal,
        descuento: priced.descuento,
        descuento_pct: priced.descuento_pct,
        costo_envio: priced.costo_envio,
        total: priced.total,
        total_bs: totalBs,
        tasa_usd_ves: rate?.tasa ?? null,
      }),
      { status: 200, headers },
    );
  } catch (err) {
    logError("api.pos.pedidos.post", err);
    return new Response(JSON.stringify({ ok: false, error: "Error interno" }), { status: 500, headers });
  }
};

export const DELETE: APIRoute = async ({ request }) => {
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  };

  try {
    const auth = await authorizeStaff(request, ["gm", "recepcion"]);
    if (!auth.ok) {
      return new Response(JSON.stringify({ ok: false, error: auth.error }), {
        status: auth.status,
        headers,
      });
    }

    if (!(await checkRateLimitDurable(`pos-del:${auth.userId}`, 30, 60_000))) {
      return new Response(JSON.stringify({ ok: false, error: "Demasiados intentos. Probá en un minuto." }), {
        status: 429,
        headers,
      });
    }

    const parsed = deletePedidoRequestSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return new Response(JSON.stringify({ ok: false, error: "Código inválido" }), { status: 400, headers });
    }
    const { codigo } = parsed.data;

    const supabase = createServiceClient();
    if (!supabase) {
      return new Response(JSON.stringify({ ok: false, error: "Backend no configurado" }), {
        status: 503,
        headers,
      });
    }

    const unlock = await requireCajaUnlock(request, auth, supabase);
    if (!unlock.ok) {
      return new Response(JSON.stringify({ ok: false, error: unlock.error }), {
        status: unlock.status,
        headers,
      });
    }

    const { data: pedido, error: readErr } = await supabase
      .from("pedidos")
      .select("id, codigo, comprobante_url")
      .eq("codigo", codigo)
      .maybeSingle();

    if (readErr) {
      logError("api.pos.pedidos.delete.read", readErr, { codigo, userId: auth.userId });
      return new Response(JSON.stringify({ ok: false, error: "No pudimos borrar el pedido." }), {
        status: 502,
        headers,
      });
    }
    if (!pedido) {
      return new Response(JSON.stringify({ ok: false, error: "Pedido no encontrado" }), { status: 404, headers });
    }

    const { error: delErr } = await supabase.from("pedidos").delete().eq("id", pedido.id);
    if (delErr) {
      logError("api.pos.pedidos.delete", delErr, { codigo, userId: auth.userId });
      return new Response(JSON.stringify({ ok: false, error: "No pudimos borrar el pedido." }), {
        status: 502,
        headers,
      });
    }

    if (pedido.comprobante_url) {
      const { error: storageErr } = await supabase.storage.from("payment-proofs").remove([pedido.comprobante_url]);
      if (storageErr) {
        logWarn("api.pos.pedidos.delete.proof", storageErr.message, { codigo, userId: auth.userId });
      }
    }

    logWarn("api.pos.pedidos.deleted", codigo, { userId: auth.userId, email: auth.email });
    return new Response(JSON.stringify({ ok: true, codigo }), { status: 200, headers });
  } catch (err) {
    logError("api.pos.pedidos.delete", err);
    return new Response(JSON.stringify({ ok: false, error: "Error interno" }), { status: 500, headers });
  }
};
