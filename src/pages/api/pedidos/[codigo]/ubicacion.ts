import type { APIRoute } from "astro";
import { createServiceClient } from "../../../../lib/supabase/client";
import { getClientIp, type PedidoEstado } from "../../../../lib/orders";
import { checkRateLimitDurable } from "../../../../lib/ratelimit";
import { logError } from "../../../../lib/observability";
import { isValidPedidoCodigo } from "../../../../lib/portalPrivacy";
import { firstName, publicTracking } from "../../../../lib/reparto";
import { isValidLatLng } from "../../../../lib/geo";

/**
 * Customer tracker for a delivery. The order code is the only credential, the same as the
 * portal. Returns the courier's first name and a rounded position, and only while the order
 * is on the road. Exact coordinates and any other courier data never reach the browser.
 */
export const GET: APIRoute = async ({ params, request }) => {
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  };

  try {
    const ip = getClientIp(request);
    if (!(await checkRateLimitDurable(`pedido-ubicacion:${ip}`, 60, 60_000))) {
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

    const { data: pedido, error } = await supabase
      .from("pedidos")
      .select("codigo, estado, tipo, repartidor_id, lat, lng")
      .eq("codigo", codigo)
      .maybeSingle();
    if (error || !pedido) {
      return new Response(JSON.stringify({ ok: false, error: "Pedido no encontrado" }), {
        status: 404,
        headers,
      });
    }

    const estado = pedido.estado as PedidoEstado;
    const repartidorId = pedido.repartidor_id ?? null;

    let ubicacion: { en_turno: boolean; lat: number; lng: number; updated_at: string } | null = null;
    let repartidorNombre: string | null = null;

    if (repartidorId && pedido.tipo === "delivery" && estado === "en_camino") {
      const [ubi, perfil] = await Promise.all([
        supabase
          .from("repartidor_ubicaciones")
          .select("en_turno, lat, lng, updated_at")
          .eq("user_id", repartidorId)
          .maybeSingle(),
        supabase.from("profiles").select("display_name").eq("user_id", repartidorId).maybeSingle(),
      ]);
      ubicacion = ubi.data ?? null;
      repartidorNombre = firstName(perfil.data?.display_name);
    }

    const tracking = publicTracking({
      estado,
      tipo: pedido.tipo,
      repartidorId,
      ubicacion,
    });

    // Solo devolver el pin del cliente mientras la entrega está activamente en camino.
    const destino =
      pedido.tipo === "delivery" &&
      estado === "en_camino" &&
      pedido.lat != null &&
      pedido.lng != null
        ? { lat: Number(pedido.lat), lng: Number(pedido.lng) }
        : null;

    return new Response(
      JSON.stringify({
        ok: true,
        tracking: {
          state: tracking.state,
          repartidor: tracking.state === "no_disponible" ? null : { nombre: repartidorNombre },
          position: tracking.position,
          updated_at: tracking.updated_at,
          destino: isValidLatLng(destino) ? destino : null,
        },
      }),
      { status: 200, headers },
    );
  } catch (err) {
    logError("api.pedidos.ubicacion", err, { codigo: params.codigo });
    return new Response(JSON.stringify({ ok: false, error: "Error interno" }), {
      status: 500,
      headers,
    });
  }
};
