import type { APIRoute } from "astro";
import { createServiceClient } from "../../../lib/supabase/client";
import { authorizePermission } from "../../../lib/staffAuth";
import {
  createStaffUserSchema,
  deleteStaffUserSchema,
  lastAdminError,
  selfEditError,
  updateStaffRoleSchema,
  type StaffUserRow,
} from "../../../lib/staffUsers";
import { logError } from "../../../lib/observability";
import { schemaEntregaAusente } from "../../../lib/entrega";
import { checkRateLimitDurable } from "../../../lib/ratelimit";

const headers = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });

type ServiceClient = NonNullable<ReturnType<typeof createServiceClient>>;

type Gate =
  | { ok: false; response: Response }
  | { ok: true; userId: string; supabase: ServiceClient };

/** Every handler here needs the admin API, so resolve auth and the service client together. */
async function gate(request: Request): Promise<Gate> {
  const auth = await authorizePermission(request, "equipo.gestionar");
  if (!auth.ok) return { ok: false, response: json({ ok: false, error: auth.error }, auth.status) };
  if (!(await checkRateLimitDurable(`gm-users:${auth.userId}`, 60, 60_000))) {
    return { ok: false, response: json({ ok: false, error: "Demasiadas solicitudes. Esperá un momento." }, 429) };
  }
  const supabase = createServiceClient();
  if (!supabase) return { ok: false, response: json({ ok: false, error: "Backend no configurado" }, 503) };
  return { ok: true, userId: auth.userId, supabase };
}

/** Auth users joined with their profile role. Emails only live in `auth.users`. */
async function listStaff(supabase: ServiceClient) {
  const authUsers: {
    id: string;
    email?: string | null;
    last_sign_in_at?: string | null;
    banned_until?: string | null;
    created_at: string;
  }[] = [];
  for (let page = 1; page <= 10; page++) {
    const { data: authData, error: authErr } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
    if (authErr) throw authErr;
    const batch = authData?.users ?? [];
    authUsers.push(...batch);
    if (batch.length < 200) break;
  }

  const profileRes = await supabase.from("profiles").select("user_id, role, display_name, alcance_reparto");
  let profiles = profileRes.data;
  let profErr = profileRes.error;
  if (profErr) {
    const fallback = await supabase.from("profiles").select("user_id, role, display_name");
    profiles = fallback.data as typeof profiles;
    profErr = fallback.error;
  }
  if (profErr) throw profErr;

  const byId = new Map((profiles ?? []).map((p) => [p.user_id, p]));
  const now = Date.now();
  const users: StaffUserRow[] = authUsers.map((u) => {
    const profile = byId.get(u.id);
    const bannedMs = u.banned_until ? Date.parse(u.banned_until) : NaN;
    const isBanned = Number.isFinite(bannedMs) && bannedMs > now;
    return {
      user_id: u.id,
      email: u.email ?? null,
      display_name: profile?.display_name ?? null,
      role: profile?.role ?? "viewer",
      alcance_reparto: profile?.alcance_reparto === "externo" ? "externo" : "local",
      activa: !isBanned,
      last_sign_in_at: u.last_sign_in_at ?? null,
      created_at: u.created_at,
    };
  });
  users.sort((a, b) => (a.email ?? "").localeCompare(b.email ?? ""));
  return users;
}

export const GET: APIRoute = async ({ request }) => {
  try {
    const g = await gate(request);
    if (!g.ok) return g.response;
    return json({ ok: true, users: await listStaff(g.supabase) });
  } catch (err) {
    logError("api.gm.usuarios.get", err);
    return json({ ok: false, error: "Error interno" }, 500);
  }
};

export const POST: APIRoute = async ({ request }) => {
  try {
    const g = await gate(request);
    if (!g.ok) return g.response;

    const parsed = createStaffUserSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return json({ ok: false, error: parsed.error.issues[0]?.message || "Datos inválidos" }, 400);
    }
    const body = parsed.data;

    const { data: created, error: createErr } = await g.supabase.auth.admin.createUser({
      email: body.email,
      password: body.password,
      email_confirm: true,
      user_metadata: body.display_name ? { full_name: body.display_name } : undefined,
    });
    if (createErr || !created?.user) {
      return json({ ok: false, error: createErr?.message || "No se pudo crear la cuenta" }, 400);
    }

    // `handle_new_user` already inserted the profile as viewer; the role is set here
    // and never in app_metadata, so `profiles` stays the single source of truth for
    // is_gm()/is_staff().
    const alcance = body.role === "repartidor" && body.alcance_reparto === "externo" ? "externo" : "local";
    let { error: roleErr } = await g.supabase
      .from("profiles")
      .upsert(
        {
          user_id: created.user.id,
          role: body.role,
          display_name: body.display_name || body.email,
          alcance_reparto: alcance,
        },
        { onConflict: "user_id" },
      );
    if (roleErr && schemaEntregaAusente(roleErr.message)) {
      if (alcance === "externo") {
        await g.supabase.auth.admin.deleteUser(created.user.id);
        return json({ ok: false, error: "El alcance de motorizado externo todavía no está habilitado" }, 503);
      }
      ({ error: roleErr } = await g.supabase
        .from("profiles")
        .upsert(
          {
            user_id: created.user.id,
            role: body.role,
            display_name: body.display_name || body.email,
          },
          { onConflict: "user_id" },
        ));
    }

    if (roleErr) {
      logError("api.gm.usuarios.post.role", roleErr, { user_id: created.user.id });
      await g.supabase.auth.admin.deleteUser(created.user.id);
      return json({ ok: false, error: "No se pudo asignar el rol a la cuenta" }, 502);
    }

    return json({ ok: true, user_id: created.user.id, email: created.user.email, role: body.role });
  } catch (err) {
    logError("api.gm.usuarios.post", err);
    return json({ ok: false, error: "Error interno" }, 500);
  }
};

