import type { APIRoute } from "astro";
import { authorizePermission } from "../../../lib/staffAuth";
import { createServiceClient } from "../../../lib/supabase/client";
import {
  createCuentaSchema,
  createMovimientoTesoreriaSchema,
  toggleConciliadoSchema,
} from "../../../lib/tesoreria";
import { logError } from "../../../lib/observability";

export const prerender = false;

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

function isMissingRelation(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return err.code === "42P01" || err.code === "PGRST205" || /tesoreria_cuentas|tesoreria_movimientos/i.test(err.message ?? "");
}

export const GET: APIRoute = async ({ request }) => {
  const auth = await authorizePermission(request, "contabilidad.ver");
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  const db = supabase as any;
  const [{ data: cuentas, error: cErr }, { data: movimientos, error: mErr }] = await Promise.all([
    db
      .from("tesoreria_cuentas")
      .select("id, nombre, tipo, moneda, saldo_inicial, titular, numero_cuenta, activa")
      .order("activa", { ascending: false })
      .order("nombre", { ascending: true }),
    db
      .from("tesoreria_movimientos")
      .select("id, cuenta_id, cuenta_destino_id, fecha, tipo, monto, tasa, referencia, concepto, conciliado, conciliado_at, created_at")
      .order("fecha", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(300),
  ]);

  if (isMissingRelation(cErr) || isMissingRelation(mErr)) {
    return json({ ok: true, migrated: false, cuentas: [], movimientos: [] });
  }
  if (cErr || mErr) {
    logError("api.gm.tesoreria.get", cErr ?? mErr, { userId: auth.userId });
    return json({ ok: false, error: "No pudimos cargar tesorería." }, 500);
  }

  return json({ ok: true, migrated: true, cuentas: cuentas ?? [], movimientos: movimientos ?? [] });
};

export const POST: APIRoute = async ({ request }) => {
  const auth = await authorizePermission(request, "contabilidad.editar");
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const raw = (await request.json().catch(() => null)) as { kind?: string } | null;
  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  const db = supabase as any;

  if (raw?.kind === "cuenta") {
    const parsed = createCuentaSchema.safeParse(raw);
    if (!parsed.success) {
      return json({ ok: false, error: parsed.error.issues[0]?.message || "Datos inválidos" }, 400);
    }
    const { data, error } = await db
      .from("tesoreria_cuentas")
      .insert({
        nombre: parsed.data.nombre,
        tipo: parsed.data.tipo,
        moneda: parsed.data.moneda,
        saldo_inicial: Math.round(parsed.data.saldo_inicial * 100) / 100,
        titular: parsed.data.titular || null,
        numero_cuenta: parsed.data.numero_cuenta || null,
        activa: true,
        updated_at: new Date().toISOString(),
      })
      .select("id, nombre, tipo, moneda, saldo_inicial, titular, numero_cuenta, activa")
      .single();

    if (isMissingRelation(error)) {
      return json({ ok: false, error: "Aplicá la migración 53.0 (tesoreria) primero." }, 503);
    }
    if (error) {
      logError("api.gm.tesoreria.cuenta", error, { userId: auth.userId });
      return json({ ok: false, error: "No pudimos crear la cuenta." }, 500);
    }
    return json({ ok: true, cuenta: data }, 201);
  }

  const parsed = createMovimientoTesoreriaSchema.safeParse(raw);
  if (!parsed.success) {
    return json({ ok: false, error: parsed.error.issues[0]?.message || "Datos inválidos" }, 400);
  }

  const { data, error } = await db
    .from("tesoreria_movimientos")
    .insert({
      cuenta_id: parsed.data.cuenta_id,
      cuenta_destino_id: parsed.data.tipo === "transferencia" ? parsed.data.cuenta_destino_id : null,
      fecha: parsed.data.fecha,
      tipo: parsed.data.tipo,
      monto: Math.round(parsed.data.monto * 100) / 100,
      tasa: parsed.data.tasa ?? null,
      referencia: parsed.data.referencia || null,
      concepto: parsed.data.concepto,
      conciliado: false,
      usuario_id: auth.userId,
    })
    .select("id, cuenta_id, cuenta_destino_id, fecha, tipo, monto, tasa, referencia, concepto, conciliado, conciliado_at, created_at")
    .single();

  if (isMissingRelation(error)) {
    return json({ ok: false, error: "Aplicá la migración 53.0 (tesoreria) primero." }, 503);
  }
  if (error) {
    logError("api.gm.tesoreria.movimiento", error, { userId: auth.userId });
    return json({ ok: false, error: "No pudimos registrar el movimiento." }, 500);
  }

  return json({ ok: true, movimiento: data }, 201);
};

export const PATCH: APIRoute = async ({ request }) => {
  const auth = await authorizePermission(request, "contabilidad.editar");
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const raw = await request.json().catch(() => null);
  const parsed = toggleConciliadoSchema.safeParse(raw);
  if (!parsed.success) {
    return json({ ok: false, error: parsed.error.issues[0]?.message || "Datos inválidos" }, 400);
  }

  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  const db = supabase as any;
  const { data, error } = await db
    .from("tesoreria_movimientos")
    .update({
      conciliado: parsed.data.conciliado,
      conciliado_at: parsed.data.conciliado ? new Date().toISOString() : null,
    })
    .eq("id", parsed.data.id)
    .select("id, conciliado, conciliado_at")
    .maybeSingle();

  if (isMissingRelation(error)) {
    return json({ ok: false, error: "Aplicá la migración 53.0 (tesoreria) primero." }, 503);
  }
  if (error) {
    logError("api.gm.tesoreria.patch", error, { userId: auth.userId });
    return json({ ok: false, error: "No pudimos actualizar la conciliación." }, 500);
  }
  if (!data) return json({ ok: false, error: "Movimiento no encontrado." }, 404);

  return json({ ok: true, movimiento: data });
};
