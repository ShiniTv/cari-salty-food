import type { APIRoute } from "astro";
import { createServiceClient, type Database } from "../../../lib/supabase/client";
import { authorizePermission, authorizeStaff } from "../../../lib/staffAuth";
import {
  createMesaSchema,
  deleteMesaSchema,
  generateMesaQrToken,
  updateMesaSchema,
} from "../../../lib/mesas";
import { logError } from "../../../lib/observability";

const HEADERS = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};

export const GET: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizeStaff(request, ["gm", "recepcion", "cocina", "mesero"]);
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

    const { data, error } = await supabase
      .from("mesas")
      .select("*")
      .order("sort_order", { ascending: true })
      .order("numero", { ascending: true });

    if (error) {
      logError("api.gm.mesas.get", error, { userId: auth.userId });
      return new Response(JSON.stringify({ ok: false, error: "No pudimos cargar las mesas" }), {
        status: 500,
        headers: HEADERS,
      });
    }

    return new Response(JSON.stringify({ ok: true, mesas: data ?? [] }), {
      status: 200,
      headers: HEADERS,
    });
  } catch (err) {
    logError("api.gm.mesas.get", err);
    return new Response(JSON.stringify({ ok: false, error: "Error interno" }), {
      status: 500,
      headers: HEADERS,
    });
  }
};

export const POST: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizePermission(request, "salon.operar");
    if (!auth.ok) {
      return new Response(JSON.stringify({ ok: false, error: auth.error }), {
        status: auth.status,
        headers: HEADERS,
      });
    }

    const parsed = createMesaSchema.safeParse(await request.json().catch(() => null));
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

    const body = parsed.data;
    const { data, error } = await supabase
      .from("mesas")
      .insert({
        numero: body.numero,
        etiqueta: body.etiqueta || null,
        zona: body.zona,
        capacidad: body.capacidad ?? null,
        activa: body.activa,
        sort_order: body.sort_order ?? body.numero,
        qr_token: generateMesaQrToken(),
      })
      .select("*")
      .single();

    if (error) {
      const isDup = error.code === "23505" || error.message.toLowerCase().includes("duplicate");
      if (!isDup) logError("api.gm.mesas.post", error, { userId: auth.userId });
      return new Response(
        JSON.stringify({
          ok: false,
          error: isDup ? `Ya existe la mesa ${body.numero}` : "No pudimos crear la mesa",
        }),
        { status: isDup ? 409 : 500, headers: HEADERS },
      );
    }

    return new Response(JSON.stringify({ ok: true, mesa: data }), { status: 201, headers: HEADERS });
  } catch (err) {
    logError("api.gm.mesas.post", err);
    return new Response(JSON.stringify({ ok: false, error: "Error interno" }), {
      status: 500,
      headers: HEADERS,
    });
  }
};

export const PATCH: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizePermission(request, "salon.operar");
    if (!auth.ok) {
      return new Response(JSON.stringify({ ok: false, error: auth.error }), {
        status: auth.status,
        headers: HEADERS,
      });
    }

    const parsed = updateMesaSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return new Response(
        JSON.stringify({ ok: false, error: parsed.error.issues[0]?.message || "Datos inválidos" }),
        { status: 400, headers: HEADERS },
      );
    }

    const { id, ...rest } = parsed.data;
    const patch: Database["public"]["Tables"]["mesas"]["Update"] = {};
    if (rest.numero !== undefined) patch.numero = rest.numero;
    if (rest.etiqueta !== undefined) patch.etiqueta = rest.etiqueta || null;
    if (rest.zona !== undefined) patch.zona = rest.zona;
    if (rest.capacidad !== undefined) patch.capacidad = rest.capacidad ?? null;
    if (rest.activa !== undefined) patch.activa = rest.activa;
    if (rest.sort_order !== undefined) patch.sort_order = rest.sort_order;

    if (Object.keys(patch).length === 0) {
      return new Response(JSON.stringify({ ok: false, error: "Sin cambios para aplicar" }), {
        status: 400,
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

    const { data, error } = await supabase
      .from("mesas")
      .update(patch)
      .eq("id", id)
      .select("*")
      .maybeSingle();

    if (error) {
      const isDup = error.code === "23505" || error.message.toLowerCase().includes("duplicate");
      if (!isDup) logError("api.gm.mesas.patch", error, { userId: auth.userId, id });
      return new Response(
        JSON.stringify({
          ok: false,
          error: isDup ? "Ya existe otra mesa con ese número" : "No pudimos actualizar la mesa",
        }),
        { status: isDup ? 409 : 500, headers: HEADERS },
      );
    }

    if (!data) {
      return new Response(JSON.stringify({ ok: false, error: "Mesa no encontrada" }), {
        status: 404,
        headers: HEADERS,
      });
    }

    return new Response(JSON.stringify({ ok: true, mesa: data }), { status: 200, headers: HEADERS });
  } catch (err) {
    logError("api.gm.mesas.patch", err);
    return new Response(JSON.stringify({ ok: false, error: "Error interno" }), {
      status: 500,
      headers: HEADERS,
    });
  }
};

export const DELETE: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizePermission(request, "salon.operar");
    if (!auth.ok) {
      return new Response(JSON.stringify({ ok: false, error: auth.error }), {
        status: auth.status,
        headers: HEADERS,
      });
    }

    const parsed = deleteMesaSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return new Response(JSON.stringify({ ok: false, error: "ID de mesa inválido" }), {
        status: 400,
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

    // Refuse to delete a table that still has open unpaid rounds.
    const { data: openOrders, error: openErr } = await supabase
      .from("pedidos")
      .select("id")
      .eq("mesa_id", parsed.data.id)
      .in("estado", ["en_preparacion", "listo", "entregado", "esperando_pago"])
      .limit(1);

    if (openErr) {
      logError("api.gm.mesas.delete.check", openErr, { userId: auth.userId, id: parsed.data.id });
      return new Response(JSON.stringify({ ok: false, error: "No pudimos verificar la mesa" }), {
        status: 500,
        headers: HEADERS,
      });
    }
    if (openOrders && openOrders.length > 0) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: "Esta mesa tiene rondas abiertas sin cobrar. Cobrá o cerrá la cuenta antes de eliminarla.",
        }),
        { status: 409, headers: HEADERS },
      );
    }

    const { data: deleted, error } = await supabase
      .from("mesas")
      .delete()
      .eq("id", parsed.data.id)
      .select("id");

    if (error) {
      logError("api.gm.mesas.delete", error, { userId: auth.userId, id: parsed.data.id });
      return new Response(JSON.stringify({ ok: false, error: "No pudimos eliminar la mesa" }), {
        status: 500,
        headers: HEADERS,
      });
    }

    if (!deleted?.length) {
      return new Response(JSON.stringify({ ok: false, error: "Mesa no encontrada" }), {
        status: 404,
        headers: HEADERS,
      });
    }

    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: HEADERS });
  } catch (err) {
    logError("api.gm.mesas.delete", err);
    return new Response(JSON.stringify({ ok: false, error: "Error interno" }), {
      status: 500,
      headers: HEADERS,
    });
  }
};
