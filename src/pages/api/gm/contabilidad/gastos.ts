import type { APIRoute } from "astro";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceClient, type Database } from "../../../../lib/supabase/client";
import { authorizePermission } from "../../../../lib/staffAuth";
import {
  anularGastoSchema,
  createGastoSchema,
  estadoFacturaFromPagos,
  montoUsd,
  round2,
  updateGastoSchema,
} from "../../../../lib/contabilidad";
import { logError } from "../../../../lib/observability";
import { checkPeriodoAbierto } from "../../../../lib/contabilidadServer";
import { estadoErrorOperacion } from "../../../../lib/operaciones";
import { parseCursorReporte } from "../../../../lib/reportes";
import { leerPaginaReporte } from "../../../../lib/reportesServer";

const HEADERS = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};

async function recomputeFacturaEstado(
  supabase: SupabaseClient<Database>,
  facturaId: string,
): Promise<void> {
  const [{ data: factura }, { data: pagos }] = await Promise.all([
    supabase
      .from("facturas_compra")
      .select("id, monto_usd, estado")
      .eq("id", facturaId)
      .maybeSingle(),
    supabase
      .from("gastos")
      .select("monto_usd")
      .eq("factura_id", facturaId)
      .eq("anulado", false),
  ]);

  if (!factura || factura.estado === "anulada") return;
  const totalPagado = (pagos ?? []).reduce((acc, g) => acc + Number(g.monto_usd || 0), 0);
  const nextEstado = estadoFacturaFromPagos(Number(factura.monto_usd), totalPagado, false);
  if (nextEstado !== factura.estado) {
    await supabase.from("facturas_compra").update({ estado: nextEstado }).eq("id", facturaId);
  }
}

export const GET: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizePermission(request, "contabilidad.ver");
    if (!auth.ok) {
      return new Response(JSON.stringify({ ok: false, error: auth.error }), {
        status: auth.status,
        headers: HEADERS,
      });
    }

    const supabase = createServiceClient();
    if (!supabase) {
      return new Response(JSON.stringify({ ok: false, error: "Backend no configurado" }), {
        status: 503,
        headers: HEADERS,
      });
    }

    const url = new URL(request.url);
    const desde = url.searchParams.get("desde")?.trim() || "";
    const hasta = url.searchParams.get("hasta")?.trim() || "";
    const dateOk = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
    if ((desde && !dateOk(desde)) || (hasta && !dateOk(hasta)) || (desde && hasta && desde > hasta)) {
      return new Response(JSON.stringify({ ok: false, error: "Rango de fechas inválido" }), {
        status: 400,
        headers: HEADERS,
      });
    }

    if (url.searchParams.get("paginado") === "1") {
      let cursor;
      try {
        cursor = parseCursorReporte(url.searchParams.get("cursor"));
      } catch {
        return new Response(JSON.stringify({ ok: false, error: "Cursor de paginación inválido" }), {
          status: 400,
          headers: HEADERS,
        });
      }
      const page = await leerPaginaReporte<unknown>(supabase, "gastos", { desde, hasta, cursor });
      return new Response(JSON.stringify({ ok: true, gastos: page.rows, next: page.next }), {
        status: 200,
        headers: HEADERS,
      });
    }

    let gastosQuery = supabase
      .from("gastos")
      .select("*")
      .order("fecha", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(300);
    if (desde) gastosQuery = gastosQuery.gte("fecha", desde);
    if (hasta) gastosQuery = gastosQuery.lte("fecha", hasta);

    const [gastosRes, catsRes] = await Promise.all([
      gastosQuery,
      supabase
        .from("categorias_gasto")
        .select("*")
        .eq("activa", true)
        .order("orden", { ascending: true }),
    ]);

    if (gastosRes.error) {
      logError("api.gm.contabilidad.gastos.get", gastosRes.error, { userId: auth.userId });
      return new Response(JSON.stringify({ ok: false, error: "No pudimos cargar los gastos" }), {
        status: 500,
        headers: HEADERS,
      });
    }

    return new Response(
      JSON.stringify({
        ok: true,
        gastos: gastosRes.data ?? [],
        categorias: catsRes.data ?? [],
      }),
      { status: 200, headers: HEADERS },
    );
  } catch (err) {
    logError("api.gm.contabilidad.gastos.get", err);
    return new Response(JSON.stringify({ ok: false, error: "Error interno" }), {
      status: 500,
      headers: HEADERS,
    });
  }
};

