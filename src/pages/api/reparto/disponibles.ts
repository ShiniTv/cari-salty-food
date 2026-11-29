import type { APIRoute } from "astro";
import { createServiceClient } from "../../../lib/supabase/client";
import { authorizeStaff } from "../../../lib/staffAuth";
import { checkRateLimitDurable } from "../../../lib/ratelimit";
import { logError } from "../../../lib/observability";

/**
 * Delivery orders that are ready and nobody has taken yet. Only on-shift couriers see them.
 * Phone and customer name stay hidden until a courier takes the order (POST /api/reparto/tomar).
 */
export const GET: APIRoute = async ({ request }) => {
  const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };

  try {
    const auth = await authorizeStaff(request, ["repartidor"]);
    if (!auth.ok) {
      return new Response(JSON.stringify({ ok: false, error: auth.error }), { status: auth.status, headers });
    }

    if (!(await checkRateLimitDurable(`reparto-disponibles:${auth.userId}`, 120, 60_000))) {
      return new Response(JSON.stringify({ ok: false, error: "Demasiadas consultas. Esperá un momento." }), {
        status: 429,
        headers,
      });
    }

    const supabase = createServiceClient();
    if (!supabase) {
      return new Response(JSON.stringify({ ok: false, error: "Servicio no configurado" }), { status: 503, headers });
    }

    const { data: turno } = await supabase
      .from("repartidor_ubicaciones")
      .select("en_turno")
      .eq("user_id", auth.userId)
      .maybeSingle();
    if (!turno?.en_turno) {
      return new Response(JSON.stringify({ ok: true, en_turno: false, disponibles: [] }), { status: 200, headers });
    }

    const { data, error } = await supabase
      .from("pedidos")
      .select("id, codigo, direccion, referencia, lat, lng, total_estimado, items_json, created_at")
      .eq("tipo", "delivery")
      .eq("estado", "listo")
      .is("repartidor_id", null)
      .order("created_at", { ascending: true })
      .limit(20);
    if (error) throw error;

    const disponibles = (data ?? []).map((p) => ({
      id: p.id,
      codigo: p.codigo,
      direccion: p.direccion,
      referencia: p.referencia,
      lat: p.lat,
      lng: p.lng,
      total_estimado: Number(p.total_estimado),
      items: Array.isArray(p.items_json)
        ? (p.items_json as { qty?: number }[]).reduce((n, l) => n + (l.qty || 0), 0)
        : 0,
      created_at: p.created_at,
    }));

    return new Response(JSON.stringify({ ok: true, en_turno: true, disponibles }), { status: 200, headers });
  } catch (err) {
    logError("api.reparto.disponibles", err);
    return new Response(JSON.stringify({ ok: false, error: "Error interno" }), { status: 500, headers });
  }
};
