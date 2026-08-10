import type { APIRoute } from "astro";
import { createServiceClient } from "../../lib/supabase/client";
import { getAllItemsForPricing } from "../../lib/catalog";
import {
  generatePedidoCodigo,
  getClientIp,
  pedidoRequestSchema,
  recalculatePedido,
} from "../../lib/orders";
import { checkRateLimitDurable } from "../../lib/ratelimit";
import { getUsdVesRate, toVes } from "../../lib/rates";

export const POST: APIRoute = async ({ request }) => {
  const headers = { "Content-Type": "application/json" };

  try {
    const ip = getClientIp(request);
    if (!(await checkRateLimitDurable(`pedido:${ip}`, 15, 60_000))) {
      return new Response(JSON.stringify({ ok: false, error: "Demasiados intentos. Probá en un minuto." }), {
        status: 429,
        headers,
      });
    }

    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > 32_000) {
      return new Response(JSON.stringify({ ok: false, error: "Payload demasiado grande" }), {
        status: 413,
        headers,
      });
    }

    const raw = await request.json();
    const parsed = pedidoRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return new Response(JSON.stringify({ ok: false, error: "payload inválido" }), {
        status: 400,
        headers,
      });
    }

    const body = parsed.data;
    if (body.tipo === "delivery" && !body.direccion?.trim()) {
      return new Response(JSON.stringify({ ok: false, error: "Dirección requerida para delivery" }), {
        status: 400,
        headers,
      });
    }

    const catalog = await getAllItemsForPricing();
    const priced = recalculatePedido(body.items_json, catalog);
    if (!priced.ok) {
      return new Response(JSON.stringify({ ok: false, error: priced.error }), {
        status: 400,
        headers,
      });
    }

    const rate = await getUsdVesRate();
    const totalBs = rate ? toVes(priced.total, rate.tasa) : null;

    const codigo = generatePedidoCodigo();
    const supabase = createServiceClient();
    if (!supabase) {
      return new Response(
        JSON.stringify({
          ok: true,
          stored: false,
          codigo,
          total: priced.total,
          total_bs: totalBs,
          tasa_usd_ves: rate?.tasa ?? null,
          items: priced.items,
        }),
        { status: 200, headers },
      );
    }

    let inserted: { id: string; codigo: string } | null = null;
    let lastError: string | null = null;

    for (let attempt = 0; attempt < 4; attempt++) {
      const code = attempt === 0 ? codigo : generatePedidoCodigo();
      const { data, error } = await supabase
        .from("pedidos")
        .insert({
          codigo: code,
          items_json: priced.items,
          total_estimado: priced.total,
          total_bs: totalBs,
          tasa_usd_ves: rate?.tasa ?? null,
          nombre_cliente: body.nombre_cliente,
          telefono: body.telefono,
          notas: body.notas ?? null,
          tipo: body.tipo,
          direccion: body.tipo === "delivery" ? body.direccion : null,
          estado: "nuevo",
        })
        .select("id, codigo")
        .single();

      if (!error && data) {
        inserted = data as { id: string; codigo: string };
        break;
      }
      lastError = error?.message || "insert failed";
      const isDup =
        error?.code === "23505" ||
        Boolean(error?.message?.includes("pedidos_codigo") || error?.message?.toLowerCase().includes("duplicate"));
      if (!isDup) break;
    }

    if (!inserted) {
      // DB may lack migration yet — still return codigo so checkout UX continues
      return new Response(
        JSON.stringify({
          ok: true,
          stored: false,
          codigo,
          total: priced.total,
          total_bs: totalBs,
          tasa_usd_ves: rate?.tasa ?? null,
          error: lastError,
        }),
        { status: 200, headers },
      );
    }

    return new Response(
      JSON.stringify({
        ok: true,
        stored: true,
        id: inserted.id,
        codigo: inserted.codigo,
        total: priced.total,
        total_bs: totalBs,
        tasa_usd_ves: rate?.tasa ?? null,
      }),
      { status: 200, headers },
    );
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "Error interno" }), {
      status: 500,
      headers,
    });
  }
};
