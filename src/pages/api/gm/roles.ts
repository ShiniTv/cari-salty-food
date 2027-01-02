import type { APIRoute } from "astro";
import { authorizePermission } from "../../../lib/staffAuth";
import { createServiceClient } from "../../../lib/supabase/client";
import { logError } from "../../../lib/observability";
import {
  createRoleSchema,
  DEFAULT_ROLE_DEFINITIONS,
  deleteRoleSchema,
  sanitizePermisos,
  updateRoleSchema,
  validateRoleInvariants,
  type RoleDefinition,
} from "../../../lib/permisos";
import type { StaffRoute } from "../../../lib/roles";

export const prerender = false;

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function isMissingRelation(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return err.code === "42P01" || err.code === "PGRST205" || /roles_config|rol_permisos/i.test(err.message ?? "");
}

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

function authFail(auth: { status: 401 | 403 | 503; error: string; code?: "mfa_required" }): Response {
  return json({ ok: false, error: auth.error, ...(auth.code ? { code: auth.code } : {}) }, auth.status);
}

interface RoleRow {
  slug: string;
  nombre: string;
  descripcion: string;
  home_route: string | null;
  requiere_mfa: boolean;
  es_sistema: boolean;
  activo: boolean;
}

interface RolPermisoRow {
  rol_slug: string;
  permiso_key: string;
}

export const GET: APIRoute = async ({ request }) => {
  const auth = await authorizePermission(request, "roles.gestionar");
  if (!auth.ok) return authFail(auth);

  const supabase = createServiceClient();
  if (!supabase) {
    return json({ ok: true, migrated: false, roles: DEFAULT_ROLE_DEFINITIONS });
  }

  const db = supabase as any;
  const [{ data: rolesRows, error: rolesErr }, { data: permsRows, error: permsErr }] = await Promise.all([
    db.from("roles_config").select("slug, nombre, descripcion, home_route, requiere_mfa, es_sistema, activo").order("es_sistema", { ascending: false }).order("slug", { ascending: true }),
    db.from("rol_permisos").select("rol_slug, permiso_key"),
  ]);

  if (isMissingRelation(rolesErr) || isMissingRelation(permsErr)) {
    return json({ ok: true, migrated: false, roles: DEFAULT_ROLE_DEFINITIONS });
  }
  if (rolesErr || permsErr) {
    logError("api.gm.roles.get", rolesErr ?? permsErr, { userId: auth.userId });
    return json({ ok: false, error: "No pudimos leer los roles y permisos." }, 500);
  }

  const permsByRole = new Map<string, string[]>();
  for (const row of (permsRows ?? []) as RolPermisoRow[]) {
    const list = permsByRole.get(row.rol_slug) ?? [];
    list.push(row.permiso_key);
    permsByRole.set(row.rol_slug, list);
  }

  const roles: RoleDefinition[] = ((rolesRows ?? []) as RoleRow[]).map((r) => ({
    slug: r.slug,
    nombre: r.nombre,
    descripcion: r.descripcion ?? "",
    home_route: (r.home_route as StaffRoute | null) ?? null,
    requiere_mfa: Boolean(r.requiere_mfa),
    es_sistema: Boolean(r.es_sistema),
    activo: Boolean(r.activo),
    permisos: sanitizePermisos(permsByRole.get(r.slug) ?? []),
  }));

  return json({ ok: true, migrated: true, roles });
};

export const POST: APIRoute = async ({ request }) => {
  const auth = await authorizePermission(request, "roles.gestionar");
  if (!auth.ok) return authFail(auth);

  const raw = await request.json().catch(() => null);
  const parsed = createRoleSchema.safeParse(raw);
  if (!parsed.success) {
    return json({ ok: false, error: parsed.error.issues[0]?.message || "Datos inválidos" }, 400);
  }

  const permisos = sanitizePermisos(parsed.data.permisos);
  const inv = validateRoleInvariants({
    slug: parsed.data.slug,
    requiere_mfa: parsed.data.requiere_mfa,
    activo: true,
    permisos,
  });
  if (!inv.ok) return json({ ok: false, error: inv.error }, 400);

  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  const db = supabase as any;
  const { error: insertErr } = await db.from("roles_config").insert({
    slug: parsed.data.slug,
    nombre: parsed.data.nombre,
    descripcion: parsed.data.descripcion,
    home_route: parsed.data.home_route,
    requiere_mfa: parsed.data.requiere_mfa,
    es_sistema: false,
    activo: true,
    updated_at: new Date().toISOString(),
    updated_by: auth.userId,
  });

  if (insertErr) {
    if (isMissingRelation(insertErr)) {
      return json({ ok: false, error: "Aplicá la migración de Roles y permisos para guardar cambios." }, 503);
    }
    if (insertErr.code === "23505") {
      return json({ ok: false, error: `Ya existe un rol con identificador "${parsed.data.slug}".` }, 409);
    }
    logError("api.gm.roles.post", insertErr, { userId: auth.userId });
    return json({ ok: false, error: "No pudimos crear el rol." }, 500);
  }

  if (permisos.length > 0) {
    const { error: permErr } = await db
      .from("rol_permisos")
      .insert(permisos.map((permiso_key) => ({ rol_slug: parsed.data.slug, permiso_key })));
    if (permErr) {
      logError("api.gm.roles.post.permisos", permErr, { userId: auth.userId });
      await db.from("roles_config").delete().eq("slug", parsed.data.slug);
      return json({ ok: false, error: "No pudimos guardar los permisos del nuevo rol." }, 500);
    }
  }

  return json({
    ok: true,
    role: {
      slug: parsed.data.slug,
      nombre: parsed.data.nombre,
      descripcion: parsed.data.descripcion,
      home_route: parsed.data.home_route,
      requiere_mfa: parsed.data.requiere_mfa,
      es_sistema: false,
      activo: true,
      permisos,
    } satisfies RoleDefinition,
  }, 201);
};