export const POST: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizePermission(request, "contabilidad.editar");
    if (!auth.ok) {
      return new Response(JSON.stringify({ ok: false, error: auth.error }), {
        status: auth.status,
        headers: HEADERS,
      });
    }

    const parsed = createGastoSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return new Response(
        JSON.stringify({ ok: false, error: parsed.error.issues[0]?.message || "Datos inválidos" }),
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

    const usd = montoUsd(parsed.data.moneda, parsed.data.monto, parsed.data.tasa);
    const rpcPayload = {
      fecha: parsed.data.fecha,
      categoria_id: parsed.data.categoria_id,
      concepto: parsed.data.concepto,
      moneda: parsed.data.moneda,
      monto: round2(parsed.data.monto),
      tasa: parsed.data.tasa ?? null,
      monto_usd: usd,
      metodo_pago: parsed.data.metodo_pago,
      referencia: parsed.data.referencia || null,
      proveedor_id: parsed.data.proveedor_id ?? null,
      factura_id: parsed.data.factura_id ?? null,
    };

    const rpcRes = await (supabase as any).rpc("ops_gasto_registrar", {
      p_datos: rpcPayload,
      p_actor: auth.userId,
    });
    if (!rpcRes.error && rpcRes.data?.gasto) {
      return new Response(JSON.stringify({ ok: true, gasto: rpcRes.data.gasto }), {
        status: 201,
        headers: HEADERS,
      });
    }
    if (rpcRes.error && rpcRes.error.code !== "PGRST202" && rpcRes.error.code !== "42883") {
      const status = estadoErrorOperacion(rpcRes.error, 500);
      if (status >= 400 && status < 500) {
        return new Response(JSON.stringify({ ok: false, error: rpcRes.error.message }), {
          status,
          headers: HEADERS,
        });
      }
      logError("api.gm.contabilidad.gastos.post.rpc", rpcRes.error, { userId: auth.userId });
      return new Response(JSON.stringify({ ok: false, error: "No pudimos registrar el gasto" }), {
        status: 500,
        headers: HEADERS,
      });
    }

    const periodoCheck = await checkPeriodoAbierto(supabase, parsed.data.fecha);
    if (!periodoCheck.ok) {
      return new Response(JSON.stringify({ ok: false, error: periodoCheck.error }), {
        status: periodoCheck.status,
        headers: HEADERS,
      });
    }

    let proveedorId = parsed.data.proveedor_id ?? null;
    if (parsed.data.factura_id) {
      const { data: fac } = await supabase
        .from("facturas_compra")
        .select("id, proveedor_id, estado, monto_usd")
        .eq("id", parsed.data.factura_id)
        .maybeSingle();
      if (!fac) {
        return new Response(JSON.stringify({ ok: false, error: "Factura no encontrada" }), {
          status: 404,
          headers: HEADERS,
        });
      }
      if (fac.estado === "anulada") {
        return new Response(JSON.stringify({ ok: false, error: "No se puede pagar una factura anulada" }), {
          status: 409,
          headers: HEADERS,
        });
      }
      if (fac.estado === "pagada") {
        return new Response(JSON.stringify({ ok: false, error: "La factura ya está pagada" }), {
          status: 409,
          headers: HEADERS,
        });
      }
      const { data: abonos } = await supabase
        .from("gastos")
        .select("monto_usd")
        .eq("factura_id", fac.id)
        .eq("anulado", false);
      const pagadoActual = round2((abonos ?? []).reduce((sum, row) => sum + Number(row.monto_usd || 0), 0));
      const saldo = round2(Math.max(0, Number(fac.monto_usd || 0) - pagadoActual));
      if (usd > round2(saldo + 0.01)) {
        return new Response(
          JSON.stringify({
            ok: false,
            error: `El abono ($${usd.toFixed(2)}) supera el saldo pendiente de la factura ($${saldo.toFixed(2)}).`,
          }),
          { status: 409, headers: HEADERS },
        );
      }
      proveedorId = fac.proveedor_id;
    }

    const payload: Database["public"]["Tables"]["gastos"]["Insert"] = {
      fecha: parsed.data.fecha,
      categoria_id: parsed.data.categoria_id,
      concepto: parsed.data.concepto,
      moneda: parsed.data.moneda,
      monto: round2(parsed.data.monto),
      tasa: parsed.data.tasa ?? null,
      monto_usd: usd,
      metodo_pago: parsed.data.metodo_pago,
      referencia: parsed.data.referencia || null,
      proveedor_id: proveedorId,
      factura_id: parsed.data.factura_id ?? null,
      anulado: false,
    };

    const { data, error } = await supabase
      .from("gastos")
      .insert(payload)
      .select("*")
      .single();

    if (error) {
      logError("api.gm.contabilidad.gastos.post", error, { userId: auth.userId });
      return new Response(JSON.stringify({ ok: false, error: "No pudimos registrar el gasto" }), {
        status: 500,
        headers: HEADERS,
      });
    }

    if (data.factura_id) {
      await recomputeFacturaEstado(supabase, data.factura_id);
    }

    return new Response(JSON.stringify({ ok: true, gasto: data }), {
      status: 201,
      headers: HEADERS,
    });
  } catch (err) {
    logError("api.gm.contabilidad.gastos.post", err);
    return new Response(JSON.stringify({ ok: false, error: "Error interno" }), {
      status: 500,
      headers: HEADERS,
    });
  }
};

