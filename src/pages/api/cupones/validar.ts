import type { APIRoute } from "astro";
import { z } from "zod";
import { createServiceClient } from "../../../lib/supabase/client";
import { evaluateCupon, normalizeCuponCodigo, type CuponRow } from "../../../lib/cupones";
import { getClientIp } from "../../../lib/orders";
import { checkRateLimitDurable } from "../../../lib/ratelimit";

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

const validateBodySchema = z.object({
  codigo: z.string().min(1).max(40),
  subtotal: z.number().nonnegative().max(100_000),
});

/**
 * POST /api/cupones/validar
 * Public, rate-limited endpoint to preview a coupon code against the current cart subtotal.
 * Never lists coupons; only evaluates one specific code.
 */
export const POST: APIRoute = async ({ request }) => {
  const ip = getClientIp(request);
  if (!(await checkRateLimitDurable(`cupon:${ip}`, 25, 60_000))) {
    return new Response(
      JSON.stringify({ ok: false, error: "Demasiados intentos. Probá en un minuto." }),
      { status: 429, headers: HEADERS },
    );
  }

  const raw = await request.json().catch(() => null);
  const parsed = validateBodySchema.safeParse(raw);
  if (!parsed.success) {
    return new Response(JSON.stringify({ ok: false, error: "Ingresá un código de cupón válido" }), {
      status: 400,
      headers: HEADERS,
    });
  }

  const codigo = normalizeCuponCodigo(parsed.data.codigo);
  if (codigo.length < 3) {
    return new Response(JSON.stringify({ ok: false, error: "Código de cupón inválido" }), {
      status: 400,
      headers: HEADERS,
    });
  }

  const supabase = createServiceClient();
  if (!supabase) {
    return new Response(JSON.stringify({ ok: false, error: "Cupón no disponible" }), {
      status: 503,
      headers: HEADERS,
    });
  }

  const { data, error } = await supabase
    .from("cupones")
    .select("*")
    .eq("codigo", codigo)
    .maybeSingle();

  if (error || !data) {
    return new Response(JSON.stringify({ ok: false, error: "Cupón no encontrado" }), {
      status: 404,
      headers: HEADERS,
    });
  }

  const cupon = data as unknown as CuponRow;
  const evalRes = evaluateCupon(cupon, parsed.data.subtotal);
  if (!evalRes.valid) {
    return new Response(JSON.stringify({ ok: false, error: evalRes.reason }), {
      status: 400,
      headers: HEADERS,
    });
  }

  return new Response(
    JSON.stringify({
      ok: true,
      codigo: cupon.codigo,
      descripcion: cupon.descripcion,
      tipo: cupon.tipo,
      valor: Number(cupon.valor),
      minimo_usd: Number(cupon.minimo_usd),
      descuento_usd: evalRes.descuento_usd,
      label: evalRes.label,
    }),
    { status: 200, headers: HEADERS },
  );
};
