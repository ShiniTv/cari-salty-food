import type { APIRoute } from "astro";
import { z } from "zod";
import { createServiceClient } from "../../../lib/supabase/client";
import { authorizeStaff } from "../../../lib/staffAuth";
import { checkRateLimitDurable } from "../../../lib/ratelimit";
import { logError } from "../../../lib/observability";
import { MAX_PEDIDOS_POR_REPARTIDOR } from "../../../lib/reparto";

const bodySchema = z.object({ pedido_id: z.uuid() });

/**
 * "Tomar pedido": a courier on shift claims a ready delivery nobody has taken.
 * The claim is one conditional UPDATE (`repartidor_id is null`), so when two couriers tap
 * the same order only the first one wins; the other gets 409.
 */
export const POST: APIRoute = async ({ request }) => {
  const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
  const json = (status: number, body: Record<string, unknown>) =>
    new Response(JSON.stringify(body), { status, headers });

  try {
    const auth = await authorizeStaff(request, ["repartidor"]);
    if (!auth.ok) return json(auth.status, { ok: false, error: auth.error });

    if (!(await checkRateLimitDurable(`reparto-tomar:${auth.userId}`, 30, 60_000))) {
      return json(429, { ok: false, error: "Demasiados intentos. Esperá un momento." });
    }

    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return json(400, { ok: false, error: "Pedido inválido" });

    const supabase = createServiceClient();
    if (!supabase) return json(503, { ok: false, error: "Servicio no configurado" });

    const { data: rpcRows, error: rpcErr } = await supabase.rpc("claim_reparto_pedido", {
      p_pedido_id: parsed.data.pedido_id,
      p_repartidor_id: auth.userId,
      p_max_activos: MAX_PEDIDOS_POR_REPARTIDOR,
    });

    if (!rpcErr && Array.isArray(rpcRows) && rpcRows.length > 0) {
      const row = rpcRows[0];
      if (!row.ok) {
        if (row.reason === "off_shift") {
          return json(409, { ok: false, error: "Activá tu turno para tomar pedidos." });
        }
        if (row.reason === "max_reached") {
          return json(409, {
            ok: false,
            error: `Ya tenés ${MAX_PEDIDOS_POR_REPARTIDOR} entregas activas. Terminá una antes de tomar otra.`,
          });
        }
        return json(409, { ok: false, error: "Ese pedido ya lo tomó otro repartidor o ya no está listo." });
      }
      return json(200, { ok: true, codigo: row.codigo });
    }

    // Fallback si la migración del RPC aún no se aplicó.
    if (
      rpcErr &&
      rpcErr.code !== "42883" &&
      rpcErr.code !== "PGRST202" &&
      !rpcErr.message.toLowerCase().includes("claim_reparto_pedido")
    ) {
      throw rpcErr;
    }

    const { data: turno } = await supabase
      .from("repartidor_ubicaciones")
      .select("en_turno")
      .eq("user_id", auth.userId)
      .maybeSingle();
    if (!turno?.en_turno) {
      return json(409, { ok: false, error: "Activá tu turno para tomar pedidos." });
    }

    const { count: enCurso, error: countErr } = await supabase
      .from("pedidos")
      .select("id", { count: "exact", head: true })
      .eq("repartidor_id", auth.userId)
      .in("estado", ["listo", "en_camino"]);
    if (countErr) throw countErr;
    if ((enCurso ?? 0) >= MAX_PEDIDOS_POR_REPARTIDOR) {
      return json(409, {
        ok: false,
        error: `Ya tenés ${MAX_PEDIDOS_POR_REPARTIDOR} entregas activas. Terminá una antes de tomar otra.`,
      });
    }

    const profileRes = await supabase
      .from("profiles")
      .select("alcance_reparto")
      .eq("user_id", auth.userId)
      .maybeSingle();
    const alcance = profileRes.error ? "local" : profileRes.data?.alcance_reparto === "externo" ? "externo" : "local";

    let claim = supabase
      .from("pedidos")
      .update({ repartidor_id: auth.userId, asignado_at: new Date().toISOString() })
      .eq("id", parsed.data.pedido_id)
      .eq("tipo", "delivery")
      .eq("estado", "listo")
      .is("repartidor_id", null)
      .not("pagado_at", "is", null);
    claim = alcance === "externo" ? claim.eq("reparto_modo", "externo") : claim.or("reparto_modo.is.null,reparto_modo.eq.local");
    let { data, error } = await claim.select("id, codigo");
    if (error && alcance === "local") {
      const fallback = await supabase
        .from("pedidos")
        .update({ repartidor_id: auth.userId, asignado_at: new Date().toISOString() })
        .eq("id", parsed.data.pedido_id)
        .eq("tipo", "delivery")
        .eq("estado", "listo")
        .is("repartidor_id", null)
        .not("pagado_at", "is", null)
        .select("id, codigo");
      data = fallback.data;
      error = fallback.error;
    }
    if (error) throw error;

    if (!data?.length) {
      return json(409, { ok: false, error: "Ese pedido ya lo tomó otro repartidor o ya no está listo." });
    }

    return json(200, { ok: true, codigo: data[0].codigo });
  } catch (err) {
    logError("api.reparto.tomar", err);
    return json(500, { ok: false, error: "Error interno" });
  }
};
