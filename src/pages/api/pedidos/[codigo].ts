import type { APIRoute } from "astro";
import { createServiceClient } from "../../../lib/supabase/client";
import { ESTADO_LABELS, getClientIp, type PedidoEstado } from "../../../lib/orders";
import { getSiteContent } from "../../../lib/catalog";
import { checkRateLimitDurable } from "../../../lib/ratelimit";
import { logError } from "../../../lib/observability";
import { isValidPedidoCodigo, maskPhoneLike } from "../../../lib/portalPrivacy";
import { getUsdtVesRate } from "../../../lib/rates";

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
        titular: content["pago.titular"] || "Cari Salty Food",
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
          tasa_usdt_ves: data.tasa_usdt_ves != null ? Number(data.tasa_usdt_ves) : null,
          metodo_pago: data.metodo_pago ?? null,
          metodo_pago_id: data.metodo_pago_id ?? null,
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
