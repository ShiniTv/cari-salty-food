import type { APIRoute } from "astro";
import { z } from "zod";
import { authorizePermission } from "../../../lib/staffAuth";
import { createServiceClient, type Database } from "../../../lib/supabase/client";
import { logError } from "../../../lib/observability";
import { metodoPagoCreateSchema, metodoPagoPatchSchema } from "../../../lib/metodosPago";

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

const deleteSchema = z.object({ id: z.uuid() });

/** GM-only CRUD for configurable payment methods (banks, Pago Móvil, Binance Pay, Zelle). */
export const GET: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizePermission(request, "metodos_pago.editar");
    if (!auth.ok) return json(auth.status, { ok: false, error: auth.error });

    const supabase = createServiceClient();
    if (!supabase) return json(503, { ok: false, error: "Servicio no configurado" });

    const { data, error } = await supabase
      .from("metodos_pago")
      .select("*")
      .order("orden", { ascending: true })
      .order("created_at", { ascending: true });
    if (error) throw error;

    return json(200, { ok: true, metodos: data ?? [] });
  } catch (err) {
    logError("api.gm.metodos_pago.get", err);
    return json(500, { ok: false, error: "Error cargando métodos de pago" });
  }
};

export const POST: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizePermission(request, "metodos_pago.editar");
    if (!auth.ok) return json(auth.status, { ok: false, error: auth.error });

    const parsed = metodoPagoCreateSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      const msg = parsed.error.issues[0]?.message || "Datos inválidos";
      return json(400, { ok: false, error: msg });
    }

    const supabase = createServiceClient();
    if (!supabase) return json(503, { ok: false, error: "Servicio no configurado" });

    const insertRow: Database["public"]["Tables"]["metodos_pago"]["Insert"] = {
      tipo: parsed.data.tipo,
      nombre: parsed.data.nombre,
      moneda: parsed.data.moneda,
      datos_json: parsed.data.datos_json,
      instrucciones: parsed.data.instrucciones ?? null,
      activo: parsed.data.activo,
      orden: parsed.data.orden,
    };

    const { data, error } = await supabase
      .from("metodos_pago")
      .insert(insertRow)
      .select("*")
      .single();
    if (error) throw error;

    return json(201, { ok: true, metodo: data });
  } catch (err) {
    logError("api.gm.metodos_pago.post", err);
    return json(500, { ok: false, error: "No pudimos crear el método de pago" });
  }
};

export const PATCH: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizePermission(request, "metodos_pago.editar");
    if (!auth.ok) return json(auth.status, { ok: false, error: auth.error });

    const parsed = metodoPagoPatchSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      const msg = parsed.error.issues[0]?.message || "Datos inválidos";
      return json(400, { ok: false, error: msg });
    }

    const { id, ...rest } = parsed.data;
    const patch: Database["public"]["Tables"]["metodos_pago"]["Update"] = {};
    if (rest.tipo !== undefined) patch.tipo = rest.tipo;
    if (rest.nombre !== undefined) patch.nombre = rest.nombre;
    if (rest.moneda !== undefined) patch.moneda = rest.moneda;
    if (rest.datos_json !== undefined) patch.datos_json = rest.datos_json;
    if (rest.instrucciones !== undefined) patch.instrucciones = rest.instrucciones;
    if (rest.activo !== undefined) patch.activo = rest.activo;
    if (rest.orden !== undefined) patch.orden = rest.orden;

    if (Object.keys(patch).length === 0) {
      return json(400, { ok: false, error: "Sin cambios para guardar" });
    }

    const supabase = createServiceClient();
    if (!supabase) return json(503, { ok: false, error: "Servicio no configurado" });

    const { data, error } = await supabase
      .from("metodos_pago")
      .update(patch)
      .eq("id", id)
      .select("*")
      .maybeSingle();
    if (error) throw error;
    if (!data) return json(404, { ok: false, error: "Método de pago no encontrado" });

    return json(200, { ok: true, metodo: data });
  } catch (err) {
    logError("api.gm.metodos_pago.patch", err);
    return json(500, { ok: false, error: "No pudimos actualizar el método de pago" });
  }
};

export const DELETE: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizePermission(request, "metodos_pago.editar");
    if (!auth.ok) return json(auth.status, { ok: false, error: auth.error });

    const parsed = deleteSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return json(400, { ok: false, error: "ID inválido" });

    const supabase = createServiceClient();
    if (!supabase) return json(503, { ok: false, error: "Servicio no configurado" });

    const { error } = await supabase.from("metodos_pago").delete().eq("id", parsed.data.id);
    if (error) throw error;

    return json(200, { ok: true });
  } catch (err) {
    logError("api.gm.metodos_pago.delete", err);
    return json(500, { ok: false, error: "No pudimos eliminar el método de pago" });
  }
};
