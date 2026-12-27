import type { APIRoute } from "astro";
import { z } from "zod";
import { authorizeStaff } from "../../../../lib/staffAuth";
import { createServiceClient } from "../../../../lib/supabase/client";
import { checkRateLimitDurable } from "../../../../lib/ratelimit";
import { getPortalToken } from "../../../../lib/portalAccess";
import { isValidPedidoCodigo } from "../../../../lib/portalPrivacy";
import { logError } from "../../../../lib/observability";

const schema = z.object({
  codigo: z
    .string()
    .trim()
    .toUpperCase()
    .refine((value) => isValidPedidoCodigo(value), "Código inválido"),
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}

/** Returns a secure customer link to reception or an administrator with MFA. */
export const POST: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizeStaff(request, ["gm", "recepcion"]);
    if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
    if (!(await checkRateLimitDurable(`pos-enlace:${auth.userId}`, 60, 60_000))) {
      return json({ ok: false, error: "Demasiadas solicitudes. Probá en un minuto." }, 429);
    }
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return json({ ok: false, error: "Código inválido" }, 400);

    const supabase = createServiceClient();
    if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

    const { data: pedido, error } = await supabase
      .from("pedidos")
      .select("id, codigo")
      .eq("codigo", parsed.data.codigo)
      .maybeSingle();
    if (error) {
      logError("api.pos.enlace.lookup", error);
      return json({ ok: false, error: "No se pudo obtener el enlace" }, 502);
    }
    if (!pedido) return json({ ok: false, error: "Pedido no encontrado" }, 404);

    const token = await getPortalToken(supabase, { id: pedido.id });
    if (!token) return json({ ok: false, error: "No se pudo obtener el enlace" }, 503);
    return json({ ok: true, codigo: pedido.codigo, path: `/pedido/${token}` });
  } catch (err) {
    logError("api.pos.enlace", err);
    return json({ ok: false, error: "Error interno" }, 500);
  }
};
