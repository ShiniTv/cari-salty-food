import type { APIRoute } from "astro";
import { authorizeStaff } from "../../lib/staffAuth";
import { createServiceClient } from "../../lib/supabase/client";
import { consultarSuscripcion, jsonSuscripcion as json } from "../../lib/suscripcionServer";
import { logError } from "../../lib/observability";

/** Consulta de solo lectura. Los cambios los realiza exclusivamente la plataforma. */
export const GET: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizeStaff(request, ["gm", "recepcion", "cocina", "mesero", "repartidor"]);
    if (!auth.ok) return json({ ok: false, error: auth.error, code: auth.code }, auth.status);
    const db = createServiceClient();
    if (!db) return json({ ok: false, error: "Backend no configurado" }, 503);

    const info = await consultarSuscripcion(db);
    if (auth.role !== "gm") {
      return json({ ok: true, configurada: info.configurada, estado: info.estado });
    }

    const [pagos, auditoria] = await Promise.all([
      db.from("saas_pagos")
        .select("id,concepto,metodo,moneda,importe,tasa,tasa_fuente,monto_usd,referencia,fecha,renovado,created_at")
        .order("created_at", { ascending: false }).limit(50),
      db.from("saas_auditoria")
        .select("id,accion,actor,detalle,created_at")
        .order("id", { ascending: false }).limit(50),
    ]);
    if (pagos.error || auditoria.error) throw new Error(pagos.error?.message || auditoria.error?.message);

    const s = info.suscripcion;
    return json({
      ok: true,
      configurada: info.configurada,
      estado: info.estado,
      suscripcion: s
        ? {
            vencimiento: s.vencimiento,
            aviso_dias: s.aviso_dias,
            gracia_dias: s.gracia_dias,
            bloqueo_dias: s.bloqueo_dias,
            moneda: s.moneda,
            precio_mensual_usd: s.precio_mensual_usd,
            precio_instalacion_usd: s.precio_instalacion_usd,
            tasa_fuente: s.tasa_fuente,
            tasa_manual: s.tasa_manual,
            piloto_inicio: s.piloto_inicio,
            piloto_dias: s.piloto_dias,
            version: s.version,
          }
        : undefined,
      inicio_bloqueo: info.inicio_bloqueo,
      inicio_solo_lectura: info.inicio_solo_lectura,
      pagos: pagos.data ?? [],
      auditoria: (auditoria.data ?? []).map((a) => ({
        id: a.id,
        accion: a.accion,
        actor: a.actor,
        created_at: a.created_at,
      })),
    });
  } catch (error) {
    logError("api.suscripcion.get", error);
    return json({ ok: false, error: "No pudimos consultar la suscripción" }, 503);
  }
};
