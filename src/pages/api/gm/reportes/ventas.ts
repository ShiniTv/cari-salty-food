import type { APIRoute } from "astro";
import { createServiceClient } from "../../../../lib/supabase/client";
import { authorizePermission } from "../../../../lib/staffAuth";
import { checkRateLimitDurable } from "../../../../lib/ratelimit";
import { logError } from "../../../../lib/observability";
import { caracasToday } from "../../../../lib/contabilidad";
import {
  esFechaValida,
  parseCursorReporte,
  verificarDetallePagos,
  type CursorReporte,
  type ReportePago,
  type ReporteVentas,
} from "../../../../lib/reportes";
import { leerDetalleCompleto, leerPaginaReporte } from "../../../../lib/reportesServer";

export const prerender = false;

const JSON_HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

const DETALLES = ["pedidos", "pagos", "turnos"] as const;
type Detalle = (typeof DETALLES)[number];

/**
 * GET /api/gm/reportes/ventas?desde=YYYY-MM-DD&hasta=YYYY-MM-DD
 * Totales calculados en SQL desde el registro de pagos, en días de Venezuela.
 * - vista=resumen: solo totales.
 * - paginado=1&detalle=pedidos|pagos|turnos&cursor=...: una página de detalle.
 * - sin parámetros adicionales: totales y detalle completo.
 */
export const GET: APIRoute = async ({ request }) => {
  const auth = await authorizePermission(request, "ventas.ver");
  if (!auth.ok) return json({ error: auth.error }, auth.status);

  const url = new URL(request.url);
  const paginado = url.searchParams.get("paginado") === "1";
  const allowed = paginado
    ? await checkRateLimitDurable(`gm-reportes-detalle:${auth.userId}`, 600, 60_000)
    : await checkRateLimitDurable(`gm-reportes:${auth.userId}`, 30, 60_000);
  if (!allowed) {
    return json({ error: "Demasiadas consultas de reportes. Probá en un minuto." }, 429);
  }

  const db = createServiceClient();
  if (!db) return json({ error: "Servicio no disponible" }, 503);

  const today = caracasToday();
  const desde = url.searchParams.get("desde")?.trim() || `${today.slice(0, 7)}-01`;
  const hasta = url.searchParams.get("hasta")?.trim() || today;

  if (!esFechaValida(desde) || !esFechaValida(hasta) || desde > hasta) {
    return json({ error: "Rango de fechas inválido (YYYY-MM-DD)." }, 400);
  }

  let detalle: Detalle | null = null;
  let cursor: CursorReporte | null = null;
  if (paginado) {
    const requested = url.searchParams.get("detalle") || "pedidos";
    if (!(DETALLES as readonly string[]).includes(requested)) {
      return json({ error: "Tipo de detalle inválido" }, 400);
    }
    detalle = requested as Detalle;
    try {
      cursor = parseCursorReporte(url.searchParams.get("cursor"));
    } catch {
      return json({ error: "Cursor de paginación inválido" }, 400);
    }
  }

  try {
    if (detalle) {
      const page = await leerPaginaReporte<unknown>(db, detalle, { desde, hasta, cursor });
      return json({ desde, hasta, [detalle]: page.rows, next: page.next });
    }

    const { data, error } = await db.rpc("reporte_ventas", { p_desde: desde, p_hasta: hasta });
    if (error) throw error;
    if (!data) throw new Error("Resumen de ventas vacío");
    const resumen = data as unknown as ReporteVentas;

    if (url.searchParams.get("vista") === "resumen") {
      return json({ desde, hasta, resumen });
    }

    const [pedidos, pagos, turnos] = await Promise.all([
      leerDetalleCompleto<unknown>(db, "pedidos", { desde, hasta }),
      leerDetalleCompleto<ReportePago>(db, "pagos", { desde, hasta }),
      leerDetalleCompleto<unknown>(db, "turnos", { desde, hasta }),
    ]);
    verificarDetallePagos(pagos, resumen);

    return json({ desde, hasta, resumen, pedidos, pagos, turnos });
  } catch (err) {
    logError("api.gm.reportes.ventas", err, { desde, hasta });
    return json({ error: "No pudimos generar el reporte de ventas" }, 500);
  }
};
