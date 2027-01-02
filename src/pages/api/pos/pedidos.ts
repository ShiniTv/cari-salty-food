import type { APIRoute } from "astro";
import { createServiceClient } from "../../../lib/supabase/client";
import { getActiveDiscountPct, getAllItemsForPricing, getDeliveryZonaById, getSiteContent } from "../../../lib/catalog";
import { resolveBrand } from "../../../lib/brand";
import { generatePedidoCodigo, getClientIp, recalculatePedido } from "../../../lib/orders";
import { initialEstadoForPos, posPedidoRequestSchema, deletePedidoRequestSchema } from "../../../lib/pos";
import { canCreatePosPedido } from "../../../lib/roles";
import { formatMesaLabel } from "../../../lib/mesas";
import { authorizeStaff } from "../../../lib/staffAuth";
import { checkOrderPublication } from "../../../lib/installationServer";
import { verificarPedidoNuevo } from "../../../lib/suscripcionServer";
import { requireCajaUnlock } from "../../../lib/cajaUnlock";
import { checkRateLimitDurable } from "../../../lib/ratelimit";
import { getUsdVesRate, toVes } from "../../../lib/rates";
import { logError, logWarn } from "../../../lib/observability";
import { descontarRecetaPedidoSafe } from "../../../lib/recetasServer";
import { guardarFiscalPedidoSafe } from "../../../lib/fiscalVeServer";
import { normalizeTelefono } from "../../../lib/clientes";
import { costoEnvioDeModo } from "../../../lib/entrega";
import { moduloFaltantePedidoPos, modulosDesdeContenido } from "../../../lib/modulos";
import { respuestaModuloInactivo } from "../../../lib/modulosServer";
import { evaluateCupon, normalizeCuponCodigo, type CuponRow } from "../../../lib/cupones";
import { envioDiferidoSchema, notaEnvioDiferido, totalCambio, type EnvioDiferido } from "../../../lib/posCola";
import {
  ejecutarOperacion,
  esColisionCodigo,
  estadoErrorOperacion,
  idempotenciaInvalida,
  leerIdempotencia,
  leerOperacionPrevia,
  respuestaErrorOperacion,
  type DbError,
} from "../../../lib/operaciones";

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

    const publication = await checkOrderPublication(request, auth);
    if (publication.blocked) return publication.blocked;

    const idem = leerIdempotencia(request, body);
    if (idem.invalida) return idempotenciaInvalida();
    const previous = await leerOperacionPrevia(supabase, "crear_pedido_pos", auth.userId, idem);
    if (previous.error) return respuestaErrorOperacion(previous.error, "No pudimos verificar el pedido", 502);
    if (previous.data) return new Response(JSON.stringify(previous.data), { status: 200, headers });

    const restriccion = await verificarPedidoNuevo(supabase);
    if (restriccion) return restriccion;

    // Fuera del esquema principal: corregir el total esperado conserva la misma clave.
    let diferido: EnvioDiferido | null = null;
    if (rawBody?.envio_diferido !== undefined) {
      const parsedDiferido = envioDiferidoSchema.safeParse(rawBody.envio_diferido);
      if (!parsedDiferido.success || isMesero || !idem.clave) {
        return new Response(JSON.stringify({ ok: false, error: "Envío diferido inválido" }), { status: 400, headers });
      }
      diferido = parsedDiferido.data;
    }

    const siteContent: Record<string, string> = await getSiteContent().catch(() => ({}));
    const faltaModulo = moduloFaltantePedidoPos(modulosDesdeContenido(siteContent), body, isMesero);
    if (faltaModulo) return respuestaModuloInactivo(faltaModulo);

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
    const prePriced = recalculatePedido(body.items_json, catalog, { descuentoPct, costoEnvio });
    if (!prePriced.ok) {
      return new Response(JSON.stringify({ ok: false, error: prePriced.error }), { status: 400, headers });
    }

    let cuponRow: CuponRow | null = null;
    let cuponDescuentoUsd = 0;
    const rawCupon = body.cupon_codigo ? normalizeCuponCodigo(body.cupon_codigo) : "";
    if (rawCupon) {
      if (!modulosDesdeContenido(siteContent).cupones) {
        return respuestaModuloInactivo("cupones");
      }
      const { data: foundCupon, error: cuponErr } = await supabase
        .from("cupones")
        .select("*")
        .eq("codigo", rawCupon)
        .maybeSingle();
      if (cuponErr || !foundCupon) {
        return new Response(JSON.stringify({ ok: false, error: "Cupón no válido" }), { status: 400, headers });
      }
      const baseAfterPromo = Math.max(0, Math.round((prePriced.subtotal - prePriced.descuento) * 100) / 100);
      const evalRes = evaluateCupon(foundCupon as unknown as CuponRow, baseAfterPromo);
      if (!evalRes.valid) {
        return new Response(JSON.stringify({ ok: false, error: evalRes.reason }), { status: 400, headers });
      }
      cuponRow = foundCupon as unknown as CuponRow;
      cuponDescuentoUsd = evalRes.descuento_usd;
    }

    const priced =
      cuponDescuentoUsd > 0
        ? recalculatePedido(body.items_json, catalog, { descuentoPct, cuponDescuentoUsd, costoEnvio })
        : prePriced;
    if (!priced.ok) {
      return new Response(JSON.stringify({ ok: false, error: priced.error }), { status: 400, headers });
    }
    if (diferido && totalCambio(diferido.total_esperado, priced.total)) {
      return new Response(
        JSON.stringify({ ok: false, error: "El total cambió desde que se tomó el pedido", code: "total_cambio", total_actual: priced.total }),
        { status: 409, headers },
      );
    }

    const rate = await getUsdVesRate();
    const orderPrefix = resolveBrand(siteContent).prefijoPedido;
    const totalBs = rate ? toVes(priced.total, rate.tasa) : null;
    const cobrado = isMesero ? false : body.cobrado;
    const estado = initialEstadoForPos(body.tipo, cobrado);
    // The stamp trigger only fires on UPDATE, and a counter order is born already
    // paid or already cooking — set the clocks the kitchen reads from.
    const nowIso = new Date().toISOString();
    const preparacionAt = estado === "en_preparacion" ? nowIso : null;
    const pagadoAt = estado === "pagado" ? nowIso : null;

    let inserted: Record<string, unknown> | null = null;
    let lastError: string | null = null;
    let lastDbError: DbError | null = null;

    for (let attempt = 0; attempt < 4; attempt++) {
      const codigo = generatePedidoCodigo(orderPrefix);
      const row = {
          codigo,
          items_json: priced.items,
          total_estimado: priced.total,
          subtotal: priced.subtotal,
          descuento: priced.descuento,
          descuento_pct: priced.descuento_pct,
          ...(cuponRow
            ? {
                cupon_codigo: cuponRow.codigo,
                cupon_descuento: priced.cupon_descuento,
              }
            : {}),
          costo_envio: priced.costo_envio,
          zona_id: zonaId,
          total_bs: totalBs,
          tasa_usd_ves: rate?.tasa ?? null,
          nombre_cliente: body.nombre_cliente?.trim() || null,
          telefono: isMesero ? null : body.telefono?.trim() || null,
          notas: notaEnvioDiferido(body.notas, diferido),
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
      const { data, error } = await ejecutarOperacion(
        supabase,
        "crear_pedido_pos",
        {
          row,
          telefono_cliente: isMesero ? null : normalizeTelefono(body.telefono),
          nombre_cliente: body.nombre_cliente ?? null,
          respuesta: {
            estado,
            subtotal: priced.subtotal,
            descuento: priced.descuento,
            descuento_pct: priced.descuento_pct,
            cupon_codigo: cuponRow?.codigo ?? null,
            cupon_descuento: priced.cupon_descuento,
            costo_envio: priced.costo_envio,
            total: priced.total,
            total_bs: totalBs,
            tasa_usd_ves: rate?.tasa ?? null,
          },
        },
        auth.userId,
        idem,
      );

      if (!error && data) {
        inserted = data;
        break;
      }
      lastDbError = error;
      lastError = error?.message || "insert failed";
      if (lastError.includes("Sin stock")) {
        return new Response(JSON.stringify({ ok: false, error: "Sin stock suficiente" }), {
          status: 409,
          headers,
        });
      }
      if (!error || !esColisionCodigo(error)) break;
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
        { status: lastDbError ? estadoErrorOperacion(lastDbError, 502) : 502, headers },
      );
    }

    if (cobrado && body.metodo_pago) {
      const insertedRecord = inserted as { id?: unknown; codigo?: unknown };
      let pedidoId = typeof insertedRecord.id === "string" ? insertedRecord.id : null;
      if (!pedidoId && typeof insertedRecord.codigo === "string") {
        const { data: lookup } = await supabase
          .from("pedidos")
          .select("id")
          .eq("codigo", insertedRecord.codigo)
          .maybeSingle();
        pedidoId = lookup?.id ?? null;
      }
      if (pedidoId) {
        const brand = resolveBrand(siteContent);
        await Promise.all([
          descontarRecetaPedidoSafe(supabase, pedidoId),
          guardarFiscalPedidoSafe(supabase, {
            pedidoId,
            totalUsd: priced.total,
            metodoPago: body.metodo_pago,
            config: { ivaPct: brand.ivaPct, igtfPct: brand.igtfPct },
          }),
        ]);
      }
    }

    return new Response(JSON.stringify(inserted), { status: 200, headers });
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
    const { codigo, motivo, devolver } = parsed.data;
    const idem = leerIdempotencia(request, parsed.data);
    if (idem.invalida) return idempotenciaInvalida();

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

    const { data, error: delErr } = await ejecutarOperacion(
      supabase,
      "anular",
      { codigo, motivo: motivo ?? null, devolver: devolver ?? false },
      auth.userId,
      idem,
    );
    if (delErr) {
      logError("api.pos.pedidos.anular", delErr, { codigo, userId: auth.userId });
      return respuestaErrorOperacion(delErr, "No pudimos anular el pedido.", 502);
    }
    return new Response(JSON.stringify(data), { status: 200, headers });
  } catch (err) {
    logError("api.pos.pedidos.delete", err);
    return new Response(JSON.stringify({ ok: false, error: "Error interno" }), { status: 500, headers });
  }
};
