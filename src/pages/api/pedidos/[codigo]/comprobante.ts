import type { APIRoute } from "astro";
import { createServiceClient } from "../../../../lib/supabase/client";
import { checkRateLimit, getClientIp } from "../../../../lib/orders";

const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
const MAX_BYTES = 5 * 1024 * 1024;

export const POST: APIRoute = async ({ params, request }) => {
  const headers = { "Content-Type": "application/json" };
  const codigo = (params.codigo || "").toUpperCase().trim();
  if (!codigo) {
    return new Response(JSON.stringify({ ok: false, error: "Código inválido" }), { status: 400, headers });
  }

  const ip = getClientIp(request);
  if (!checkRateLimit(`comprobante:${ip}`, 10, 60_000)) {
    return new Response(JSON.stringify({ ok: false, error: "Demasiados intentos" }), { status: 429, headers });
  }

  const supabase = createServiceClient();
  if (!supabase) {
    return new Response(JSON.stringify({ ok: false, error: "Servicio no configurado" }), { status: 503, headers });
  }

  const { data: pedido, error: findErr } = await supabase
    .from("pedidos")
    .select("id, estado")
    .eq("codigo", codigo)
    .maybeSingle();

  if (findErr || !pedido) {
    return new Response(JSON.stringify({ ok: false, error: "Pedido no encontrado" }), { status: 404, headers });
  }

  if (pedido.estado !== "esperando_pago" && pedido.estado !== "pago_en_revision") {
    return new Response(JSON.stringify({ ok: false, error: "Este pedido no admite comprobante ahora" }), {
      status: 400,
      headers,
    });
  }

  const form = await request.formData();
  const file = form.get("file");
  const referencia = String(form.get("referencia") || "").slice(0, 80);

  if (!(file instanceof File)) {
    return new Response(JSON.stringify({ ok: false, error: "Archivo requerido" }), { status: 400, headers });
  }
  if (!ALLOWED.has(file.type)) {
    return new Response(JSON.stringify({ ok: false, error: "Formato no permitido (jpg, png, webp, pdf)" }), {
      status: 400,
      headers,
    });
  }
  if (file.size > MAX_BYTES) {
    return new Response(JSON.stringify({ ok: false, error: "Archivo máximo 5MB" }), { status: 400, headers });
  }

  const ext = file.name.split(".").pop()?.toLowerCase() || "bin";
  const path = `${codigo}/${Date.now()}.${ext}`;
  const buffer = new Uint8Array(await file.arrayBuffer());

  const { error: upErr } = await supabase.storage.from("payment-proofs").upload(path, buffer, {
    contentType: file.type,
    upsert: true,
  });
  if (upErr) {
    return new Response(JSON.stringify({ ok: false, error: upErr.message }), { status: 500, headers });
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
    return new Response(JSON.stringify({ ok: false, error: updErr.message }), { status: 500, headers });
  }

  return new Response(JSON.stringify({ ok: true, estado: "pago_en_revision" }), { status: 200, headers });
};