export const PATCH: APIRoute = async ({ request }) => {
  const auth = await authorizePermission(request, "roles.gestionar");
  if (!auth.ok) return authFail(auth);

  const raw = await request.json().catch(() => null);
  const parsed = updateRoleSchema.safeParse(raw);
  if (!parsed.success) {
    return json({ ok: false, error: parsed.error.issues[0]?.message || "Datos inválidos" }, 400);
  }

  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  const db = supabase as any;
  const { data: current, error: curErr } = await db
    .from("roles_config")
    .select("slug, nombre, descripcion, home_route, requiere_mfa, es_sistema, activo")
    .eq("slug", parsed.data.slug)
    .maybeSingle();

  if (isMissingRelation(curErr)) {
    return json({ ok: false, error: "Aplicá la migración de Roles y permisos para guardar cambios." }, 503);
  }
  if (curErr) {
    logError("api.gm.roles.patch.read", curErr, { userId: auth.userId });
    return json({ ok: false, error: "No pudimos leer el rol." }, 500);
  }
  if (!current) {
    return json({ ok: false, error: "Rol no encontrado." }, 404);
  }

  const row = current as RoleRow;
  const { data: existingPermsRows } = await db
    .from("rol_permisos")
    .select("permiso_key")
    .eq("rol_slug", row.slug);
  const existingPerms = ((existingPermsRows ?? []) as { permiso_key: string }[]).map((p) => p.permiso_key);

  const nextPermisos = parsed.data.permisos !== undefined
    ? sanitizePermisos(parsed.data.permisos)
    : sanitizePermisos(existingPerms);

  const nextMeta = {
    nombre: parsed.data.nombre ?? row.nombre,
    descripcion: parsed.data.descripcion ?? row.descripcion ?? "",
    home_route: parsed.data.home_route !== undefined ? parsed.data.home_route : ((row.home_route as StaffRoute | null) ?? null),
    requiere_mfa: parsed.data.requiere_mfa ?? row.requiere_mfa,
    activo: parsed.data.activo ?? row.activo,
  };

  const inv = validateRoleInvariants({
    slug: row.slug,
    requiere_mfa: nextMeta.requiere_mfa,
    activo: nextMeta.activo,
    permisos: nextPermisos,
  });
  if (!inv.ok) return json({ ok: false, error: inv.error }, 400);

  const { error: updErr } = await db
    .from("roles_config")
    .update({ ...nextMeta, updated_at: new Date().toISOString(), updated_by: auth.userId })
    .eq("slug", row.slug);

  if (updErr) {
    logError("api.gm.roles.patch.update", updErr, { userId: auth.userId });
    return json({ ok: false, error: "No pudimos actualizar el rol." }, 500);
  }

  if (parsed.data.permisos !== undefined) {
    const { error: delErr } = await db.from("rol_permisos").delete().eq("rol_slug", row.slug);
    if (delErr) {
      logError("api.gm.roles.patch.clearPerms", delErr, { userId: auth.userId });
      return json({ ok: false, error: "No pudimos actualizar los permisos." }, 500);
    }
    if (nextPermisos.length > 0) {
      const { error: insErr } = await db
        .from("rol_permisos")
        .insert(nextPermisos.map((permiso_key) => ({ rol_slug: row.slug, permiso_key })));
      if (insErr) {
        logError("api.gm.roles.patch.insertPerms", insErr, { userId: auth.userId });
        return json({ ok: false, error: "No pudimos guardar los permisos actualizados." }, 500);
      }
    }
  }

  return json({
    ok: true,
    role: {
      slug: row.slug,
      ...nextMeta,
      es_sistema: row.es_sistema,
      permisos: nextPermisos,
    } satisfies RoleDefinition,
  });
};

export const DELETE: APIRoute = async ({ request }) => {
  const auth = await authorizePermission(request, "roles.gestionar");
  if (!auth.ok) return authFail(auth);

  const raw = await request.json().catch(() => null);
  const parsed = deleteRoleSchema.safeParse(raw);
  if (!parsed.success) {
    return json({ ok: false, error: parsed.error.issues[0]?.message || "Identificador inválido" }, 400);
  }

  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  const db = supabase as any;
  const { data: current, error: curErr } = await db
    .from("roles_config")
    .select("slug, es_sistema")
    .eq("slug", parsed.data.slug)
    .maybeSingle();

  if (isMissingRelation(curErr)) {
    return json({ ok: false, error: "Aplicá la migración de Roles y permisos para eliminar roles." }, 503);
  }
  if (!current) return json({ ok: false, error: "Rol no encontrado." }, 404);
  if ((current as { es_sistema: boolean }).es_sistema) {
    return json({ ok: false, error: "Los roles del sistema no se pueden eliminar." }, 400);
  }

  const { error: delErr } = await db.from("roles_config").delete().eq("slug", parsed.data.slug);
  if (delErr) {
    logError("api.gm.roles.delete", delErr, { userId: auth.userId });
    return json({ ok: false, error: "No pudimos eliminar el rol." }, 500);
  }

  return json({ ok: true });
};
