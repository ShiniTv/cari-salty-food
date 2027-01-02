import type { APIRoute } from "astro";
import { z } from "zod";
import { authorizePermission } from "../../../lib/staffAuth";
import { createServiceClient } from "../../../lib/supabase/client";
import { checkRateLimitDurable } from "../../../lib/ratelimit";
import { logError } from "../../../lib/observability";
import { hashPin, normalizePin, pinRoleAllowed } from "../../../lib/cajaPin";

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

const putSchema = z.object({
  user_id: z.uuid(),
  pin: z.string(),
});

const deleteSchema = z.object({
  user_id: z.uuid(),
});

async function gate(request: Request) {
  const auth = await authorizePermission(request, "equipo.gestionar");
  if (!auth.ok) return { ok: false as const, response: json({ ok: false, error: auth.error }, auth.status) };
  if (!(await checkRateLimitDurable(`gm-caja-pin:${auth.userId}`, 40, 60_000))) {
    return { ok: false as const, response: json({ ok: false, error: "Demasiadas solicitudes" }, 429) };
  }
  const supabase = createServiceClient();
  if (!supabase) return { ok: false as const, response: json({ ok: false, error: "Backend no configurado" }, 503) };
  return { ok: true as const, supabase };
}

export const GET: APIRoute = async ({ request }) => {
  const ready = await gate(request);
  if (!ready.ok) return ready.response;
  const { data, error } = await ready.supabase.from("caja_pin").select("user_id");
  if (error) {
    logError("api.gm.caja-pin.get", error);
    return json({ ok: false, error: "No pudimos leer los PIN" }, 503);
  }
  return json({ ok: true, user_ids: (data ?? []).map((row) => row.user_id) });
};

export const PUT: APIRoute = async ({ request }) => {
  const ready = await gate(request);
  if (!ready.ok) return ready.response;
  const parsed = putSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ ok: false, error: "Datos inválidos" }, 400);
  const pin = normalizePin(parsed.data.pin);
  if (!pin) return json({ ok: false, error: "El PIN tiene que tener 4 a 6 dígitos" }, 400);

  const { data: profile, error: profileErr } = await ready.supabase
    .from("profiles")
    .select("user_id, role")
    .eq("user_id", parsed.data.user_id)
    .maybeSingle();
  if (profileErr) return json({ ok: false, error: "No pudimos verificar la cuenta" }, 503);
  if (!profile || !pinRoleAllowed(profile.role)) {
    return json({ ok: false, error: "El PIN de caja es solo para administración y recepción" }, 400);
  }

  const { error } = await ready.supabase.from("caja_pin").upsert({
    user_id: profile.user_id,
    pin_hash: hashPin(pin),
    intentos: 0,
    bloqueado_hasta: null,
    updated_at: new Date().toISOString(),
  });
  if (error) {
    logError("api.gm.caja-pin.put", error);
    return json({ ok: false, error: "No pudimos guardar el PIN" }, 500);
  }
  await ready.supabase.from("caja_desbloqueo").delete().eq("user_id", profile.user_id);
  return json({ ok: true });
};

export const DELETE: APIRoute = async ({ request }) => {
  const ready = await gate(request);
  if (!ready.ok) return ready.response;
  const parsed = deleteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ ok: false, error: "Datos inválidos" }, 400);
  const { error } = await ready.supabase.from("caja_pin").delete().eq("user_id", parsed.data.user_id);
  if (error) {
    logError("api.gm.caja-pin.delete", error);
    return json({ ok: false, error: "No pudimos quitar el PIN" }, 500);
  }
  await ready.supabase.from("caja_desbloqueo").delete().eq("user_id", parsed.data.user_id);
  return json({ ok: true });
};
