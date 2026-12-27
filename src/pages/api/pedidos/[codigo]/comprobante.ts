import type { APIRoute } from "astro";
import { portalErrorResponse, precheckPortal, resolvePortalAccess } from "../../../../lib/portalAccess";
import { createServiceClient } from "../../../../lib/supabase/client";
import { getClientIp } from "../../../../lib/orders";
import { checkRateLimitDurable } from "../../../../lib/ratelimit";
import { extForMime, sniffProofMime } from "../../../../lib/fileMagic";
import { logError } from "../../../../lib/observability";
import { getUsdtVesRate } from "../../../../lib/rates";
import { z } from "zod";

const UUID_SCHEMA = z.uuid();
const MAX_BYTES = 5 * 1024 * 1024;

export const POST: APIRoute = async ({ params, request }) => {
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  };

  try {
    const invalid = precheckPortal(params.codigo, 400);
    if (invalid) return invalid;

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

    const access = await resolvePortalAccess(supabase, params.codigo);
    if (!access.ok) return portalErrorResponse(access.status, access.error);
    const codigo = access.codigo;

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

    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > 7 * 1024 * 1024) {
      return new Response(JSON.stringify({ ok: false, error: "Archivo máximo 5MB" }), {
        status: 413,
        headers,
      });
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return new Response(JSON.stringify({ ok: false, error: "Solicitud multipart inválida" }), {
        status: 400,
        headers,
      });
    }
    const file = form.get("file");
    const referencia = String(form.get("referencia") || "").trim().slice(0, 80);
    const rawMetodoId = String(form.get("metodo_pago_id") || "").trim();
    const metodoId = UUID_SCHEMA.safeParse(rawMetodoId).success ? rawMetodoId : null;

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
      return new Response(JSON.stringify({ ok: false, error: "No pudimos guardar el comprobante" }), {
        status: 500,
        headers,
      });
    }

    let resolvedMetodoId: string | null = null;
    let resolvedMetodoTipo: string | null = null;
    let snapshotUsdtRate: number | null = null;

    if (metodoId) {
      const { data: metodo } = await supabase
        .from("metodos_pago")
        .select("id, tipo, moneda")
        .eq("id", metodoId)
        .eq("activo", true)
        .maybeSingle();
      if (metodo) {
        resolvedMetodoId = metodo.id;
        resolvedMetodoTipo = metodo.tipo;
        if (metodo.moneda === "USDT") {
          const liveUsdt = await getUsdtVesRate();
          if (liveUsdt && liveUsdt.tasa > 0) snapshotUsdtRate = liveUsdt.tasa;
        }
      }
    }

    let updateQuery = supabase
      .from("pedidos")
      .update({
        comprobante_url: path,
        comprobante_at: new Date().toISOString(),
        pago_referencia: referencia || null,
        estado: "pago_en_revision",
        ...(resolvedMetodoId ? { metodo_pago_id: resolvedMetodoId } : {}),
        ...(resolvedMetodoTipo ? { metodo_pago: resolvedMetodoTipo } : {}),
        ...(snapshotUsdtRate != null ? { tasa_usdt_ves: snapshotUsdtRate } : {}),
      })
      .eq("id", pedido.id);

    // Condición atómica para impedir que dos uploads concurrentes se sobrescriban (TOCTOU).
    if (pedido.estado === "esperando_pago") {
      updateQuery = updateQuery.eq("estado", "esperando_pago");
    } else {
      updateQuery = updateQuery.eq("estado", "pago_en_revision").is("comprobante_url", null);
    }

    const { data: updated, error: updErr } = await updateQuery.select("id");

    if (updErr || !updated?.length) {
      if (updErr) logError("api.comprobante.update", updErr, { codigo, path });
      const { error: rmErr } = await supabase.storage.from("payment-proofs").remove([path]);
      if (rmErr) logError("api.comprobante.orphan_cleanup", rmErr, { codigo, path });
      return new Response(
        JSON.stringify({
          ok: false,
          error: updErr ? "No pudimos actualizar el pedido" : "Este pedido ya cambió de estado",
        }),
        { status: updErr ? 500 : 409, headers },
      );
    }

    // Clean up previous proof if a rejected upload was replaced.
    if (pedido.comprobante_url && pedido.comprobante_url !== path) {
      await supabase.storage.from("payment-proofs").remove([pedido.comprobante_url]).catch(() => {});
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
