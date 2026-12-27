import { createServiceClient } from "./supabase/client";
import { parseStaffRole, type StaffRole } from "./roles";
import { hasAal2, MFA_REQUIRED_ERROR } from "./mfa";

export type StaffAuthOk = { ok: true; userId: string; email: string | null; role: StaffRole };
export type StaffAuthFail = {
  ok: false;
  status: 401 | 403 | 503;
  error: string;
  code?: "mfa_required";
};

export function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization") || request.headers.get("Authorization");
  if (!header) return null;
  const [scheme, token] = header.split(" ");
  if (!token || scheme.toLowerCase() !== "bearer") return null;
  return token.trim() || null;
}

/**
 * Verifies an employee's Supabase JWT server-side and resolves their role from
 * `profiles`. The role never comes from the request body: a cashier could otherwise
 * claim to be gm. Callers must check the returned role themselves.
 */
export async function authorizeStaff(
  request: Request,
  allowed: readonly StaffRole[],
): Promise<StaffAuthOk | StaffAuthFail> {
  const token = bearerToken(request);
  if (!token) return { ok: false, status: 401, error: "Sesión requerida" };

  const supabase = createServiceClient();
  if (!supabase) return { ok: false, status: 503, error: "Backend no configurado" };

  const { data, error } = await supabase.auth.getUser(token);
  const user = data?.user;
  if (error || !user) return { ok: false, status: 401, error: "Sesión inválida o expirada" };

  const { data: profile, error: profileErr } = await supabase
    .from("profiles")
    .select("role")
    .eq("user_id", user.id)
    .maybeSingle();

  if (profileErr) {
    return { ok: false, status: 503, error: "No pudimos verificar tu rol. Reintentá." };
  }

  const role = parseStaffRole(profile?.role);
  if (!allowed.includes(role)) {
    return { ok: false, status: 403, error: "Tu rol no permite esta acción" };
  }

  // getUser() verified this exact token with Supabase; only then read its claims.
  if (role === "gm" && !hasAal2(token, user.id)) {
    return { ok: false, status: 403, error: MFA_REQUIRED_ERROR, code: "mfa_required" };
  }

  return { ok: true, userId: user.id, email: user.email ?? null, role };
}
