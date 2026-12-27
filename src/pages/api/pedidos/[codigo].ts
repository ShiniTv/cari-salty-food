import { isCleanInstallation } from "../../../lib/installation";
import { resolveBrand } from "../../../lib/brand";
import type { APIRoute } from "astro";
import { getPortalToken, portalErrorResponse, precheckPortal, resolvePortalAccess } from "../../../lib/portalAccess";
import { createServiceClient } from "../../../lib/supabase/client";
import { ESTADO_LABELS, getClientIp, type PedidoEstado } from "../../../lib/orders";
import { getAllItemsForPricing, getSiteContent } from "../../../lib/catalog";
import { checkRateLimitDurable } from "../../../lib/ratelimit";
import { logError } from "../../../lib/observability";
import { maskPhoneLike } from "../../../lib/portalPrivacy";
import { getUsdtVesRate } from "../../../lib/rates";
import { parseAjusteJson } from "../../../lib/ajuste";
import { estimatePedidoEspera, shouldShowPedidoEspera } from "../../../lib/pedidoEspera";

/** Estados in which the client may see full address (post-payment ops). */
const FULL_PII_ESTADOS = new Set<PedidoEstado>([
  "pagado",
  "en_preparacion",
  "listo",
  "en_camino",
  "entregado",
]);

function maskAddress(raw: string | null | undefined, full: boolean): string | null {
  if (!raw) return null;
  if (full) return raw;
  if (raw.length <= 12) return "***";
  return `${raw.slice(0, 8)}…`;
}

