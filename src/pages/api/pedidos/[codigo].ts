import type { APIRoute } from "astro";
import { createServiceClient } from "../../../lib/supabase/client";
import { ESTADO_LABELS, type PedidoEstado } from "../../../lib/orders";
import { getSiteContent } from "../../../lib/catalog";

export const GET: APIRoute = async ({ params }) => {
  const headers = { "Content-Type": "application/json" };
  const codigo = (params.codigo || "").toUpperCase().trim();
  if (!codigo || !/^CARI-[A-Z0-9]{4}$/.test(codigo)) {
    return new Response(JSON.stringify({ ok: false, error: "Código inválido" }), { status: 400, headers });
  }

  const supabase = createServiceClient();
  if (!supabase) {
    return new Response(JSON.stringify({ ok: false, error: "Servicio no configurado" }), { status: 503, headers });
  }

  const { data, error } = await supabase.from("pedidos").select("*").eq("codigo", codigo).maybeSingle();
  if (error || !data) {
    return new Response(JSON.stringify({ ok: false, error: "Pedido no encontrado" }), { status: 404, headers });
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
        telefono: data.telefono,
        tipo: data.tipo,
        direccion: data.direccion,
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
};