export const PATCH: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizePermission(request, "contabilidad.editar");
    if (!auth.ok) {
      return new Response(JSON.stringify({ ok: false, error: auth.error }), {
        status: auth.status,
        headers: HEADERS,
      });
    }

    const body = await request.json().catch(() => null);
    const isAnular = Boolean(body && typeof body === "object" && (body as Record<string, unknown>).anulado === true);

    const supabase = createServiceClient();
    if (!supabase) {
      return new Response(JSON.stringify({ ok: false, error: "Backend no configurado" }), {
        status: 503,
        headers: HEADERS,
      });
    }

    if (isAnular) {
      const parsed = anularGastoSchema.safeParse(body);
      if (!parsed.success) {
        return new Response(
          JSON.stringify({ ok: false, error: parsed.error.issues[0]?.message || "Datos inválidos" }),
          { status: 400, headers: HEADERS },
        );
      }

      const rpcRes = await (supabase as any).rpc("ops_gasto_anular", {
        p_gasto_id: parsed.data.id,
        p_actor: auth.userId,
        p_motivo: null,
      });
      if (!rpcRes.error && rpcRes.data?.gasto) {
        return new Response(JSON.stringify({ ok: true, gasto: rpcRes.data.gasto }), {
          status: 200,
          headers: HEADERS,
        });
      }
      if (rpcRes.error && rpcRes.error.code !== "PGRST202" && rpcRes.error.code !== "42883") {
        const status = estadoErrorOperacion(rpcRes.error, 500);
        if (status >= 400 && status < 500) {
          return new Response(JSON.stringify({ ok: false, error: rpcRes.error.message }), {
            status,
            headers: HEADERS,
          });
        }
        logError("api.gm.contabilidad.gastos.patch.rpc", rpcRes.error, { userId: auth.userId, id: parsed.data.id });
        return new Response(JSON.stringify({ ok: false, error: "No pudimos anular el gasto" }), {
          status: 500,
          headers: HEADERS,
        });
      }

      const { data: existingGasto } = await supabase
        .from("gastos")
        .select("id, fecha")
        .eq("id", parsed.data.id)
        .maybeSingle();
      if (existingGasto?.fecha) {
        const periodoCheck = await checkPeriodoAbierto(supabase, existingGasto.fecha);
        if (!periodoCheck.ok) {
          return new Response(JSON.stringify({ ok: false, error: periodoCheck.error }), {
            status: periodoCheck.status,
            headers: HEADERS,
          });
        }
      }

      const { data, error } = await (supabase as any)
        .from("gastos")
        .update({ anulado: true, anulado_at: new Date().toISOString(), anulado_por: auth.userId })
        .eq("id", parsed.data.id)
        .select("*")
        .single();

      if (error) {
        logError("api.gm.contabilidad.gastos.patch", error, { userId: auth.userId, id: parsed.data.id });
        return new Response(JSON.stringify({ ok: false, error: "No pudimos anular el gasto" }), {
          status: 500,
          headers: HEADERS,
        });
      }

      if (data.factura_id) {
        await recomputeFacturaEstado(supabase, data.factura_id);
      }

      return new Response(JSON.stringify({ ok: true, gasto: data }), {
        status: 200,
        headers: HEADERS,
      });
    }

    const parsedUpdate = updateGastoSchema.safeParse(body);
    if (!parsedUpdate.success) {
      return new Response(
        JSON.stringify({ ok: false, error: parsedUpdate.error.issues[0]?.message || "Datos inválidos" }),
        { status: 400, headers: HEADERS },
      );
    }

    const { data: existing } = await supabase
      .from("gastos")
      .select("id, fecha, anulado")
      .eq("id", parsedUpdate.data.id)
      .maybeSingle();
    if (!existing) {
      return new Response(JSON.stringify({ ok: false, error: "Gasto no encontrado" }), {
        status: 404,
        headers: HEADERS,
      });
    }
    if (existing.anulado) {
      return new Response(JSON.stringify({ ok: false, error: "No se puede editar un gasto anulado" }), {
        status: 409,
        headers: HEADERS,
      });
    }

    const checkOrig = await checkPeriodoAbierto(supabase, existing.fecha);
    if (!checkOrig.ok) {
      return new Response(JSON.stringify({ ok: false, error: checkOrig.error }), {
        status: checkOrig.status,
        headers: HEADERS,
      });
    }
    if (parsedUpdate.data.fecha && parsedUpdate.data.fecha !== existing.fecha) {
      const checkNext = await checkPeriodoAbierto(supabase, parsedUpdate.data.fecha);
      if (!checkNext.ok) {
        return new Response(JSON.stringify({ ok: false, error: checkNext.error }), {
          status: checkNext.status,
          headers: HEADERS,
        });
      }
    }

    const patch: Database["public"]["Tables"]["gastos"]["Update"] = {};
    if (parsedUpdate.data.fecha !== undefined) patch.fecha = parsedUpdate.data.fecha;
    if (parsedUpdate.data.categoria_id !== undefined) patch.categoria_id = parsedUpdate.data.categoria_id;
    if (parsedUpdate.data.concepto !== undefined) patch.concepto = parsedUpdate.data.concepto;
    if (parsedUpdate.data.metodo_pago !== undefined) patch.metodo_pago = parsedUpdate.data.metodo_pago;
    if (parsedUpdate.data.referencia !== undefined) patch.referencia = parsedUpdate.data.referencia || null;

    if (Object.keys(patch).length === 0) {
      return new Response(JSON.stringify({ ok: false, error: "Nada para actualizar" }), {
        status: 400,
        headers: HEADERS,
      });
    }

    const { data, error } = await supabase
      .from("gastos")
      .update(patch)
      .eq("id", parsedUpdate.data.id)
      .select("*")
      .single();

    if (error) {
      logError("api.gm.contabilidad.gastos.patch.update", error, { userId: auth.userId, id: parsedUpdate.data.id });
      return new Response(JSON.stringify({ ok: false, error: "No pudimos actualizar el gasto" }), {
        status: 500,
        headers: HEADERS,
      });
    }

    return new Response(JSON.stringify({ ok: true, gasto: data }), {
      status: 200,
      headers: HEADERS,
    });
  } catch (err) {
    logError("api.gm.contabilidad.gastos.patch", err);
    return new Response(JSON.stringify({ ok: false, error: "Error interno" }), {
      status: 500,
      headers: HEADERS,
    });
  }
};
