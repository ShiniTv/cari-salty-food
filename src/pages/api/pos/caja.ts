import type { APIRoute } from "astro";
import { createServiceClient } from "../../../lib/supabase/client";
import { authorizeStaff } from "../../../lib/staffAuth";
import { requireCajaUnlock } from "../../../lib/cajaUnlock";
import { abrirCajaSchema, cerrarCajaSchema, type ArqueoResumen } from "../../../lib/caja";
import {
  ejecutarOperacion,
  idempotenciaInvalida,
  leerIdempotencia,
  leerOperacionPrevia,
  respuestaErrorOperacion,
} from "../../../lib/operaciones";
import { getUsdVesRate } from "../../../lib/rates";
import { logError } from "../../../lib/observability";
import { checkRateLimitDurable } from "../../../lib/ratelimit";

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

async function resolveStaffName(
  supabase: NonNullable<ReturnType<typeof createServiceClient>>,
  userId: string,
  fallbackEmail: string | null,
): Promise<string> {
  const { data } = await supabase
    .from("profiles")
    .select("display_name")
    .eq("user_id", userId)
    .maybeSingle();
  return data?.display_name?.trim() || fallbackEmail || "Staff";
}

/**
 * GET /api/pos/caja
 * Returns the active open cash shift (with live server-calculated expected breakdown),
 * current BCV rate, and the last 20 closed shifts.
 */