export const GET: APIRoute = async ({ params, request }) => {
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  };

  try {
    const ip = getClientIp(request);
    if (!(await checkRateLimitDurable(`pedido-get:${ip}`, 30, 60_000))) {
      return new Response(JSON.stringify({ ok: false, error: "Demasiados intentos. Probá en un minuto." }), {
        status: 429,
        headers,
      });
    }

    const invalid = precheckPortal(params.codigo);
    if (invalid) return invalid;

    const supabase = createServiceClient();
    if (!supabase) {
      return new Response(JSON.stringify({ ok: false, error: "Servicio no configurado" }), {
        status: 503,
        headers,
      });
    }

    const access = await resolvePortalAccess(supabase, params.codigo);
    if (!access.ok) return portalErrorResponse(access.status, access.error);
    const codigo = access.codigo;

    const { data, error } = await supabase.from("pedidos").select("*").eq("codigo", codigo).maybeSingle();
    if (error || !data) {
      return new Response(JSON.stringify({ ok: false, error: "Pedido no encontrado" }), {
        status: 404,
        headers,
      });
    }

    const estado = data.estado as PedidoEstado;
    const canPay =
      estado === "esperando_pago" || estado === "pago_en_revision" || estado === "pagado";

    let pago: {
      titular: string;
      pago_movil: string;
      banco: string;
      instrucciones: string;
    } | null = null;
    let metodosPago: Array<{
      id: string;
      tipo: string;
      nombre: string;
      moneda: string;
      datos_json: unknown;
      instrucciones: string | null;
      orden: number;
    }> = [];
    let usdtRate: { tasa: number; fecha: string; fuente: string } | null = null;

    if (canPay) {
      const [content, metodosRes, liveUsdt] = await Promise.all([
        getSiteContent(),
        supabase
          .from("metodos_pago")
          .select("id, tipo, nombre, moneda, datos_json, instrucciones, orden")
          .eq("activo", true)
          .order("orden", { ascending: true })
          .order("created_at", { ascending: true }),
        data.tasa_usdt_ves != null ? Promise.resolve(null) : getUsdtVesRate(),
      ]);

      pago = {
        titular: content["pago.titular"] || (isCleanInstallation() ? resolveBrand(content).nombre : "Cari Salty Food"),
        pago_movil: content["pago.pago_movil"] || "",
        banco: content["pago.banco"] || "",
        instrucciones: content["pago.instrucciones"] || "",
      };

      if (!metodosRes.error && Array.isArray(metodosRes.data)) {
        metodosPago = metodosRes.data;
      }

      if (data.tasa_usdt_ves != null && Number(data.tasa_usdt_ves) > 0) {
        usdtRate = {
          tasa: Number(data.tasa_usdt_ves),
          fecha: data.created_at.slice(0, 10),
          fuente: "PEDIDO",
        };
      } else if (liveUsdt) {
        usdtRate = { tasa: liveUsdt.tasa, fecha: liveUsdt.fecha, fuente: liveUsdt.fuente };
      }
    }

    const fullPii = FULL_PII_ESTADOS.has(estado);

    let ajuste:
      | {
          lineas: { index: number; id: string; titulo: string; motivo: string }[];
          asked_at: string;
          sugerencias: Record<
            string,
            { id: string; titulo: string; precio: number }[]
          >;
        }
      | null = null;

    if (estado === "ajuste_pendiente") {
      const parsed = parseAjusteJson(data.ajuste_json);
      if (parsed) {
        const catalog = await getAllItemsForPricing();
        const byId = new Map(catalog.map((c) => [c.id, c]));
        const sugerencias: Record<string, { id: string; titulo: string; precio: number }[]> = {};
        for (const [key, ids] of Object.entries(parsed.sugerencias ?? {})) {
          sugerencias[key] = ids
            .map((id) => byId.get(id))
            .filter((row): row is NonNullable<typeof row> => Boolean(row && row.disponible))
            .map((row) => ({ id: row.id, titulo: row.titulo, precio: Number(row.precio) }));
        }
        // Fallback: if staff didn't suggest, offer a few other available items.
        for (const line of parsed.lineas) {
          const k = String(line.index);
          if ((sugerencias[k] ?? []).length > 0) continue;
          sugerencias[k] = catalog
            .filter((c) => c.disponible && c.id !== line.id)
            .slice(0, 6)
            .map((c) => ({ id: c.id, titulo: c.titulo, precio: Number(c.precio) }));
        }
        ajuste = {
          lineas: parsed.lineas,
          asked_at: parsed.asked_at,
          sugerencias,
        };
      }
    }

    // Durante la transición, quien posee un enlace antiguo puede cambiarlo por el seguro.
    const legacyToken = access.legacy ? await getPortalToken(supabase, { id: data.id }) : null;

    return new Response(
      JSON.stringify({
        ok: true,
        ...(legacyToken ? { portal_token: legacyToken } : {}),
        pedido: {
          codigo: data.codigo,
          estado: data.estado,
          estado_label: ESTADO_LABELS[estado] || data.estado,
          total_estimado: Number(data.total_estimado),
          total_bs: data.total_bs != null ? Number(data.total_bs) : null,
          tasa_usd_ves: data.tasa_usd_ves != null ? Number(data.tasa_usd_ves) : null,
          tasa_usdt_ves: data.tasa_usdt_ves != null ? Number(data.tasa_usdt_ves) : null,
          metodo_pago: data.metodo_pago ?? null,
          metodo_pago_id: data.metodo_pago_id ?? null,
          nombre_cliente: data.nombre_cliente,
          telefono: maskPhoneLike(data.telefono),
          tipo: data.tipo,
          retiro_tercero: Boolean(data.retiro_tercero),
          reparto_modo: data.reparto_modo ?? null,
          repartidor_asignado: Boolean(data.repartidor_id),
          zona_id: data.zona_id ?? null,
          espera: shouldShowPedidoEspera(estado)
            ? estimatePedidoEspera(data.tipo, data.zona_id)
            : null,
          mesa: data.mesa ?? null,
          direccion: maskAddress(data.direccion, fullPii),
          notas: data.notas,
          items_json: data.items_json,
          comprobante_url: data.comprobante_url ? true : false,
          created_at: data.created_at,
          motivo: data.motivo,
        },
        ajuste,
        pago,
        metodos_pago: metodosPago,
        usdt: usdtRate,
      }),
      { status: 200, headers },
    );
  } catch (err) {
    logError("api.pedidos.get", err, { codigo: params.codigo });
    return new Response(JSON.stringify({ ok: false, error: "Error interno" }), {
      status: 500,
      headers,
    });
  }
};
