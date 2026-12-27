import type { APIRoute } from "astro";
import { createServiceClient } from "../../../lib/supabase/client";
import { authorizeStaff } from "../../../lib/staffAuth";
import { checkRateLimitDurable } from "../../../lib/ratelimit";
import { logError } from "../../../lib/observability";
import { alcanceDe, vistaDisponibleExterna } from "../../../lib/entrega";

/**
 * Delivery orders that are ready and nobody has taken yet. Only on-shift couriers see them.
 * Local couriers see the address. External couriers see it only after they take the order.
 * Phone and customer name stay hidden until then.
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

    const [{ data: turno }, profileRes] = await Promise.all([
      supabase.from("repartidor_ubicaciones").select("en_turno").eq("user_id", auth.userId).maybeSingle(),
      supabase.from("profiles").select("alcance_reparto").eq("user_id", auth.userId).maybeSingle(),
    ]);
    if (!turno?.en_turno) {
      return new Response(JSON.stringify({ ok: true, en_turno: false, disponibles: [] }), { status: 200, headers });
    }

    const alcance = profileRes.error ? "local" : alcanceDe(profileRes.data?.alcance_reparto);
    let query = supabase
      .from("pedidos")
      .select("id, codigo, direccion, referencia, lat, lng, total_estimado, items_json, created_at, reparto_modo")
      .eq("tipo", "delivery")
      .eq("estado", "listo")
      .is("repartidor_id", null)
      .not("pagado_at", "is", null)
      .order("created_at", { ascending: true })
      .limit(20);
    query = alcance === "externo" ? query.eq("reparto_modo", "externo") : query.or("reparto_modo.is.null,reparto_modo.eq.local");

    let { data, error } = await query;
    if (error) {
      const fallback = await supabase
        .from("pedidos")
        .select("id, codigo, direccion, referencia, lat, lng, total_estimado, items_json, created_at")
        .eq("tipo", "delivery")
        .eq("estado", "listo")
        .is("repartidor_id", null)
        .not("pagado_at", "is", null)
        .order("created_at", { ascending: true })
        .limit(20);
      if (fallback.error) throw fallback.error;
      if (alcance === "externo") {
        return new Response(JSON.stringify({ ok: true, en_turno: true, disponibles: [] }), { status: 200, headers });
      }
      data = (fallback.data ?? []).map((p) => ({ ...p, reparto_modo: "local" as const }));
      error = null;
    }

    const disponibles = (data ?? []).map((p) => {
      const items = Array.isArray(p.items_json)
        ? (p.items_json as { qty?: number }[]).reduce((n, l) => n + (l.qty || 0), 0)
        : 0;
      if (alcance === "externo") {
        return vistaDisponibleExterna({
          id: p.id,
          codigo: p.codigo,
          referencia: p.referencia,
          items_json: p.items_json,
          created_at: p.created_at,
        });
      }
      return {
        id: p.id,
        codigo: p.codigo,
        direccion: p.direccion,
        referencia: p.referencia,
        lat: p.lat,
        lng: p.lng,
        total_estimado: Number(p.total_estimado),
        items,
        created_at: p.created_at,
        envio_cliente: false,
      };
    });

    return new Response(JSON.stringify({ ok: true, en_turno: true, disponibles }), { status: 200, headers });
  } catch (err) {
    logError("api.reparto.disponibles", err);
    return new Response(JSON.stringify({ ok: false, error: "Error interno" }), { status: 500, headers });
  }
};
