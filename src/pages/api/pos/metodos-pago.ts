import type { APIRoute } from "astro";
import { createServiceClient } from "../../../lib/supabase/client";
import { authorizeStaff } from "../../../lib/staffAuth";

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

/**
 * Lightweight staff lookup of payment method labels (`id`, `nombre`, `tipo`, `moneda`)
 * so `/pos` and `/gm` can display the exact account a customer paid into (e.g.
 * "Pago Móvil Banesco") without exposing bank account details to non-GM roles.
 */
export const GET: APIRoute = async ({ request }) => {
  const auth = await authorizeStaff(request, ["gm", "recepcion"]);
  if (!auth.ok) {
    return new Response(JSON.stringify({ ok: false, error: auth.error }), {
      status: auth.status,
      headers: HEADERS,
    });
  }

  const supabase = createServiceClient();
  if (!supabase) {
    return new Response(JSON.stringify({ ok: false, error: "Backend no configurado" }), {
      status: 503,
      headers: HEADERS,
    });
  }

  const { data, error } = await supabase
    .from("metodos_pago")
    .select("id, nombre, tipo, moneda, activo")
    .order("orden", { ascending: true });

  if (error) {
    return new Response(JSON.stringify({ ok: false, error: "No se pudieron cargar métodos" }), {
      status: 500,
      headers: HEADERS,
    });
  }

  return new Response(JSON.stringify({ ok: true, metodos: data ?? [] }), {
    status: 200,
    headers: HEADERS,
  });
};
