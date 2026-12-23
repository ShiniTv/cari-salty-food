import type { StaffRole } from "./roles";
import { createServiceClient } from "./supabase/client";
import { CAJA_UNLOCK_HEADER } from "./cajaPinShared";
import { nextUnlockExpiry, unlockExpired, unlockMatches } from "./cajaPin";

type ServiceClient = NonNullable<ReturnType<typeof createServiceClient>>;

export type CajaUnlockOk = { ok: true };
export type CajaUnlockFail = { ok: false; status: 423 | 503; error: string };

/**
 * gm/recepcion con PIN asignado necesitan un desbloqueo vigente.
 * Sin PIN, la caja sigue operable: el bloqueo empieza cuando GM lo asigna.
 * Mesero y el resto no pasan por este control.
 */
export async function requireCajaUnlock(
  request: Request,
  auth: { userId: string; role: StaffRole },
  supabase: ServiceClient,
): Promise<CajaUnlockOk | CajaUnlockFail> {
  if (auth.role !== "gm" && auth.role !== "recepcion") return { ok: true };

  const { data: pin, error: pinErr } = await supabase
    .from("caja_pin")
    .select("user_id")
    .eq("user_id", auth.userId)
    .maybeSingle();

  if (pinErr) return { ok: false, status: 503, error: "No pudimos verificar el PIN de caja" };
  if (!pin) return { ok: true };

  const token = request.headers.get(CAJA_UNLOCK_HEADER)?.trim() ?? "";
  if (!token) return { ok: false, status: 423, error: "Caja bloqueada. Ingresá el PIN." };

  const { data: unlock, error: unlockErr } = await supabase
    .from("caja_desbloqueo")
    .select("token_hash, expires_at")
    .eq("user_id", auth.userId)
    .maybeSingle();

  if (unlockErr) return { ok: false, status: 503, error: "No pudimos verificar el PIN de caja" };
  const now = Date.now();
  if (!unlock || unlockExpired(unlock.expires_at, now) || !unlockMatches(token, unlock.token_hash)) {
    return { ok: false, status: 423, error: "Caja bloqueada. Ingresá el PIN." };
  }

  const { error: touchErr } = await supabase
    .from("caja_desbloqueo")
    .update({ expires_at: nextUnlockExpiry(now), updated_at: new Date(now).toISOString() })
    .eq("user_id", auth.userId);
  if (touchErr) return { ok: false, status: 503, error: "No pudimos verificar el PIN de caja" };

  return { ok: true };
}
