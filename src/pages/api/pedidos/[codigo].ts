import type { APIRoute } from "astro";
import { createServiceClient } from "../../../lib/supabase/client";
import { ESTADO_LABELS, getClientIp, type PedidoEstado } from "../../../lib/orders";
import { getSiteContent } from "../../../lib/catalog";
import { checkRateLimitDurable } from "../../../lib/ratelimit";
import { logError } from "../../../lib/observability";
import { isValidPedidoCodigo, maskPhoneLike } from "../../../lib/portalPrivacy";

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
  const headers = { "Content-Type": "application/json" };

  try {
    const ip = getClientIp(request);
    if (!(await checkRateLimitDurable(`pedido-get:${ip}`, 30, 60_000))) {
      return new Response(JSON.stringify({ ok: false, error: "Demasiados intentos. Probá en un minuto." }), {
        status: 429,
        headers,
      });
    }

    const codigo = (params.codigo || "").toUpperCase().trim();
    if (!codigo || !isValidPedidoCodigo(codigo)) {
      return new Response(JSON.stringify({ ok: false, error: "Pedido no encontrado" }), {
        status: 404,
        headers,
      });
    }

    const supabase = createServiceClient();
    if (!supabase) {
      return new Response(JSON.stringify({ ok: false, error: "Servicio no configurado" }), {
        status: 503,
        headers,
      });
    }

    const { data, error } = await supabase.from("pedidos").select("*").eq("codigo", codigo).maybeSingle();
    if (error || !data) {
      return new Response(JSON.stringify({ ok: false, error: "Pedido no encontrado" }), {
        status: 404,
        headers,
      });
    }

    const content = await getSiteContent();
    const pago =
      data.estado === "esperando_pago" || data.estado === "pago_en_revision" || data.estado === "pagado"
        ? {
            titular: content["pago.titular"] || "Cari Salty Food",
            pago_movil: content["pago.pago_movil"] || "",
            banco: content["pago.banco"] || "",
            instrucciones: content["pago.instrucciones"] || "",
          }
        : null;

    const estado = data.estado as PedidoEstado;
    const fullPii = FULL_PII_ESTADOS.has(estado);

    return new Response(
      JSON.stringify({
        ok: true,
        pedido: {
          codigo: data.codigo,
          estado: data.estado,
          estado_label: ESTADO_LABELS[estado] || data.estado,
          total_estimado: Number(data.total_estimado),
          total_bs: data.total_bs != null ? Number(data.total_bs) : null,
          tasa_usd_ves: data.tasa_usd_ves != null ? Number(data.tasa_usd_ves) : null,
          nombre_cliente: data.nombre_cliente,
          telefono: maskPhoneLike(data.telefono),
          tipo: data.tipo,
          direccion: maskAddress(data.direccion, fullPii),
          notas: data.notas,
          items_json: data.items_json,
          comprobante_url: data.comprobante_url ? true : false,
          created_at: data.created_at,
          motivo: data.motivo,
        },
        pago,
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
