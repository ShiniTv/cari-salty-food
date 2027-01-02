import type { APIRoute } from "astro";
import { createServiceClient } from "../../../lib/supabase/client";
import { authorizePermission } from "../../../lib/staffAuth";
import { logError } from "../../../lib/observability";
import { esFechaValida, parseCursorReporte, type CursorReporte } from "../../../lib/reportes";
import { leerPaginaReporte } from "../../../lib/reportesServer";

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

const TABLAS = new Set([
  "pedidos",
  "items",
  "pagos",
  "stock_movimientos",
  "caja_turnos",
  "profiles",
  "cupones",
  "promotions",
]);

export const GET: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizePermission(request, "auditoria.ver");
    if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

    const url = new URL(request.url);
    const desde = url.searchParams.get("desde")?.trim() || "";
    const hasta = url.searchParams.get("hasta")?.trim() || "";
    const tabla = url.searchParams.get("tabla")?.trim() || "";

    if (
      (desde && !esFechaValida(desde)) ||
      (hasta && !esFechaValida(hasta)) ||
      (desde && hasta && desde > hasta)
    ) {
      return json({ ok: false, error: "Rango de fechas inválido" }, 400);
    }
    if (tabla && !TABLAS.has(tabla)) {
      return json({ ok: false, error: "Filtro de auditoría inválido" }, 400);
    }

    let cursor: CursorReporte | null;
    try {
      cursor = parseCursorReporte(url.searchParams.get("cursor"));
      if (cursor && (!/^[1-9]\d{0,17}$/.test(cursor.id))) throw new Error("cursor");
    } catch {
      return json({ ok: false, error: "Cursor de paginación inválido" }, 400);
    }

    const db = createServiceClient();
    if (!db) return json({ ok: false, error: "Backend no configurado" }, 503);

    const page = await leerPaginaReporte<unknown>(db, "auditoria", {
      desde,
      hasta,
      cursor,
      limit: 50,
      filtro: tabla,
    });
    return json({ ok: true, registros: page.rows, next: page.next });
  } catch (err) {
    logError("api.gm.auditoria.get", err);
    return json({ ok: false, error: "No pudimos cargar la auditoría" }, 500);
  }
};
