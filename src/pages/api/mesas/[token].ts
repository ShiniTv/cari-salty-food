import type { APIRoute } from "astro";
import { createServiceClient } from "../../../lib/supabase/client";
import { formatMesaLabel } from "../../../lib/mesas";
import { checkRateLimitDurable } from "../../../lib/ratelimit";
import { getClientIp } from "../../../lib/orders";
import { logError } from "../../../lib/observability";

const HEADERS = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};

/** Public lookup of an active mesa by QR token — returns only display fields. */
export const GET: APIRoute = async ({ params, request }) => {
  try {
    const ip = getClientIp(request);
    if (!(await checkRateLimitDurable(`mesa-token:${ip}`, 60, 60_000))) {
      return new Response(JSON.stringify({ ok: false, error: "Demasiados intentos" }), {
        status: 429,
        headers: HEADERS,
      });
    }

    const token = (params.token || "").trim();
    if (!token || token.length < 8 || token.length > 64 || !/^[a-zA-Z0-9_-]+$/.test(token)) {
      return new Response(JSON.stringify({ ok: false, error: "Mesa no encontrada" }), {
        status: 404,
        headers: HEADERS,
      });
    }

    const supabase = createServiceClient();
    if (!supabase) {
      return new Response(JSON.stringify({ ok: false, error: "Servicio no configurado" }), {
        status: 503,
        headers: HEADERS,
      });
    }

    const { data, error } = await supabase
      .from("mesas")
      .select("id, numero, etiqueta, activa, qr_token")
      .eq("qr_token", token)
      .maybeSingle();

    if (error) {
      logError("api.mesas.token", error, { token: token.slice(0, 6) });
      return new Response(JSON.stringify({ ok: false, error: "No pudimos validar la mesa" }), {
        status: 502,
        headers: HEADERS,
      });
    }

    if (!data || !data.activa) {
      return new Response(JSON.stringify({ ok: false, error: "Mesa no encontrada" }), {
        status: 404,
        headers: HEADERS,
      });
    }

    return new Response(
      JSON.stringify({
        ok: true,
        mesa: {
          id: data.id,
          numero: data.numero,
          etiqueta: data.etiqueta,
          label: formatMesaLabel(data),
          token: data.qr_token,
        },
      }),
      { status: 200, headers: HEADERS },
    );
  } catch (err) {
    logError("api.mesas.token", err);
    return new Response(JSON.stringify({ ok: false, error: "Error interno" }), {
      status: 500,
      headers: HEADERS,
    });
  }
};
