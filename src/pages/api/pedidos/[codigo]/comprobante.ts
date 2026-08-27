import type { APIRoute } from "astro";
import { createServiceClient } from "../../../../lib/supabase/client";
import { getClientIp } from "../../../../lib/orders";
import { checkRateLimitDurable } from "../../../../lib/ratelimit";
import { extForMime, sniffProofMime } from "../../../../lib/fileMagic";
import { logError } from "../../../../lib/observability";

const CODIGO_RE = /^CARI-[A-Z0-9]{4}$/;
const MAX_BYTES = 5 * 1024 * 1024;

export const POST: APIRoute = async ({ params, request }) => {
  const headers = { "Content-Type": "application/json" };

  try {
    const codigo = (params.codigo || "").toUpperCase().trim();
    if (!codigo || !CODIGO_RE.test(codigo)) {
      return new Response(JSON.stringify({ ok: false, error: "Código inválido" }), {
        status: 400,
        headers,
      });
    }

    const ip = getClientIp(request);
    if (!(await checkRateLimitDurable(`comprobante:${ip}`, 10, 60_000))) {
      return new Response(JSON.stringify({ ok: false, error: "Demasiados intentos" }), {
        status: 429,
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

    const { data: pedido, error: findErr } = await supabase
      .from("pedidos")
      .select("id, estado, comprobante_url")
      .eq("codigo", codigo)
      .maybeSingle();

    if (findErr || !pedido) {
      return new Response(JSON.stringify({ ok: false, error: "Pedido no encontrado" }), {
        status: 404,
        headers,
      });
    }

    if (pedido.estado !== "esperando_pago" && pedido.estado !== "pago_en_revision") {
      return new Response(JSON.stringify({ ok: false, error: "Este pedido no admite comprobante ahora" }), {
        status: 400,
        headers,
      });
    }

    // Do not overwrite an existing proof (prevents spoofing a real upload)
    if (pedido.comprobante_url && pedido.estado === "pago_en_revision") {
      return new Response(
        JSON.stringify({
          ok: false,
          error: "Ya hay un comprobante en revisión. Esperá la confirmación del local.",
        }),
        { status: 409, headers },
      );
    }

    const form = await request.formData();
    const file = form.get("file");
    const referencia = String(form.get("referencia") || "").slice(0, 80);

    if (!(file instanceof File)) {
      return new Response(JSON.stringify({ ok: false, error: "Archivo requerido" }), {
        status: 400,
        headers,
      });
    }
    if (file.size > MAX_BYTES) {
      return new Response(JSON.stringify({ ok: false, error: "Archivo máximo 5MB" }), {
        status: 400,
        headers,
      });
    }

    const buffer = new Uint8Array(await file.arrayBuffer());
    const mime = sniffProofMime(buffer);
    if (!mime) {
      return new Response(
        JSON.stringify({ ok: false, error: "Formato no permitido (jpg, png, webp, pdf)" }),
        { status: 400, headers },
      );
    }

    const ext = extForMime(mime);
    const path = `${codigo}/${Date.now()}.${ext}`;

    const { error: upErr } = await supabase.storage.from("payment-proofs").upload(path, buffer, {
      contentType: mime,
      upsert: false,
    });
    if (upErr) {
      logError("api.comprobante.upload", upErr, { codigo });
      return new Response(JSON.stringify({ ok: false, error: upErr.message }), {
        status: 500,
        headers,
      });
    }

    const { error: updErr } = await supabase
      .from("pedidos")
      .update({
        comprobante_url: path,
        comprobante_at: new Date().toISOString(),
        pago_referencia: referencia || null,
        estado: "pago_en_revision",
      })
      .eq("id", pedido.id);

    if (updErr) {
      logError("api.comprobante.update", updErr, { codigo, path });
      // Upload already landed — remove the orphan so the order isn't stuck with a
      // dead storage object the customer can't replace after a failed estado flip.
      const { error: rmErr } = await supabase.storage.from("payment-proofs").remove([path]);
      if (rmErr) logError("api.comprobante.orphan_cleanup", rmErr, { codigo, path });
      return new Response(JSON.stringify({ ok: false, error: updErr.message }), {
        status: 500,
        headers,
      });
    }

    return new Response(JSON.stringify({ ok: true, estado: "pago_en_revision" }), {
      status: 200,
      headers,
    });
  } catch (err) {
    logError("api.comprobante", err, { codigo: params.codigo });
    return new Response(JSON.stringify({ ok: false, error: "Error interno" }), {
      status: 500,
      headers,
    });
  }
};
