import type { APIRoute } from "astro";
import { createServiceClient } from "../../../../lib/supabase/client";
import { authorizeStaff } from "../../../../lib/staffAuth";

export const prerender = false;

const JSON_HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function todayCaracas(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Caracas" }).format(new Date());
}

/**
 * GET /api/gm/reportes/ventas?desde=YYYY-MM-DD&hasta=YYYY-MM-DD
 * GM-only endpoint returning all orders and cash shifts in the Venezuela (UTC-4)
 * date range for structured Excel (.xlsx) and executive PDF reporting.
 */
export const GET: APIRoute = async ({ request }) => {
  const auth = await authorizeStaff(request, ["gm"]);
  if (!auth.ok) {
    return new Response(JSON.stringify({ error: auth.error }), {
      status: auth.status,
      headers: JSON_HEADERS,
    });
  }

  const db = createServiceClient();
  if (!db) {
    return new Response(JSON.stringify({ error: "Servicio no disponible" }), {
      status: 503,
      headers: JSON_HEADERS,
    });
  }

  const url = new URL(request.url);
  const today = todayCaracas();
  const desdeParam = url.searchParams.get("desde")?.trim() || `${today.slice(0, 7)}-01`;
  const hastaParam = url.searchParams.get("hasta")?.trim() || today;

  if (!DATE_RE.test(desdeParam) || !DATE_RE.test(hastaParam) || desdeParam > hastaParam) {
    return new Response(JSON.stringify({ error: "Rango de fechas inválido (YYYY-MM-DD)." }), {
      status: 400,
      headers: JSON_HEADERS,
    });
  }

  const fromIso = `${desdeParam}T00:00:00-04:00`;
  const toIso = `${hastaParam}T23:59:59.999-04:00`;

  const [pedidosRes, turnosRes] = await Promise.all([
    db
      .from("pedidos")
      .select(
        "codigo, created_at, origen, tipo, mesa, nombre_cliente, telefono, estado, subtotal, descuento, cupon_codigo, costo_envio, total_estimado, tasa_usd_ves, total_bs, metodo_pago, pago_referencia, items_json",
      )
      .gte("created_at", fromIso)
      .lte("created_at", toIso)
      .order("created_at", { ascending: false })
      .limit(5000),
    db
      .from("caja_turnos")
      .select(
        "abierto_at, cerrado_at, estado, abierto_por_nombre, cerrado_por_nombre, fondo_usd, fondo_ves, total_esperado_usd, total_contado_usd, diferencia_usd, tasa_bcv, notas",
      )
      .gte("abierto_at", fromIso)
      .lte("abierto_at", toIso)
      .order("abierto_at", { ascending: false })
      .limit(500),
  ]);

  if (pedidosRes.error) {
    return new Response(JSON.stringify({ error: pedidosRes.error.message }), {
      status: 500,
      headers: JSON_HEADERS,
    });
  }

  const turnos = ((turnosRes.data ?? []) as Array<Record<string, unknown>>).map((t) => ({
    abierto_at: String(t.abierto_at ?? ""),
    cerrado_at: (t.cerrado_at as string | null) ?? null,
    estado: String(t.estado ?? "cerrado"),
    abierto_por_email: (t.abierto_por_nombre as string | null) ?? null,
    cerrado_por_email: (t.cerrado_por_nombre as string | null) ?? null,
    fondo_inicial_usd: Number(t.fondo_usd ?? 0),
    fondo_inicial_bs: Number(t.fondo_ves ?? 0),
    esperado_usd: t.total_esperado_usd != null ? Number(t.total_esperado_usd) : null,
    esperado_bs:
      t.total_esperado_usd != null && t.tasa_bcv
        ? Math.round(Number(t.total_esperado_usd) * Number(t.tasa_bcv) * 100) / 100
        : null,
    contado_usd: t.total_contado_usd != null ? Number(t.total_contado_usd) : null,
    contado_bs:
      t.total_contado_usd != null && t.tasa_bcv
        ? Math.round(Number(t.total_contado_usd) * Number(t.tasa_bcv) * 100) / 100
        : null,
    diferencia_usd: t.diferencia_usd != null ? Number(t.diferencia_usd) : null,
    diferencia_bs:
      t.diferencia_usd != null && t.tasa_bcv
        ? Math.round(Number(t.diferencia_usd) * Number(t.tasa_bcv) * 100) / 100
        : null,
    notas_cierre: (t.notas as string | null) ?? null,
  }));

  return new Response(
    JSON.stringify({
      desde: desdeParam,
      hasta: hastaParam,
      pedidos: pedidosRes.data ?? [],
      turnos,
    }),
    { status: 200, headers: JSON_HEADERS },
  );
};
