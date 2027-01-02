import type { APIRoute } from "astro";
import { createServiceClient, type Database } from "../../../../lib/supabase/client";
import { authorizePermission } from "../../../../lib/staffAuth";
import {
  anularFacturaSchema,
  createFacturaSchema,
  montoUsd,
  round2,
  updateFacturaSchema,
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
      const page = await leerPaginaReporte<unknown>(supabase, "facturas", { desde, hasta, cursor });
      return new Response(JSON.stringify({ ok: true, facturas: page.rows, next: page.next }), {
        status: 200,
        headers: HEADERS,
      });
    }

    let facturasQuery = supabase
      .from("facturas_compra")
      .select("*")
      .order("fecha", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(300);
    if (desde) facturasQuery = facturasQuery.gte("fecha", desde);
    if (hasta) facturasQuery = facturasQuery.lte("fecha", hasta);

    const facturasRes = await facturasQuery;

    if (facturasRes.error) {
      logError("api.gm.contabilidad.facturas.get", facturasRes.error, { userId: auth.userId });
      return new Response(JSON.stringify({ ok: false, error: "No pudimos cargar las facturas" }), {
        status: 500,
        headers: HEADERS,
      });
    }

    const facturaIds = (facturasRes.data ?? []).map((f) => f.id);
    const pagadoMap = new Map<string, number>();
    // Limitar el tamaño de la URL y recorrer todas las páginas de abonos.
    for (let i = 0; i < facturaIds.length; i += 100) {
      const ids = facturaIds.slice(i, i + 100);
      let lastId: string | null = null;
      for (;;) {
        let query = supabase
          .from("gastos")
          .select("id, factura_id, monto_usd")
          .eq("anulado", false)
          .in("factura_id", ids)
          .order("id", { ascending: true })
          .limit(500);
        if (lastId) query = query.gt("id", lastId);
        const { data, error } = await query;
        if (error) throw error;
        const rows = data ?? [];
        for (const row of rows) {
          if (!row.factura_id) continue;
          pagadoMap.set(
            row.factura_id,
            (pagadoMap.get(row.factura_id) ?? 0) + Number(row.monto_usd || 0),
          );
        }
        if (rows.length === 0) break;
        lastId = rows[rows.length - 1].id;
      }
    }

    const facturas = (facturasRes.data ?? []).map((f) => {
      const pagado = round2(pagadoMap.get(f.id) ?? 0);
      const saldo = f.estado === "anulada" ? 0 : round2(Math.max(0, Number(f.monto_usd) - pagado));
      return { ...f, pagado_usd: pagado, saldo_usd: saldo };
    });

    return new Response(JSON.stringify({ ok: true, facturas }), {
      status: 200,
      headers: HEADERS,
    });
  } catch (err) {
    logError("api.gm.contabilidad.facturas.get", err);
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

    const parsed = createFacturaSchema.safeParse(await request.json().catch(() => null));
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

    const periodoCheck = await checkPeriodoAbierto(supabase, parsed.data.fecha);
    if (!periodoCheck.ok) {
      return new Response(JSON.stringify({ ok: false, error: periodoCheck.error }), {
        status: periodoCheck.status,
        headers: HEADERS,
      });
    }

    const usd = montoUsd(parsed.data.moneda, parsed.data.monto, parsed.data.tasa);
    const payload = {
      proveedor_id: parsed.data.proveedor_id,
      numero: parsed.data.numero,
      numero_control: parsed.data.numero_control || null,
      fecha: parsed.data.fecha,
      vencimiento: parsed.data.vencimiento || null,
      categoria_id: parsed.data.categoria_id,
      moneda: parsed.data.moneda,
      monto: round2(parsed.data.monto),
      tasa: parsed.data.tasa ?? null,
      monto_usd: usd,
      exento_usd: parsed.data.exento_usd ?? 0,
      base_imponible_usd: parsed.data.base_imponible_usd ?? 0,
      iva_pct: parsed.data.iva_pct ?? 0,
      iva_usd: parsed.data.iva_usd ?? 0,
      igtf_usd: parsed.data.igtf_usd ?? 0,
      retencion_iva_usd: parsed.data.retencion_iva_usd ?? 0,
      retencion_islr_usd: parsed.data.retencion_islr_usd ?? 0,
      estado: "pendiente",
      notas: parsed.data.notas || null,
    } as Database["public"]["Tables"]["facturas_compra"]["Insert"];

    const { data, error } = await supabase
      .from("facturas_compra")
      .insert(payload)
      .select("*")
      .single();

    if (error) {
      if (error.code === "23505") {
        return new Response(
          JSON.stringify({ ok: false, error: "Ya existe una factura activa con ese número para este proveedor." }),
          { status: 409, headers: HEADERS },
        );
      }
      logError("api.gm.contabilidad.facturas.post", error, { userId: auth.userId });
      return new Response(JSON.stringify({ ok: false, error: "No pudimos registrar la factura" }), {
        status: 500,
        headers: HEADERS,
      });
    }

    return new Response(
      JSON.stringify({ ok: true, factura: { ...data, pagado_usd: 0, saldo_usd: usd } }),
      { status: 201, headers: HEADERS },
    );
  } catch (err) {
    logError("api.gm.contabilidad.facturas.post", err);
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
    const isAnular = Boolean(body && typeof body === "object" && (body as Record<string, unknown>).anulada === true);

    const supabase = createServiceClient();
    if (!supabase) {
      return new Response(JSON.stringify({ ok: false, error: "Backend no configurado" }), {
        status: 503,
        headers: HEADERS,
      });
    }

    if (isAnular) {
      const parsed = anularFacturaSchema.safeParse(body);
      if (!parsed.success) {
        return new Response(
          JSON.stringify({ ok: false, error: parsed.error.issues[0]?.message || "Datos inválidos" }),
          { status: 400, headers: HEADERS },
        );
      }

      const rpcRes = await (supabase as any).rpc("ops_factura_anular", {
        p_factura_id: parsed.data.id,
        p_actor: auth.userId,
        p_motivo: null,
      });
      if (!rpcRes.error && rpcRes.data?.factura) {
        return new Response(JSON.stringify({ ok: true, factura: rpcRes.data.factura }), {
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
        logError("api.gm.contabilidad.facturas.patch.rpc", rpcRes.error, { userId: auth.userId, id: parsed.data.id });
        return new Response(JSON.stringify({ ok: false, error: "No pudimos anular la factura" }), {
          status: 500,
          headers: HEADERS,
        });
      }

      // No se anula una factura que todavía tiene pagos vivos.
      const { data: pagos, error: pagosErr } = await supabase
        .from("gastos")
        .select("id")
        .eq("factura_id", parsed.data.id)
        .eq("anulado", false)
        .limit(1);

      if (pagosErr) {
        logError("api.gm.contabilidad.facturas.patch.check", pagosErr, { userId: auth.userId });
        return new Response(JSON.stringify({ ok: false, error: "No pudimos verificar los pagos" }), {
          status: 500,
          headers: HEADERS,
        });
      }

      if ((pagos ?? []).length > 0) {
        return new Response(
          JSON.stringify({
            ok: false,
            error: "Esta factura tiene pagos activos. Anulá esos pagos antes de anular la factura.",
          }),
          { status: 409, headers: HEADERS },
        );
      }

      const { data: existingFac } = await supabase
        .from("facturas_compra")
        .select("id, fecha")
        .eq("id", parsed.data.id)
        .maybeSingle();
      if (existingFac?.fecha) {
        const periodoCheck = await checkPeriodoAbierto(supabase, existingFac.fecha);
        if (!periodoCheck.ok) {
          return new Response(JSON.stringify({ ok: false, error: periodoCheck.error }), {
            status: periodoCheck.status,
            headers: HEADERS,
          });
        }
      }

      const { data, error } = await (supabase as any)
        .from("facturas_compra")
        .update({ estado: "anulada", anulado_at: new Date().toISOString(), anulado_por: auth.userId })
        .eq("id", parsed.data.id)
        .select("*")
        .single();

      if (error) {
        logError("api.gm.contabilidad.facturas.patch", error, { userId: auth.userId, id: parsed.data.id });
        return new Response(JSON.stringify({ ok: false, error: "No pudimos anular la factura" }), {
          status: 500,
          headers: HEADERS,
        });
      }

      return new Response(JSON.stringify({ ok: true, factura: data }), {
        status: 200,
        headers: HEADERS,
      });
    }

    const parsedUpdate = updateFacturaSchema.safeParse(body);
    if (!parsedUpdate.success) {
      return new Response(
        JSON.stringify({ ok: false, error: parsedUpdate.error.issues[0]?.message || "Datos inválidos" }),
        { status: 400, headers: HEADERS },
      );
    }

    const { data: existing } = await supabase
      .from("facturas_compra")
      .select("id, fecha, estado")
      .eq("id", parsedUpdate.data.id)
      .maybeSingle();
    if (!existing) {
      return new Response(JSON.stringify({ ok: false, error: "Factura no encontrada" }), {
        status: 404,
        headers: HEADERS,
      });
    }
    if (existing.estado === "anulada") {
      return new Response(JSON.stringify({ ok: false, error: "No se puede editar una factura anulada" }), {
        status: 409,
        headers: HEADERS,
      });
    }

    const periodoCheck = await checkPeriodoAbierto(supabase, existing.fecha);
    if (!periodoCheck.ok) {
      return new Response(JSON.stringify({ ok: false, error: periodoCheck.error }), {
        status: periodoCheck.status,
        headers: HEADERS,
      });
    }

    const patch: Database["public"]["Tables"]["facturas_compra"]["Update"] = {};
    if (parsedUpdate.data.numero_control !== undefined) {
      (patch as Record<string, unknown>).numero_control = parsedUpdate.data.numero_control || null;
    }
    if (parsedUpdate.data.vencimiento !== undefined) patch.vencimiento = parsedUpdate.data.vencimiento || null;
    if (parsedUpdate.data.categoria_id !== undefined) patch.categoria_id = parsedUpdate.data.categoria_id;
    if (parsedUpdate.data.notas !== undefined) patch.notas = parsedUpdate.data.notas || null;

    if (Object.keys(patch).length === 0) {
      return new Response(JSON.stringify({ ok: false, error: "Nada para actualizar" }), {
        status: 400,
        headers: HEADERS,
      });
    }

    const { data, error } = await supabase
      .from("facturas_compra")
      .update(patch)
      .eq("id", parsedUpdate.data.id)
      .select("*")
      .single();

    if (error) {
      logError("api.gm.contabilidad.facturas.patch.update", error, { userId: auth.userId, id: parsedUpdate.data.id });
      return new Response(JSON.stringify({ ok: false, error: "No pudimos actualizar la factura" }), {
        status: 500,
        headers: HEADERS,
      });
    }

    return new Response(JSON.stringify({ ok: true, factura: data }), {
      status: 200,
      headers: HEADERS,
    });
  } catch (err) {
    logError("api.gm.contabilidad.facturas.patch", err);
    return new Response(JSON.stringify({ ok: false, error: "Error interno" }), {
      status: 500,
      headers: HEADERS,
    });
  }
};