export const PATCH: APIRoute = async ({ request }) => {
  try {
    const g = await gate(request);
    if (!g.ok) return g.response;

    const parsed = updateStaffRoleSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return json({ ok: false, error: parsed.error.issues[0]?.message || "Datos inválidos" }, 400);
    }
    const { user_id, role, display_name, alcance_reparto, activa } = parsed.data;

    if (activa === false) {
      const selfSuspendErr = selfEditError(g.userId, user_id, "suspend");
      if (selfSuspendErr) return json({ ok: false, error: selfSuspendErr }, 400);

      const { data: profiles, error: readErr } = await g.supabase.from("profiles").select("user_id, role");
      if (readErr) return json({ ok: false, error: "No pudimos leer los perfiles" }, 502);

      const adminError = lastAdminError(profiles ?? [], user_id, null);
      if (adminError) return json({ ok: false, error: adminError }, 400);
    }

    if (role !== undefined) {
      const selfError = selfEditError(g.userId, user_id, "role");
      if (selfError) return json({ ok: false, error: selfError }, 400);

      const { data: profiles, error: readErr } = await g.supabase.from("profiles").select("user_id, role");
      if (readErr) return json({ ok: false, error: "No pudimos leer los perfiles" }, 502);

      const adminError = lastAdminError(profiles ?? [], user_id, role);
      if (adminError) return json({ ok: false, error: adminError }, 400);
    }

    const patch: {
      role?: "gm" | "recepcion" | "cocina" | "mesero" | "repartidor" | "viewer";
      display_name?: string | null;
      alcance_reparto?: "local" | "externo";
    } = {};
    if (role !== undefined) patch.role = role;
    if (display_name !== undefined) patch.display_name = display_name || null;
    if (alcance_reparto !== undefined) patch.alcance_reparto = alcance_reparto;

    if (Object.keys(patch).length > 0) {
      const { data: updated, error: updateErr } = await g.supabase
        .from("profiles")
        .update(patch)
        .eq("user_id", user_id)
        .select("user_id, role, display_name, alcance_reparto");
      if (updateErr) return json({ ok: false, error: "No pudimos actualizar el perfil" }, 502);
      if (!updated?.length) return json({ ok: false, error: "Usuario no encontrado" }, 404);
    }

    if (activa !== undefined) {
      const { error: banErr } = await g.supabase.auth.admin.updateUserById(user_id, {
        ban_duration: activa ? "none" : "876000h",
      });
      if (banErr) {
        logError("api.gm.usuarios.patch.ban", banErr, { user_id, activa });
        return json({ ok: false, error: "No pudimos cambiar el estado de la cuenta" }, 502);
      }
      if (!activa) {
        try {
          await g.supabase.auth.admin.signOut(user_id, "global");
        } catch (signOutErr) {
          logError("api.gm.usuarios.patch.suspendSignOut", signOutErr, { user_id });
        }
      }
    }

    if (role !== undefined) {
      // Sincronizar cualquier claim legacy en app_metadata (fail-closed) y revocar
      // sesiones activas para que un rol degradado pierda acceso de inmediato.
      const { data: target, error: targetErr } = await g.supabase.auth.admin.getUserById(user_id);
      if (targetErr) {
        logError("api.gm.usuarios.patch.getUser", targetErr, { user_id });
        return json({ ok: false, error: "Rol actualizado, pero no pudimos verificar la sesión del usuario. Reintentá." }, 502);
      }
      if (target?.user?.app_metadata?.role) {
        const { error: metaErr } = await g.supabase.auth.admin.updateUserById(user_id, {
          app_metadata: { role },
        });
        if (metaErr) {
          logError("api.gm.usuarios.patch.meta", metaErr, { user_id });
          return json({ ok: false, error: "No pudimos revocar los permisos previos del usuario. Reintentá." }, 502);
        }
      }
      try {
        await g.supabase.auth.admin.signOut(user_id, "global");
      } catch (signOutErr) {
        logError("api.gm.usuarios.patch.signOut", signOutErr, { user_id });
      }
    }

    return json({ ok: true, user_id, ...patch, ...(activa !== undefined ? { activa } : {}) });
  } catch (err) {
    logError("api.gm.usuarios.patch", err);
    return json({ ok: false, error: "Error interno" }, 500);
  }
};

export const DELETE: APIRoute = async ({ request }) => {
  try {
    const g = await gate(request);
    if (!g.ok) return g.response;

    const parsed = deleteStaffUserSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return json({ ok: false, error: "Datos inválidos" }, 400);
    const { user_id } = parsed.data;

    const selfError = selfEditError(g.userId, user_id, "delete");
    if (selfError) return json({ ok: false, error: selfError }, 400);

    const { data: profiles, error: readErr } = await g.supabase.from("profiles").select("user_id, role");
    if (readErr) {
      logError("api.gm.usuarios.delete.read", readErr, { user_id });
      return json({ ok: false, error: "No pudimos leer los perfiles" }, 502);
    }

    const adminError = lastAdminError(profiles ?? [], user_id, null);
    if (adminError) return json({ ok: false, error: adminError }, 400);

    const { error: delErr } = await g.supabase.auth.admin.deleteUser(user_id);
    if (delErr) {
      logError("api.gm.usuarios.delete.user", delErr, { user_id });
      return json({ ok: false, error: "No pudimos eliminar la cuenta" }, 502);
    }

    return json({ ok: true, user_id });
  } catch (err) {
    logError("api.gm.usuarios.delete", err);
    return json({ ok: false, error: "Error interno" }, 500);
  }
};
