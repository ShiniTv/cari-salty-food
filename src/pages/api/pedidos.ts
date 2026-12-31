import type { APIRoute } from "astro";
import { verificarPedidoNuevo } from "../../lib/suscripcionServer";
import { createServiceClient } from "../../lib/supabase/client";
import {
  getActiveDiscountPct,
  getAllItemsForPricing,
  getDeliveryZonaById,
  getSiteContent,
} from "../../lib/catalog";
import {
  generatePedidoCodigo,
  getClientIp,
  pedidoRequestSchema,
  recalculatePedido,
} from "../../lib/orders";
import { checkRateLimitDurable } from "../../lib/ratelimit";
import { getPortalToken } from "../../lib/portalAccess";
import { isValidLatLng } from "../../lib/geo";
import { getUsdVesRate, toVes } from "../../lib/rates";
import { logError, logWarn } from "../../lib/observability";
import { getOpenStatus } from "../../lib/hours";
import { resolveBrand } from "../../lib/brand";
import { normalizeTelefono } from "../../lib/clientes";
import {
  ejecutarOperacion,
  esColisionCodigo,
  estadoErrorOperacion,
  idempotenciaInvalida,
  leerIdempotencia,
  leerOperacionPrevia,
  requiereBaseDeDatos,
  respuestaErrorOperacion,
  type DbError,
} from "../../lib/operaciones";
import {
  costoEnvioDeModo,
  deliveryExternoActivo,
  deliveryLocalActivo,
  resolveEntregaPublica,
} from "../../lib/entrega";
import { evaluateCupon, normalizeCuponCodigo, type CuponRow } from "../../lib/cupones";
import { formatMesaLabel } from "../../lib/mesas";
import { SITE } from "../../data/site";
import { checkOrderPublication } from "../../lib/installationServer";
import { isCleanInstallation } from "../../lib/installation";
import { aplicarModulosAContenido, moduloFaltantePedidoWeb, modulosDesdeContenido } from "../../lib/modulos";
import { respuestaModuloInactivo } from "../../lib/modulosServer";

/** Adds the portal credential only to the response for the customer who created the order. */
async function withPortalToken(
  db: NonNullable<ReturnType<typeof createServiceClient>>,
  result: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (result.stored === false) return result;
  const id = typeof result.id === "string" ? result.id : null;
  const codigo = typeof result.codigo === "string" ? result.codigo : null;
  const token = (await getPortalToken(db, { id, codigo })) ?? (await getPortalToken(db, { id, codigo }));
  if (!token) {
    logWarn("api.pedidos.portal_token", "No se pudo obtener el enlace seguro del pedido", {}, { alert: true });
    return result;
  }
  return { ...result, portal_token: token };
}

