import type { APIRoute } from "astro";
import { createServiceClient } from "../../../../lib/supabase/client";
import { authorizeStaff } from "../../../../lib/staffAuth";
import {
  buildResumen,
  caracasToday,
  periodoRangeCaracas,
  resumenQuerySchema,
} from "../../../../lib/contabilidad";
import { logError } from "../../../../lib/observability";

const HEADERS = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};

export const GET: APIRoute = async ({ request, url }) => {
  try {
    const auth = await authorizeStaff(request, ["gm"]);
    if (!auth.ok) {
      return new Response(JSON.stringify({ ok: false, error: auth.error }), {
        status: auth.status,
        headers: HEADERS,
      });
    }

    const parsed = resumenQuerySchema.safeParse({
      vista: url.searchParams.get("vista") ?? undefined,
      fecha: url.searchParams.get("fecha") ?? undefined,
    });
    if (!parsed.success) {
      return new Response(
        JSON.stringify({ ok: false, error: parsed.error.issues[0]?.message || "Parámetros inválidos" }),
        { status: 400, headers: HEADERS },
      );
    }

    const supabase = createServiceClient();
    if (!supabase) {
      return new Response(JSON.stringify({ ok: false, error: "Backend no configurado" }), {
        status: 503,
        headers: HEADERS,
      });
    }

    const fecha = parsed.data.fecha ?? caracasToday();
    const periodo = periodoRangeCaracas(parsed.data.vista, fecha);

    const [pedidosRes, gastosRes, facturasRes, pagosFacturasRes, catsRes] = await Promise.all([
      supabase
        .from("pedidos")
        .select("total_estimado, estado, metodo_pago, pagado_at")
        .not("pagado_at", "is", null)
        .gte("pagado_at", periodo.startIso)
        .lt("pagado_at", periodo.endIso)
        .limit(5000),
      supabase
        .from("gastos")
        .select("fecha, categoria_id, monto_usd, anulado")
        .eq("anulado", false)
        .gte("fecha", periodo.startDate)
        .lte("fecha", periodo.endDate)
        .limit(5000),
      supabase
        .from("facturas_compra")
        .select("id, proveedor_id, numero, fecha, vencimiento, monto_usd, estado")
        .in("estado", ["pendiente", "parcial"]),
      supabase
        .from("gastos")
        .select("factura_id, monto_usd")
        .eq("anulado", false)
        .not("factura_id", "is", null),
      supabase.from("categorias_gasto").select("id, nombre"),
    ]);

    if (pedidosRes.error || gastosRes.error || facturasRes.error) {
      logError(
        "api.gm.contabilidad.resumen.get",
        pedidosRes.error || gastosRes.error || facturasRes.error,
        { userId: auth.userId },
      );
      return new Response(JSON.stringify({ ok: false, error: "No pudimos armar el resumen" }), {
        status: 500,
        headers: HEADERS,
      });
    }

    const pagosPorFactura = new Map<string, number>();
    for (const row of pagosFacturasRes.data ?? []) {
      if (!row.factura_id) continue;
      pagosPorFactura.set(
        row.factura_id,
        (pagosPorFactura.get(row.factura_id) ?? 0) + Number(row.monto_usd || 0),
      );
    }

    const categorias = new Map<string, string>();
    for (const c of catsRes.data ?? []) {
      categorias.set(c.id, c.nombre);
    }

    const resumen = buildResumen({
      periodo,
      pedidos: pedidosRes.data ?? [],
      gastos: gastosRes.data ?? [],
      facturas: facturasRes.data ?? [],
      pagosPorFactura,
      categorias,
    });

    return new Response(JSON.stringify({ ok: true, resumen }), {
      status: 200,
      headers: HEADERS,
    });
  } catch (err) {
    logError("api.gm.contabilidad.resumen.get", err);
    return new Response(JSON.stringify({ ok: false, error: "Error interno" }), {
      status: 500,
      headers: HEADERS,
    });
  }
};
