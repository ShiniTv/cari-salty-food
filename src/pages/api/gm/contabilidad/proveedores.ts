import type { APIRoute } from "astro";
import { createServiceClient, type Database } from "../../../../lib/supabase/client";
import { authorizePermission } from "../../../../lib/staffAuth";
import { createProveedorSchema, updateProveedorSchema } from "../../../../lib/contabilidad";
import { logError } from "../../../../lib/observability";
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
      const page = await leerPaginaReporte<unknown>(supabase, "proveedores", { cursor });
      return new Response(JSON.stringify({ ok: true, proveedores: page.rows, next: page.next }), {
        status: 200,
        headers: HEADERS,
      });
    }

    const { data, error } = await supabase
      .from("proveedores")
      .select("*")
      .order("activo", { ascending: false })
      .order("nombre", { ascending: true });

    if (error) {
      logError("api.gm.contabilidad.proveedores.get", error, { userId: auth.userId });
      return new Response(JSON.stringify({ ok: false, error: "No pudimos cargar los proveedores" }), {
        status: 500,
        headers: HEADERS,
      });
    }

    return new Response(JSON.stringify({ ok: true, proveedores: data ?? [] }), {
      status: 200,
      headers: HEADERS,
    });
  } catch (err) {
    logError("api.gm.contabilidad.proveedores.get", err);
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

    const parsed = createProveedorSchema.safeParse(await request.json().catch(() => null));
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

    const payload = {
      nombre: parsed.data.nombre,
      rif: parsed.data.rif || null,
      telefono: parsed.data.telefono || null,
      email: parsed.data.email || null,
      direccion: parsed.data.direccion || null,
      nota: parsed.data.nota || null,
      activo: true,
    } as Database["public"]["Tables"]["proveedores"]["Insert"];

    const { data, error } = await supabase
      .from("proveedores")
      .insert(payload)
      .select("*")
      .single();

    if (error) {
      logError("api.gm.contabilidad.proveedores.post", error, { userId: auth.userId });
      return new Response(JSON.stringify({ ok: false, error: "No pudimos crear el proveedor" }), {
        status: 500,
        headers: HEADERS,
      });
    }

    return new Response(JSON.stringify({ ok: true, proveedor: data }), {
      status: 201,
      headers: HEADERS,
    });
  } catch (err) {
    logError("api.gm.contabilidad.proveedores.post", err);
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

    const parsed = updateProveedorSchema.safeParse(await request.json().catch(() => null));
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

    const { id, ...rest } = parsed.data;
    const update: Database["public"]["Tables"]["proveedores"]["Update"] = {};
    if (rest.nombre !== undefined) update.nombre = rest.nombre;
    if (rest.rif !== undefined) update.rif = rest.rif || null;
    if (rest.telefono !== undefined) update.telefono = rest.telefono || null;
    if (rest.direccion !== undefined) update.direccion = rest.direccion || null;
    if (rest.email !== undefined) update.email = rest.email || null;
    if (rest.nota !== undefined) update.nota = rest.nota || null;
    if (rest.activo !== undefined) update.activo = rest.activo;

    const { data, error } = await supabase
      .from("proveedores")
      .update(update)
      .eq("id", id)
      .select("*")
      .single();

    if (error) {
      logError("api.gm.contabilidad.proveedores.patch", error, { userId: auth.userId, id });
      return new Response(JSON.stringify({ ok: false, error: "No pudimos actualizar el proveedor" }), {
        status: 500,
        headers: HEADERS,
      });
    }

    return new Response(JSON.stringify({ ok: true, proveedor: data }), {
      status: 200,
      headers: HEADERS,
    });
  } catch (err) {
    logError("api.gm.contabilidad.proveedores.patch", err);
    return new Response(JSON.stringify({ ok: false, error: "Error interno" }), {
      status: 500,
      headers: HEADERS,
    });
  }
};
