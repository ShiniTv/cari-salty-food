import type { APIRoute } from "astro";
import { z } from "zod";
import { authorizeStaff } from "../../../lib/staffAuth";
import { createServiceClient } from "../../../lib/supabase/client";
import { requireCajaUnlock } from "../../../lib/cajaUnlock";
import { logError } from "../../../lib/observability";

export const prerender = false;

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

const createMovimientoSchema = z.object({
  turno_id: z.uuid("Turno inválido."),
  tipo: z.enum(["ingreso", "egreso", "retiro"]),
  moneda: z.enum(["USD", "VES"]),
  monto: z.number().positive("El monto debe ser mayor a 0.").max(1_000_000),
  concepto: z.string().trim().min(2, "Indicá un concepto breve.").max(160),
});

function isMissingRelation(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return err.code === "42P01" || err.code === "PGRST205" || /caja_movimientos/i.test(err.message ?? "");
}

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

export const GET: APIRoute = async ({ request, url }) => {
  const auth = await authorizeStaff(request, ["gm", "recepcion"]);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const turnoId = url.searchParams.get("turno_id");
  if (!turnoId || !z.uuid().safeParse(turnoId).success) {
    return json({ ok: false, error: "Indicá un turno_id válido." }, 400);
  }

  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  const db = supabase as any;
  const { data, error } = await db
    .from("caja_movimientos")
    .select("id, turno_id, tipo, moneda, monto, concepto, usuario_nombre, created_at")
    .eq("turno_id", turnoId)
    .order("created_at", { ascending: false })
    .limit(100);

  if (isMissingRelation(error)) {
    return json({ ok: true, migrated: false, movimientos: [] });
  }
  if (error) {
    logError("api.pos.caja_movimientos.get", error, { userId: auth.userId });
    return json({ ok: false, error: "No pudimos leer los movimientos de caja." }, 500);
  }

  return json({ ok: true, migrated: true, movimientos: data ?? [] });
};

export const POST: APIRoute = async ({ request }) => {
  const auth = await authorizeStaff(request, ["gm", "recepcion"]);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  const lock = await requireCajaUnlock(request, auth, supabase);
  if (!lock.ok) return json({ ok: false, error: lock.error }, lock.status);

  const raw = await request.json().catch(() => null);
  const parsed = createMovimientoSchema.safeParse(raw);
  if (!parsed.success) {
    return json({ ok: false, error: parsed.error.issues[0]?.message || "Datos inválidos" }, 400);
  }

  const { data: turno } = await supabase
    .from("caja_turnos")
    .select("id, estado")
    .eq("id", parsed.data.turno_id)
    .maybeSingle();

  if (!turno) return json({ ok: false, error: "Turno no encontrado." }, 404);
  if (turno.estado !== "abierto") {
    return json({ ok: false, error: "Solo se pueden registrar movimientos en un turno abierto." }, 409);
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("display_name")
    .eq("user_id", auth.userId)
    .maybeSingle();

  const db = supabase as any;
  const { data, error } = await db
    .from("caja_movimientos")
    .insert({
      turno_id: parsed.data.turno_id,
      tipo: parsed.data.tipo,
      moneda: parsed.data.moneda,
      monto: Math.round(parsed.data.monto * 100) / 100,
      concepto: parsed.data.concepto,
      usuario_id: auth.userId,
      usuario_nombre: profile?.display_name || auth.email || "Staff",
    })
    .select("id, turno_id, tipo, moneda, monto, concepto, usuario_nombre, created_at")
    .single();

  if (isMissingRelation(error)) {
    return json({ ok: false, error: "Aplicá la migración 51.0 (caja_movimientos) para registrar caja chica." }, 503);
  }
  if (error) {
    logError("api.pos.caja_movimientos.post", error, { userId: auth.userId });
    return json({ ok: false, error: "No pudimos registrar el movimiento." }, 500);
  }

  return json({ ok: true, movimiento: data }, 201);
};
