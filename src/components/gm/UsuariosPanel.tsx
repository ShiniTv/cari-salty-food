import { useCallback, useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { ROLE_LABELS, ROUTE_LABELS, STAFF_ROLES, homeRouteForRole, type StaffRole } from "../../lib/roles";
import { suggestPassword, type StaffUserRow } from "../../lib/staffUsers";
import { Badge, Card, EmptyState, Icon, IconButton, Spinner, inputClass, labelClass } from "./ui";

const ROLE_TONES: Record<StaffRole, "orange" | "blue" | "green" | "neutral"> = {
  gm: "orange",
  recepcion: "blue",
  cocina: "green",
  viewer: "neutral",
};

const ROLE_HINTS: Record<StaffRole, string> = {
  gm: "Acceso total: menú, precios, promos, contenido y pedidos.",
  recepcion: "Solo caja y pedidos. No puede tocar el menú ni los precios.",
  cocina: "Solo la pantalla de cocina. No ve teléfonos ni montos.",
  viewer: "Sin acceso a ninguna pantalla.",
};

export function UsuariosPanel({
  supabase,
  currentUserId,
  success,
  error: notifyError,
}: {
  supabase: SupabaseClient<Database>;
  currentUserId: string;
  success: (msg: string) => void;
  error: (msg: string) => void;
}) {
  const [users, setUsers] = useState<StaffUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState(() => suggestPassword());
  const [role, setRole] = useState<StaffRole>("recepcion");
  const [formError, setFormError] = useState<string | null>(null);
  const [createdNotice, setCreatedNotice] = useState<{ email: string; password: string } | null>(null);

  const call = useCallback(
    async (method: string, body?: unknown) => {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return { ok: false as const, error: "Sesión expirada. Volvé a entrar." };
      try {
        const res = await fetch("/api/gm/usuarios", {
          method,
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: body ? JSON.stringify(body) : undefined,
        });
        const json = await res.json();
        if (!res.ok || !json?.ok) return { ok: false as const, error: json?.error || `Error ${res.status}` };
        return { ok: true as const, data: json };
      } catch {
        return { ok: false as const, error: "Sin conexión con el servidor" };
      }
    },
    [supabase],
  );

  const load = useCallback(async () => {
    const result = await call("GET");
    if (result.ok) setUsers(result.data.users ?? []);
    else notifyError(result.error);
    setLoading(false);
  }, [call, notifyError]);

  useEffect(() => {
    void load();
  }, [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setCreating(true);
    const result = await call("POST", {
      email: email.trim(),
      password,
      display_name: displayName.trim() || undefined,
      role,
    });
    setCreating(false);
    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    setCreatedNotice({ email: email.trim(), password });
    success(`Cuenta creada para ${email.trim()}`);
    setEmail("");
    setDisplayName("");
    setPassword(suggestPassword());
    void load();
  }

  async function changeRole(user: StaffUserRow, next: StaffRole) {
    setBusyId(user.user_id);
    const result = await call("PATCH", { user_id: user.user_id, role: next });
    if (result.ok) {
      setUsers((prev) => prev.map((u) => (u.user_id === user.user_id ? { ...u, role: next } : u)));
      success(`${user.email} ahora es ${ROLE_LABELS[next].toLowerCase()}`);
    } else notifyError(result.error);
    setBusyId(null);
  }

  async function remove(user: StaffUserRow) {
    setBusyId(user.user_id);
    const result = await call("DELETE", { user_id: user.user_id });
    if (result.ok) {
      setUsers((prev) => prev.filter((u) => u.user_id !== user.user_id));
      success(`Cuenta de ${user.email} eliminada`);
    } else notifyError(result.error);
    setBusyId(null);
  }

  return (
    <div className="space-y-6">
      {/* -------- Create -------- */}
      <Card className="p-5">
        <h3 className="font-display text-lg uppercase tracking-tight">Nueva cuenta</h3>
        <p className="mt-1 text-sm text-white/45">
          Creá el acceso del personal sin entrar a Supabase. La contraseña se la pasás vos.
        </p>

        <form className="mt-5 grid gap-4 sm:grid-cols-2" onSubmit={create}>
          <label className="block">
            <span className={labelClass}>Email</span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="caja@carisaltyfood.com"
              className={`${inputClass} mt-1.5`}
            />
          </label>
          <label className="block">
            <span className={labelClass}>Nombre (opcional)</span>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="María en caja"
              className={`${inputClass} mt-1.5`}
            />
          </label>
          <label className="block">
            <span className={labelClass}>Contraseña</span>
            <div className="mt-1.5 flex gap-2">
              <input
                type="text"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={`${inputClass} font-mono text-[14px]`}
              />
              <IconButton label="Generar otra contraseña" onClick={() => setPassword(suggestPassword())}>
                <Icon name="refresh" className="h-4 w-4" />
              </IconButton>
            </div>
          </label>
          <label className="block">
            <span className={labelClass}>Rol</span>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as StaffRole)}
              className={`${inputClass} mt-1.5`}
            >
              {STAFF_ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </label>

          <p className="text-sm leading-relaxed text-white/45 sm:col-span-2">{ROLE_HINTS[role]}</p>

          {formError && (
            <p className="border border-red-400/40 bg-red-500/10 px-3 py-2 text-sm text-red-200 sm:col-span-2" role="alert">
              {formError}
            </p>
          )}

          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={creating}
              className="inline-flex min-h-12 items-center justify-center gap-2 bg-[var(--color-orange)] px-6 text-[15px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)] disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
            >
              {creating ? <Spinner /> : <Icon name="plus" className="h-4 w-4" />}
              Crear cuenta
            </button>
          </div>
        </form>

        {createdNotice && (
          <div className="mt-5 border border-emerald-400/30 bg-emerald-500/10 p-4">
            <p className="text-sm text-emerald-100">
              Pasale estos datos a la persona. La contraseña no se vuelve a mostrar.
            </p>
            <dl className="mt-3 space-y-1 font-mono text-[14px] text-white">
              <div className="flex gap-2">
                <dt className="text-white/45">Email</dt>
                <dd>{createdNotice.email}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="text-white/45">Clave</dt>
                <dd>{createdNotice.password}</dd>
              </div>
            </dl>
            <button
              type="button"
              onClick={() => setCreatedNotice(null)}
              className="mt-3 min-h-10 text-[13px] text-white/50 transition hover:text-white"
            >
              Ya lo copié
            </button>
          </div>
        )}
      </Card>

      {/* -------- List -------- */}
      <div>
        <h3 className="font-display mb-3 text-lg uppercase tracking-tight">
          Equipo
          {loading && <Spinner className="ml-2.5 align-middle" />}
        </h3>

        {!loading && users.length === 0 ? (
          <EmptyState icon="info" title="Sin cuentas" description="Creá la primera cuenta arriba." />
        ) : (
          <div className="space-y-2">
            {users.map((user) => {
              const userRole = (STAFF_ROLES as readonly string[]).includes(user.role)
                ? (user.role as StaffRole)
                : "viewer";
              const isSelf = user.user_id === currentUserId;
              const home = homeRouteForRole(userRole);
              return (
                <Card key={user.user_id} className="flex flex-wrap items-center gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-[15px] text-white">
                      <span className="truncate">{user.email ?? "sin email"}</span>
                      <Badge tone={ROLE_TONES[userRole]}>{ROLE_LABELS[userRole]}</Badge>
                      {isSelf && <Badge tone="neutral">Vos</Badge>}
                    </p>
                    <p className="mt-1 text-[13px] text-white/40">
                      {user.display_name && <span>{user.display_name} · </span>}
                      {home ? ROUTE_LABELS[home] : "Sin acceso"}
                      {user.last_sign_in_at
                        ? ` · última entrada ${new Date(user.last_sign_in_at).toLocaleDateString("es")}`
                        : " · nunca entró"}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <label className="sr-only" htmlFor={`role-${user.user_id}`}>
                      Rol de {user.email}
                    </label>
                    <select
                      id={`role-${user.user_id}`}
                      value={userRole}
                      disabled={isSelf || busyId === user.user_id}
                      onChange={(e) => void changeRole(user, e.target.value as StaffRole)}
                      title={isSelf ? "No podés cambiar tu propio rol" : undefined}
                      className="min-h-10 border border-white/12 bg-[var(--color-bg)]/40 px-3 text-[14px] text-white transition focus:border-[var(--color-orange)]/60 focus:outline-none disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {STAFF_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABELS[r]}
                        </option>
                      ))}
                    </select>
                    <IconButton
                      label={isSelf ? "No podés eliminar tu propia cuenta" : `Eliminar cuenta de ${user.email}`}
                      variant="danger"
                      disabled={isSelf || busyId === user.user_id}
                      onClick={() => void remove(user)}
                    >
                      {busyId === user.user_id ? <Spinner /> : <Icon name="trash" className="h-4 w-4" />}
                    </IconButton>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
