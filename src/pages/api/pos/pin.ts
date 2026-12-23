import type { APIRoute } from "astro";
import { z } from "zod";
import { authorizeStaff } from "../../../lib/staffAuth";
import { createServiceClient } from "../../../lib/supabase/client";
import { checkRateLimitDurable } from "../../../lib/ratelimit";
import { logError } from "../../../lib/observability";
import {
  hashUnlockToken,
  isPinLocked,
  newUnlockToken,
  nextPinFailure,
  nextUnlockExpiry,
  normalizePin,
  unlockExpired,
  unlockMatches,
  verifyPin,
} from "../../../lib/cajaPin";
import { CAJA_UNLOCK_HEADER } from "../../../lib/cajaPinShared";

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

const actionSchema = z.object({
  action: z.enum(["desbloquear", "bloquear", "actividad"]),
  pin: z.string().max(12).optional(),
});

export const GET: APIRoute = async ({ request }) => {
  const auth = await authorizeStaff(request, ["gm", "recepcion"]);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  const { data: pin, error } = await supabase
    .from("caja_pin")
    .select("user_id, bloqueado_hasta")
    .eq("user_id", auth.userId)
    .maybeSingle();
  if (error) {
    logError("api.pos.pin.status", error);
    return json({ ok: false, error: "No pudimos consultar el PIN" }, 503);
  }
  if (!pin) return json({ ok: true, required: false, locked: false });

  const token = request.headers.get(CAJA_UNLOCK_HEADER)?.trim() ?? "";
  const { data: unlock } = await supabase
    .from("caja_desbloqueo")
    .select("token_hash, expires_at")
    .eq("user_id", auth.userId)
    .maybeSingle();
  const now = Date.now();
  const unlocked =
    Boolean(token) &&
    Boolean(unlock) &&
    !unlockExpired(unlock!.expires_at, now) &&
    unlockMatches(token, unlock!.token_hash);

  return json({
    ok: true,
    required: true,
    locked: !unlocked,
    bloqueado: isPinLocked(pin.bloqueado_hasta, now),
  });
};

export const POST: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizeStaff(request, ["gm", "recepcion"]);
    if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
    if (!(await checkRateLimitDurable(`pos-pin:${auth.userId}`, 20, 60_000))) {
      return json({ ok: false, error: "Demasiados intentos. Esperá un momento." }, 429);
    }

    const parsed = actionSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return json({ ok: false, error: "Pedido de PIN inválido" }, 400);

    const supabase = createServiceClient();
    if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

    if (parsed.data.action === "bloquear") {
      await supabase.from("caja_desbloqueo").delete().eq("user_id", auth.userId);
      return json({ ok: true, locked: true });
    }

    const { data: pin, error: pinErr } = await supabase
      .from("caja_pin")
      .select("pin_hash, intentos, bloqueado_hasta")
      .eq("user_id", auth.userId)
      .maybeSingle();
    if (pinErr) throw pinErr;
    if (!pin) return json({ ok: true, required: false, locked: false });

    const now = Date.now();

    if (parsed.data.action === "actividad") {
      const token = request.headers.get(CAJA_UNLOCK_HEADER)?.trim() ?? "";
      const { data: unlock } = await supabase
        .from("caja_desbloqueo")
        .select("token_hash, expires_at")
        .eq("user_id", auth.userId)
        .maybeSingle();
      if (!token || !unlock || unlockExpired(unlock.expires_at, now) || !unlockMatches(token, unlock.token_hash)) {
        return json({ ok: false, error: "Caja bloqueada. Ingresá el PIN." }, 423);
      }
      await supabase
        .from("caja_desbloqueo")
        .update({ expires_at: nextUnlockExpiry(now), updated_at: new Date(now).toISOString() })
        .eq("user_id", auth.userId);
      return json({ ok: true, locked: false });
    }

    if (isPinLocked(pin.bloqueado_hasta, now)) {
      return json({ ok: false, error: "PIN bloqueado por intentos. Esperá 5 minutos." }, 423);
    }

    const entered = normalizePin(parsed.data.pin);
    if (!entered || !verifyPin(entered, pin.pin_hash)) {
      const failure = nextPinFailure(pin.intentos, now);
      await supabase
        .from("caja_pin")
        .update({
          intentos: failure.intentos,
          bloqueado_hasta: failure.bloqueado_hasta,
          updated_at: new Date(now).toISOString(),
        })
        .eq("user_id", auth.userId);
      if (failure.bloqueado_hasta) {
        return json({ ok: false, error: "PIN bloqueado por intentos. Esperá 5 minutos." }, 423);
      }
      return json({ ok: false, error: "PIN incorrecto" }, 401);
    }

    const token = newUnlockToken();
    const { error: unlockErr } = await supabase.from("caja_desbloqueo").upsert({
      user_id: auth.userId,
      token_hash: hashUnlockToken(token),
      expires_at: nextUnlockExpiry(now),
      updated_at: new Date(now).toISOString(),
    });
    if (unlockErr) throw unlockErr;

    await supabase
      .from("caja_pin")
      .update({ intentos: 0, bloqueado_hasta: null, updated_at: new Date(now).toISOString() })
      .eq("user_id", auth.userId);

    return json({ ok: true, locked: false, token });
  } catch (err) {
    logError("api.pos.pin", err);
    return json({ ok: false, error: "No pudimos validar el PIN" }, 500);
  }
};