export const GET: APIRoute = async ({ request }) => {
  const auth = await authorizeStaff(request, ["gm", "recepcion"]);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
  if (!(await checkRateLimitDurable(`pos-caja:${auth.userId}`, 90, 60_000))) {
    return json({ ok: false, error: "Demasiadas consultas seguidas" }, 429);
  }

  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  try {
    const [openRes, closedRes, rate] = await Promise.all([
      supabase
        .from("caja_turnos")
        .select("*")
        .eq("estado", "abierto")
        .order("abierto_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("caja_turnos")
        .select("*")
        .eq("estado", "cerrado")
        .order("cerrado_at", { ascending: false })
        .limit(20),
      getUsdVesRate().catch(() => null),
    ]);

    if (openRes.error) {
      logError("pos.caja.get_open", openRes.error);
      return json({ ok: false, error: "No se pudo consultar el turno activo" }, 500);
    }
    if (closedRes.error) {
      logError("pos.caja.get_closed", closedRes.error);
      return json({ ok: false, error: "No se pudo consultar el historial de cierres" }, 500);
    }

    const tasaBcv = rate?.tasa ?? null;
    const turnoAbierto = openRes.data ?? null;
    let arqueo = null;

    if (turnoAbierto) {
      const { data, error } = await supabase.rpc("ops_arqueo", {
        p_turno_id: turnoAbierto.id,
        p_tasa: tasaBcv ?? (turnoAbierto.tasa_bcv ? Number(turnoAbierto.tasa_bcv) : null),
      });
      if (error) throw error;
      arqueo = data as unknown as ArqueoResumen;
    }

    return json({
      ok: true,
      tasa_bcv: tasaBcv,
      turno_abierto: turnoAbierto,
      arqueo,
      historial: closedRes.data ?? [],
    });
  } catch (err) {
    logError("pos.caja.get", err);
    return json({ ok: false, error: "Error interno consultando caja" }, 500);
  }
};

/**
 * POST /api/pos/caja
 * Opens a new cash shift with an optional starting float (USD and/or Bs).
 * Returns 409 if an open shift already exists.
 */
export const POST: APIRoute = async ({ request }) => {
  const auth = await authorizeStaff(request, ["gm", "recepcion"]);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
  if (!(await checkRateLimitDurable(`pos-caja-write:${auth.userId}`, 30, 60_000))) {
    return json({ ok: false, error: "Demasiados intentos seguidos" }, 429);
  }

  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  const unlock = await requireCajaUnlock(request, auth, supabase);
  if (!unlock.ok) return json({ ok: false, error: unlock.error }, unlock.status);

  const raw = await request.json().catch(() => null);
  const parsed = abrirCajaSchema.safeParse(raw);
  if (!parsed.success) {
    return json(
      { ok: false, error: parsed.error.issues[0]?.message || "Datos inválidos" },
      400,
    );
  }

  try {
    const [nombre, rate] = await Promise.all([
      resolveStaffName(supabase, auth.userId, auth.email),
      getUsdVesRate().catch(() => null),
    ]);

    const { data, error } = await supabase
      .from("caja_turnos")
      .insert({
        abierto_por: auth.userId,
        abierto_por_nombre: nombre,
        estado: "abierto",
        fondo_usd: parsed.data.fondo_usd,
        fondo_ves: parsed.data.fondo_ves,
        tasa_bcv: rate?.tasa ?? null,
        notas: parsed.data.notas ?? null,
      })
      .select("*")
      .single();

    if (error) {
      if (error.code === "23505") {
        return json({ ok: false, error: "Ya hay un turno de caja abierto" }, 409);
      }
      logError("pos.caja.open", error);
      return json({ ok: false, error: "No se pudo abrir el turno de caja" }, 500);
    }

    return json({ ok: true, turno: data }, 201);
  } catch (err) {
    logError("pos.caja.open.unexpected", err);
    return json({ ok: false, error: "Error interno abriendo caja" }, 500);
  }
};

/**
 * PATCH /api/pos/caja
 * Closes the active shift: recalculates expected totals server-side, compares against
 * the cashier's counted amounts, and persists the immutable closure record.
 */
export const PATCH: APIRoute = async ({ request }) => {
  const auth = await authorizeStaff(request, ["gm", "recepcion"]);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
  if (!(await checkRateLimitDurable(`pos-caja-write:${auth.userId}`, 30, 60_000))) {
    return json({ ok: false, error: "Demasiados intentos seguidos" }, 429);
  }

  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  const unlock = await requireCajaUnlock(request, auth, supabase);
  if (!unlock.ok) return json({ ok: false, error: unlock.error }, unlock.status);

  const raw = await request.json().catch(() => null);
  const parsed = cerrarCajaSchema.safeParse(raw);
  if (!parsed.success) {
    return json(
      { ok: false, error: parsed.error.issues[0]?.message || "Datos de cierre inválidos" },
      400,
    );
  }

  try {
    const idem = leerIdempotencia(request, parsed.data);
    if (idem.invalida) return idempotenciaInvalida();
    const previous = await leerOperacionPrevia(supabase, "cerrar_caja", auth.userId, idem);
    if (previous.error) return respuestaErrorOperacion(previous.error, "No se pudo verificar el cierre");
    if (previous.data) return json(previous.data);

    const { data: turno, error: findErr } = await supabase
      .from("caja_turnos")
      .select("*")
      .eq("id", parsed.data.turno_id)
      .eq("estado", "abierto")
      .maybeSingle();

    if (findErr) {
      logError("pos.caja.close.find", findErr);
      return json({ ok: false, error: "Error buscando el turno" }, 500);
    }
    if (!turno) {
      const replay = await leerOperacionPrevia(supabase, "cerrar_caja", auth.userId, idem);
      if (replay.error) return respuestaErrorOperacion(replay.error, "No se pudo verificar el cierre");
      if (replay.data) return json(replay.data);
      return json({ ok: false, error: "El turno ya fue cerrado o no existe" }, 404);
    }

    const [nombre, rate] = await Promise.all([
      resolveStaffName(supabase, auth.userId, auth.email),
      getUsdVesRate().catch(() => null),
    ]);

    const tasaBcv = rate?.tasa ?? (turno.tasa_bcv ? Number(turno.tasa_bcv) : null);
    const { data, error: updErr } = await ejecutarOperacion(
      supabase,
      "cerrar_caja",
      {
        turno_id: turno.id,
        tasa: tasaBcv,
        nombre,
        contado: parsed.data.contado,
        notas: parsed.data.notas ?? null,
      },
      auth.userId,
      idem,
    );

    if (updErr) {
      logError("pos.caja.close.update", updErr);
      return respuestaErrorOperacion(updErr, "No se pudo cerrar el turno");
    }

    return json(data);
  } catch (err) {
    logError("pos.caja.close.unexpected", err);
    return json({ ok: false, error: "Error interno cerrando caja" }, 500);
  }
};
