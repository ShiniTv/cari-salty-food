import type { APIRoute } from "astro";
import { bearerToken } from "../../../lib/staffAuth";
import { createServiceClient } from "../../../lib/supabase/client";
import { parseStaffRole } from "../../../lib/roles";
import { defaultPermissionsForRole } from "../../../lib/permisos";
import { hasAal2 } from "../../../lib/mfa";

export const prerender = false;

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

/**
 * Returns the authenticated staff user's effective permissions resolved from
 * `roles_config` / `rol_permisos` (falling back to `DEFAULT_ROLE_DEFINITIONS`
 * when migration 49.0 is not applied). Used by UI shells to tailor tabs/actions.
 */
export const GET: APIRoute = async ({ request }) => {
  const token = bearerToken(request);
  if (!token) return json({ ok: false, error: "Sesión requerida" }, 401);

  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  const { data, error } = await supabase.auth.getUser(token);
  const user = data?.user;
  if (error || !user) return json({ ok: false, error: "Sesión inválida o expirada" }, 401);

  const { data: profile, error: profileErr } = await supabase
    .from("profiles")
    .select("role")
    .eq("user_id", user.id)
    .maybeSingle();

  if (profileErr) {
    return json({ ok: false, error: "No pudimos verificar tu rol." }, 503);
  }

  const rawRole = typeof profile?.role === "string" ? profile.role : "viewer";
  const role = parseStaffRole(rawRole);

  let activo = true;
  let requiereMfa = role === "gm";
  let permisos: string[] = defaultPermissionsForRole(role);

  const db = supabase as any;
  const { data: roleCfg, error: cfgErr } = await db
    .from("roles_config")
    .select("slug, activo, requiere_mfa")
    .eq("slug", rawRole)
    .maybeSingle();

  if (!cfgErr && roleCfg) {
    activo = Boolean(roleCfg.activo);
    requiereMfa = requiereMfa || Boolean(roleCfg.requiere_mfa);
    const { data: permRows, error: permErr } = await db
      .from("rol_permisos")
      .select("permiso_key")
      .eq("rol_slug", rawRole);
    if (!permErr && Array.isArray(permRows)) {
      permisos = permRows.map((p: { permiso_key: string }) => p.permiso_key);
    }
  }

  return json({
    ok: true,
    user_id: user.id,
    role,
    activo,
    requiere_mfa: requiereMfa,
    mfa_ok: !requiereMfa || hasAal2(token, user.id),
    permisos,
  });
};