export const POST: APIRoute = async ({ request }) => {
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  };

  try {
    const ip = getClientIp(request);
    if (!(await checkRateLimitDurable(`pedido:${ip}`, 15, 60_000))) {
      return new Response(JSON.stringify({ ok: false, error: "Demasiados intentos. Probá en un minuto." }), {
        status: 429,
        headers,
      });
    }

    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > 32_000) {
      return new Response(JSON.stringify({ ok: false, error: "Payload demasiado grande" }), {
        status: 413,
        headers,
      });
    }

    // Shape is checked before the schedule: a malformed request is malformed whether
    // we are open or closed, and this way junk payloads never hit the database.
    const raw = await request.json().catch(() => null);
    const parsed = pedidoRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return new Response(JSON.stringify({ ok: false, error: "payload inválido" }), {
        status: 400,
        headers,
      });
    }

    const publication = await checkOrderPublication(request);
    if (publication.blocked) return publication.blocked;
    const previewAdmin = publication.previewAdmin;
    if (previewAdmin) {
      const origin = request.headers.get("origin");
      if (origin && origin !== new URL(request.url).origin) {
        return new Response(JSON.stringify({ ok: false, error: "Origen no permitido" }), { status: 403, headers });
      }
    }

    const idem = leerIdempotencia(request, parsed.data);
    if (idem.invalida) return idempotenciaInvalida();
    const initialDb = createServiceClient();
    if (!initialDb && requiereBaseDeDatos()) {
      logError("api.pedidos.unconfigured", new Error("SUPABASE_SERVICE_ROLE_KEY missing"));
      return new Response(
        JSON.stringify({ ok: false, stored: false, error: "No pudimos guardar el pedido. Intentá de nuevo en unos minutos." }),
        { status: 503, headers },
      );
    }
    if (initialDb) {
      const previous = await leerOperacionPrevia(initialDb, "crear_pedido_web", previewAdmin, idem);
      if (previous.error) return respuestaErrorOperacion(previous.error, "No pudimos verificar el pedido", 502);
      if (previous.data) {
        return new Response(JSON.stringify(await withPortalToken(initialDb, previous.data)), { status: 200, headers });
      }
    }

    if (initialDb) {
      const restriccion = await verificarPedidoNuevo(initialDb);
      if (restriccion) return restriccion;
    }

    const content = await getSiteContent();
    const faltaModulo = moduloFaltantePedidoWeb(modulosDesdeContenido(content), parsed.data);
    if (faltaModulo) return respuestaModuloInactivo(faltaModulo);
    const clean = isCleanInstallation();
    const open = getOpenStatus(
      content["ops.horario"] || (clean ? "" : SITE.openingHours),
      content["ops.cerrado"] === "1",
    );
    if (clean && open.reason === "bad_config") {
      return new Response(
        JSON.stringify({ ok: false, error: "El negocio todavía no configuró su horario.", closed: true }),
        { status: 409, headers },
      );
    }
    if (!open.open && !previewAdmin) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: `${open.label}. Horario: ${open.hoursRaw}. Escribinos por WhatsApp si es urgente.`,
          closed: true,
        }),
        { status: 409, headers },
      );
    }

    const body = parsed.data;
    const entrega = resolveEntregaPublica({
      tipo: body.tipo,
      retiroTercero: body.retiro_tercero,
      repartoModo: body.reparto_modo,
      deliveryLocal: deliveryLocalActivo(aplicarModulosAContenido(content)),
      deliveryExterno: deliveryExternoActivo(aplicarModulosAContenido(content)),
    });
    if (!entrega.ok) {
      return new Response(JSON.stringify({ ok: false, error: entrega.error }), { status: 409, headers });
    }
    if (clean && entrega.tipo === "pickup" && content["ops.pickup"] === "0") {
      return new Response(
        JSON.stringify({ ok: false, error: "El retiro en el local no está disponible." }),
        { status: 409, headers },
      );
    }
    if (entrega.tipo === "delivery" && !body.direccion?.trim()) {
      return new Response(JSON.stringify({ ok: false, error: "Dirección requerida para delivery" }), {
        status: 400,
        headers,
      });
    }

    let costoEnvio = 0;
    let zonaId: string | null = null;
    if (entrega.reparto_modo === "local") {
      if (!body.zona_id?.trim()) {
        return new Response(JSON.stringify({ ok: false, error: "Seleccioná una zona de delivery" }), {
          status: 400,
          headers,
        });
      }
      const zona = await getDeliveryZonaById(body.zona_id.trim());
      if (!zona) {
        return new Response(JSON.stringify({ ok: false, error: "Zona de delivery no válida" }), {
          status: 400,
          headers,
        });
      }
      costoEnvio = costoEnvioDeModo(entrega.reparto_modo, zona.costo_usd);
      zonaId = zona.id;
    }

    const supabase = createServiceClient();

    let mesaId: string | null = null;
    let mesaLabel: string | null = null;
    let canal: "web" | "mesa" = "web";
    if (body.tipo === "local") {
      const mesaToken = body.mesa_token?.trim() || "";
      if (!(await checkRateLimitDurable(`pedido-mesa:${mesaToken}`, 20, 60_000))) {
        return new Response(JSON.stringify({ ok: false, error: "Demasiados pedidos en esta mesa" }), {
          status: 429,
          headers,
        });
      }
      if (!supabase) {
        return new Response(JSON.stringify({ ok: false, error: "Backend no configurado" }), {
          status: 503,
          headers,
        });
      }
      const { data: mesaRow, error: mesaErr } = await supabase
        .from("mesas")
        .select("id, numero, etiqueta, activa")
        .eq("qr_token", mesaToken)
        .maybeSingle();
      if (mesaErr) {
        logError("api.pedidos.mesa_lookup", mesaErr, { token: mesaToken.slice(0, 6) });
        return new Response(JSON.stringify({ ok: false, error: "No pudimos validar la mesa" }), {
          status: 502,
          headers,
        });
      }
      if (!mesaRow || !mesaRow.activa) {
        return new Response(JSON.stringify({ ok: false, error: "La mesa no está disponible" }), {
          status: 400,
          headers,
        });
      }
      mesaId = mesaRow.id;
      mesaLabel = formatMesaLabel(mesaRow);
      canal = "mesa";
      costoEnvio = 0;
      zonaId = null;
    }

    const [catalog, descuentoPct] = await Promise.all([getAllItemsForPricing(), getActiveDiscountPct()]);
    const prePriced = recalculatePedido(body.items_json, catalog, {
      descuentoPct,
      costoEnvio,
    });
    if (!prePriced.ok) {
      return new Response(JSON.stringify({ ok: false, error: prePriced.error }), {
        status: 400,
        headers,
      });
    }

    // Server-side coupon validation (never trust client discount)
    let cuponRow: CuponRow | null = null;
    let cuponDescuentoUsd = 0;
    const rawCupon = body.cupon_codigo ? normalizeCuponCodigo(body.cupon_codigo) : "";
    if (rawCupon) {
      if (!supabase) {
        return new Response(JSON.stringify({ ok: false, error: "Cupón no disponible" }), {
          status: 400,
          headers,
        });
      }
      const { data: foundCupon, error: cuponErr } = await supabase
        .from("cupones")
        .select("*")
        .eq("codigo", rawCupon)
        .maybeSingle();
      if (cuponErr) {
        logWarn("api.pedidos.cupon_lookup", cuponErr.message, { code: cuponErr.code });
        return new Response(JSON.stringify({ ok: false, error: "Cupón no disponible" }), {
          status: 400,
          headers,
        });
      }
      if (!foundCupon) {
        return new Response(JSON.stringify({ ok: false, error: "Cupón no válido" }), {
          status: 400,
          headers,
        });
      }
      const baseAfterPromo = Math.max(0, Math.round((prePriced.subtotal - prePriced.descuento) * 100) / 100);
      const evalRes = evaluateCupon(foundCupon as unknown as CuponRow, baseAfterPromo);
      if (!evalRes.valid) {
        return new Response(JSON.stringify({ ok: false, error: evalRes.reason }), {
          status: 400,
          headers,
        });
      }
      cuponRow = foundCupon as unknown as CuponRow;
      cuponDescuentoUsd = evalRes.descuento_usd;
    }

    const priced =
      cuponDescuentoUsd > 0
        ? recalculatePedido(body.items_json, catalog, {
            descuentoPct,
            cuponDescuentoUsd,
            costoEnvio,
          })
        : prePriced;
    if (!priced.ok) {
      return new Response(JSON.stringify({ ok: false, error: priced.error }), {
        status: 400,
        headers,
      });
    }

    const rate = await getUsdVesRate();
    const totalBs = rate ? toVes(priced.total, rate.tasa) : null;
    const orderPrefix = resolveBrand(content).prefijoPedido;

    const codigo = generatePedidoCodigo(orderPrefix);
    if (!supabase) {
      logWarn("api.pedidos.unconfigured", "SUPABASE_SERVICE_ROLE_KEY missing; returning unstored code", {
        codigo,
      });
      return new Response(
        JSON.stringify({
          ok: true,
          stored: false,
          codigo,
          total: priced.total,
          subtotal: priced.subtotal,
          descuento: priced.descuento,
          descuento_pct: priced.descuento_pct,
          costo_envio: priced.costo_envio,
          total_bs: totalBs,
          tasa_usd_ves: rate?.tasa ?? null,
          items: priced.items,
        }),
        { status: 200, headers },
      );
    }

    // The pin only matters for delivery, and is trusted only when it is a real point.
    const llevaDireccion = entrega.tipo === "delivery" || entrega.retiro_tercero;
    const pin =
      llevaDireccion && isValidLatLng({ lat: body.lat ?? undefined, lng: body.lng ?? undefined })
        ? { lat: body.lat as number, lng: body.lng as number }
        : null;
    const referencia = llevaDireccion ? body.referencia?.trim() || null : null;

    let inserted: Record<string, unknown> | null = null;
    let lastError: string | null = null;
    let lastDbError: DbError | null = null;

    for (let attempt = 0; attempt < 4; attempt++) {
      const code = attempt === 0 ? codigo : generatePedidoCodigo(orderPrefix);
      const row = {
        codigo: code,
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
        nombre_cliente: body.nombre_cliente.trim(),
        telefono: body.telefono.trim(),
        notas: body.notas?.trim() || null,
        tipo: entrega.tipo,
        direccion: llevaDireccion ? body.direccion?.trim() || null : null,
        retiro_tercero: entrega.retiro_tercero,
        reparto_modo: entrega.reparto_modo,
        lat: pin?.lat ?? null,
        lng: pin?.lng ?? null,
        referencia,
        estado: "nuevo",
        canal,
        mesa_id: mesaId,
        mesa: mesaLabel,
        ...(previewAdmin ? { es_prueba: true } : {}),
      };
      const { data, error } = await ejecutarOperacion(
        supabase,
        "crear_pedido_web",
        {
          row,
          cupon_id: cuponRow?.id ?? null,
          telefono_cliente: normalizeTelefono(body.telefono),
          nombre_cliente: body.nombre_cliente.trim(),
          respuesta: {
            stored: true,
            total: priced.total,
            subtotal: priced.subtotal,
            descuento: priced.descuento,
            descuento_pct: priced.descuento_pct,
            cupon_codigo: cuponRow?.codigo ?? null,
            cupon_descuento: priced.cupon_descuento,
            costo_envio: priced.costo_envio,
            total_bs: totalBs,
            tasa_usd_ves: rate?.tasa ?? null,
          },
        },
        previewAdmin,
        idem,
      );

      if (!error && data) {
        inserted = data;
        break;
      }
      lastDbError = error;
      lastError = error?.message || "insert failed";
      if (error && (lastError.includes("Sin stock") || /^ops_status=/.test(error.details ?? ""))) {
        return respuestaErrorOperacion(error, "No pudimos guardar el pedido", 409);
      }
      if (!error || !esColisionCodigo(error)) break;
    }

    if (!inserted) {
      logWarn(
        "api.pedidos.insert_failed",
        lastError || "insert failed",
        { ip, telefono: body.telefono?.slice(-4), tipo: body.tipo },
        { alert: true },
      );
      return new Response(
        JSON.stringify({
          ok: false,
          stored: false,
          error:
            "No pudimos guardar el pedido en el sistema. Escribinos por WhatsApp para confirmarlo.",
        }),
        { status: lastDbError ? estadoErrorOperacion(lastDbError, 502) : 502, headers },
      );
    }

    return new Response(JSON.stringify(await withPortalToken(supabase, inserted)), { status: 200, headers });
  } catch (err) {
    logError("api.pedidos.post", err);
    return new Response(JSON.stringify({ ok: false, error: "Error interno" }), {
      status: 500,
      headers,
    });
  }
};
