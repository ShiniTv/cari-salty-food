import { isCleanInstallation } from "../../lib/installation";
import { useCallback, useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { ROLE_LABELS, ROUTE_LABELS, STAFF_ROLES, homeRouteForRole, type StaffRole } from "../../lib/roles";
import { suggestPassword, type StaffUserRow } from "../../lib/staffUsers";
import { Badge, Card, Icon, IconButton, MobileSplitView, Spinner } from "./ui";
import { MenuSelect, menuSelectCompactClass } from "./MenuSelect";
import { ConfirmDialog, type ConfirmRequest } from "./ConfirmDialog";
import { CariIcon, type CariIconName } from "../ui/CariIcon";
import { SkeletonBlock } from "../ui/Skeletons";
import { RolesPermisosPanel } from "./RolesPermisosPanel";

const compactField =
  "w-full min-w-0 border border-white/15 bg-[var(--color-bg)]/40 px-3 py-2 text-base text-white placeholder:text-white/45 transition focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:text-[13px]";

const ROLE_TONES: Record<StaffRole, "orange" | "blue" | "green" | "neutral"> = {
  gm: "orange",
  recepcion: "blue",
  cocina: "green",
  mesero: "orange",
  repartidor: "blue",
  viewer: "neutral",
};

const ROLE_ICONS: Record<StaffRole, CariIconName> = {
  gm: "sparkle",
  recepcion: "bag",
  cocina: "clock",
  mesero: "home",
  repartidor: "pin",
  viewer: "info",
};

const ROLE_HINTS: Record<StaffRole, string> = {
  gm: "Acceso total: menú, precios, promos, contenido y pedidos.",
  recepcion: "Solo caja y pedidos. No puede tocar el menú ni los precios.",
  cocina: "Solo la pantalla de cocina. No ve teléfonos ni montos.",
  mesero: "Solo salón y mesas (/salon). Toma pedidos en local y marca entregados; no cobra.",
  repartidor: "Solo sus entregas asignadas (/reparto). Comparte GPS durante el turno.",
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
  const [subTab, setSubTab] = useState<"cuentas" | "roles">("cuentas");
  const [users, setUsers] = useState<StaffUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState(() => suggestPassword());
  const [role, setRole] = useState<StaffRole>("recepcion");
  const [alcance, setAlcance] = useState<"local" | "externo">("local");
  const [formError, setFormError] = useState<string | null>(null);
  const [createdNotice, setCreatedNotice] = useState<{ email: string; password: string } | null>(null);
  const [copied, setCopied] = useState<"email" | "clave" | null>(null);
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);
  const [pinIds, setPinIds] = useState<Set<string>>(new Set());
  const [pinDraft, setPinDraft] = useState<Record<string, string>>({});
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editAlcance, setEditAlcance] = useState<"local" | "externo">("local");

  const loadPins = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    try {
      const res = await fetch("/api/gm/caja-pin", { headers: { Authorization: `Bearer ${token}` } });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; user_ids?: string[] } | null;
      if (res.ok && json?.ok && Array.isArray(json.user_ids)) setPinIds(new Set(json.user_ids));
    } catch {
      // El listado de cuentas sigue usable si el PIN todavía no está migrado.
    }
  }, [supabase]);

  useEffect(() => {
    void loadPins();
  }, [loadPins]);

  const savePin = useCallback(
    async (userId: string, pin: string) => {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return notifyError("Sesión expirada. Volvé a entrar.");
      const res = await fetch("/api/gm/caja-pin", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ user_id: userId, pin }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !json?.ok) return notifyError(json?.error || "No se pudo guardar el PIN");
      setPinDraft((prev) => ({ ...prev, [userId]: "" }));
      success("PIN de caja guardado");
      void loadPins();
    },
    [supabase, notifyError, success, loadPins],
  );

  const clearPin = useCallback(
    async (userId: string) => {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return notifyError("Sesión expirada. Volvé a entrar.");
      const res = await fetch("/api/gm/caja-pin", {
        method: "DELETE",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ user_id: userId }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !json?.ok) return notifyError(json?.error || "No se pudo quitar el PIN");
      success("PIN de caja quitado");
      void loadPins();
    },
    [supabase, notifyError, success, loadPins],
  );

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

  async function copyValue(kind: "email" | "clave", value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
      window.setTimeout(() => setCopied((prev) => (prev === kind ? null : prev)), 1600);
    } catch {
      notifyError("No se pudo copiar");
    }
  }

  async function create(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    setCreating(true);
    const result = await call("POST", {
      email: email.trim(),
      password,
      display_name: displayName.trim() || undefined,
      role,
      alcance_reparto: role === "repartidor" ? alcance : "local",
    });
    setCreating(false);
    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    setCreatedNotice({ email: email.trim(), password });
    setCopied(null);
    success(`Cuenta creada para ${email.trim()}`);
    setEmail("");
    setDisplayName("");
    setPassword(suggestPassword());
    void load();
  }

  function askChangeRole(user: StaffUserRow, next: StaffRole) {
    const current = (STAFF_ROLES as readonly string[]).includes(user.role) ? (user.role as StaffRole) : "viewer";
    if (next === current) return;
    setConfirmReq({
      title: "Cambiar rol",
      message: `¿Pasar a ${user.email ?? "esta cuenta"} de ${ROLE_LABELS[current]} a ${ROLE_LABELS[next]}? El acceso cambia al instante.`,
      confirmLabel: "Cambiar rol",
      danger: next === "gm" || current === "gm",
      onConfirm: () => changeRole(user, next),
    });
  }

  async function changeRole(user: StaffUserRow, next: StaffRole) {
    setBusyId(user.user_id);
    const result = await call("PATCH", { user_id: user.user_id, role: next });
    setBusyId(null);
    if (result.ok) {
      setUsers((prev) => prev.map((u) => (u.user_id === user.user_id ? { ...u, role: next } : u)));
      success(`${user.email} ahora es ${ROLE_LABELS[next].toLowerCase()}`);
      return;
    }
    notifyError(result.error);
    throw new Error("confirm-failed");
  }

  function startEditProfile(user: StaffUserRow) {
    setEditingUserId(user.user_id);
    setEditName(user.display_name ?? "");
    setEditAlcance(user.alcance_reparto === "externo" ? "externo" : "local");
  }

  async function saveProfile(user: StaffUserRow) {
    setBusyId(user.user_id);
    const body: {
      user_id: string;
      display_name: string | null;
      alcance_reparto?: "local" | "externo";
    } = {
      user_id: user.user_id,
      display_name: editName.trim() || null,
    };
    if (user.role === "repartidor") body.alcance_reparto = editAlcance;
    const result = await call("PATCH", body);
    setBusyId(null);
    if (result.ok) {
      setUsers((prev) =>
        prev.map((u) =>
          u.user_id === user.user_id
            ? {
                ...u,
                display_name: editName.trim() || null,
                ...(user.role === "repartidor" ? { alcance_reparto: editAlcance } : {}),
              }
            : u,
        ),
      );
      setEditingUserId(null);
      success(`Perfil de ${user.email ?? "la cuenta"} actualizado`);
      return;
    }
    notifyError(result.error);
  }

  function askToggleActiva(user: StaffUserRow) {
    const next = user.activa === false;
    setConfirmReq({
      title: next ? "Reactivar cuenta" : "Suspender cuenta",
      message: next
        ? `¿Reactivar el acceso de ${user.email ?? "esta cuenta"}? Podrá iniciar sesión nuevamente.`
        : `¿Suspender a ${user.email ?? "esta cuenta"}? Se cerrará su sesión y no podrá entrar, conservando todo su historial.`,
      confirmLabel: next ? "Reactivar" : "Suspender",
      danger: !next,
      onConfirm: () => toggleActiva(user, next),
    });
  }

  async function toggleActiva(user: StaffUserRow, next: boolean) {
    setBusyId(user.user_id);
    const result = await call("PATCH", { user_id: user.user_id, activa: next });
    setBusyId(null);
    if (result.ok) {
      setUsers((prev) =>
        prev.map((u) => (u.user_id === user.user_id ? { ...u, activa: next } : u)),
      );
      success(
        next
          ? `Cuenta de ${user.email ?? "usuario"} reactivada`
          : `Cuenta de ${user.email ?? "usuario"} suspendida`,
      );
      return;
    }
    notifyError(result.error);
    throw new Error("confirm-failed");
  }

  function askRemove(user: StaffUserRow) {
    setConfirmReq({
      title: "Eliminar cuenta",
      message: `¿Eliminar la cuenta de ${user.email}? Esta acción revoca el acceso inmediatamente.`,
      confirmLabel: "Eliminar",
      danger: true,
      onConfirm: () => remove(user),
    });
  }

  async function remove(user: StaffUserRow) {
    setBusyId(user.user_id);
    const result = await call("DELETE", { user_id: user.user_id });
    setBusyId(null);
    if (result.ok) {
      setUsers((prev) => prev.filter((u) => u.user_id !== user.user_id));
      success(`Cuenta de ${user.email} eliminada`);
      return;
    }
    notifyError(result.error);
    throw new Error("confirm-failed");
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex shrink-0 items-center gap-1 border-b border-white/10 pb-2" role="tablist" aria-label="Equipo">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "cuentas"}
          onClick={() => setSubTab("cuentas")}
          className={`min-h-9 border px-3 text-[12px] font-semibold transition ${
            subTab === "cuentas"
              ? "border-[var(--color-orange)]/70 bg-[var(--color-orange)]/15 text-white"
              : "border-white/10 text-white/60 hover:text-white"
          }`}
        >
          Cuentas ({users.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "roles"}
          onClick={() => setSubTab("roles")}
          className={`min-h-9 border px-3 text-[12px] font-semibold transition ${
            subTab === "roles"
              ? "border-[var(--color-orange)]/70 bg-[var(--color-orange)]/15 text-white"
              : "border-white/10 text-white/60 hover:text-white"
          }`}
        >
          Roles y permisos
        </button>
      </div>

      {subTab === "roles" ? (
        <RolesPermisosPanel supabase={supabase} success={success} error={notifyError} />
      ) : (
    <>
    <MobileSplitView
      wide
      listLabel="Equipo"
      formLabel="+ Nueva cuenta"
      count={users.length}
      form={
        <div className="lg:cari-scroll-ghost lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain">
          <Card className="p-3">
            <div className="mb-3 border-b border-white/10 pb-2">
              <h2 className="font-display text-[13px] uppercase tracking-tight text-white">Nueva cuenta</h2>
              <p className="mt-0.5 text-[11px] text-white/60">
                El acceso se crea acá. La contraseña se la pasás vos.
              </p>
            </div>

            <form className="grid grid-cols-2 gap-2" onSubmit={create}>
              <div className="col-span-2">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={isCleanInstallation() ? "caja@ejemplo.com" : "caja@carisaltyfood.com"}
                  aria-label="Email"
                  className={compactField}
                />
              </div>
              <div className="col-span-2">
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Nombre (opcional)"
                  aria-label="Nombre opcional"
                  className={compactField}
                />
              </div>
              <div className="col-span-2 flex gap-1.5">
                <input
                  type="text"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-label="Contraseña"
                  className={`${compactField} font-mono sm:text-[12px]`}
                />
                <IconButton
                  size="sm"
                  label="Generar otra contraseña"
                  onClick={() => setPassword(suggestPassword())}
                >
                  <Icon name="refresh" className="h-3.5 w-3.5" />
                </IconButton>
              </div>
              <MenuSelect
                className="col-span-2"
                label="Rol"
                value={role}
                onChange={(next) => setRole(next as StaffRole)}
                options={STAFF_ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
              />
              <p className="col-span-2 text-[11px] leading-snug text-white/60">{ROLE_HINTS[role]}</p>
              {role === "repartidor" && (
                <MenuSelect
                  className="col-span-2"
                  label="Alcance del repartidor"
                  value={alcance}
                  onChange={(next) => setAlcance(next === "externo" ? "externo" : "local")}
                  options={[
                    { value: "local", label: "Repartidor del local" },
                    { value: "externo", label: "Motorizado externo" },
                  ]}
                />
              )}

              {formError && (
                <p
                  className="col-span-2 border border-red-400/40 bg-red-500/10 px-3 py-2 text-[12px] text-red-200"
                  role="alert"
                >
                  {formError}
                </p>
              )}

              <button
                type="submit"
                disabled={creating}
                className="col-span-2 inline-flex min-h-11 items-center justify-center gap-2 bg-[var(--color-orange)] px-4 text-[13px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)] disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:min-h-9"
              >
                {creating ? <Spinner /> : <CariIcon name="plus" size={15} />}
                Crear cuenta
              </button>
            </form>

            {createdNotice && (
              <div className="mt-3 border border-emerald-400/30 bg-emerald-500/10 p-2.5">
                <p className="text-[11px] leading-snug text-emerald-100/90">
                  Pasale estos datos. La clave no se vuelve a mostrar.
                </p>
                <div className="mt-2 space-y-1">
                  <CredentialRow
                    label="Email"
                    value={createdNotice.email}
                    copied={copied === "email"}
                    onCopy={() => void copyValue("email", createdNotice.email)}
                  />
                  <CredentialRow
                    label="Clave"
                    value={createdNotice.password}
                    copied={copied === "clave"}
                    onCopy={() => void copyValue("clave", createdNotice.password)}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setCreatedNotice(null)}
                  className="mt-2 min-h-9 text-[12px] text-white/65 transition hover:text-white"
                >
                  Ya lo copié
                </button>
              </div>
            )}
          </Card>
        </div>
      }
      list={
        <div className="flex min-w-0 flex-col lg:min-h-0 lg:overflow-hidden">
          <div className="mb-1.5 flex shrink-0 items-baseline justify-between gap-3">
            <h2 className="font-display text-[13px] uppercase tracking-tight text-white">
              Equipo
              {loading && <Spinner className="ml-2 align-middle" />}
            </h2>
            <span className="text-[10.5px] uppercase tracking-[0.14em] text-white/55">
              {users.length} {users.length === 1 ? "cuenta" : "cuentas"}
            </span>
          </div>

          {loading ? (
            <div className="space-y-2" role="status" aria-label="Cargando equipo">
              {Array.from({ length: 4 }).map((_, i) => (
                <SkeletonBlock key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : users.length === 0 ? (
            <div className="border border-dashed border-white/12 bg-[var(--color-panel)] px-4 py-8 text-center">
              <span className="inline-flex h-10 w-10 items-center justify-center bg-white/[0.06] text-[var(--color-orange)]">
                <CariIcon name="sparkle" size={18} />
              </span>
              <p className="mt-3 text-[13px] font-semibold text-white">Sin cuentas</p>
              <p className="mt-1 text-[12px] text-white/60">Creá la primera en "+ Nueva cuenta".</p>
            </div>
          ) : (
            <ul className="border border-white/10 lg:cari-scroll-ghost lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain lg:pr-3">
              {users.map((user) => {
                const userRole = (STAFF_ROLES as readonly string[]).includes(user.role)
                  ? (user.role as StaffRole)
                  : "viewer";
                const isSelf = user.user_id === currentUserId;
                const home = homeRouteForRole(userRole);
                const initial = (user.display_name || user.email || "?").slice(0, 1).toUpperCase();
                return (
                  <li
                    key={user.user_id}
                    className="flex flex-col gap-2 border-b border-white/[0.06] px-2.5 py-2.5 last:border-b-0 sm:flex-row sm:items-center sm:gap-2.5 sm:py-1.5"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <span
                        className={`flex h-10 w-10 shrink-0 items-center justify-center text-[var(--color-orange)] sm:h-11 sm:w-11 ${
                          userRole === "gm" ? "bg-[var(--color-orange)] text-black" : "bg-white/[0.06]"
                        }`}
                        aria-hidden="true"
                      >
                        {userRole === "gm" ? (
                          <span className="font-display text-[13px] leading-none">{initial}</span>
                        ) : (
                          <CariIcon name={ROLE_ICONS[userRole]} size={16} />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className={`truncate text-[13px] font-semibold leading-tight ${user.activa === false ? "text-white/50 line-through" : "text-white"}`}>
                            {user.email ?? "sin email"}
                          </p>
                          <Badge tone={ROLE_TONES[userRole]}>{ROLE_LABELS[userRole]}</Badge>
                          {user.activa === false && <Badge tone="red">Suspendida</Badge>}
                          {isSelf && <Badge tone="neutral">Vos</Badge>}
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-white/60">
                          {user.display_name ? `${user.display_name} · ` : ""}
                          {user.role === "repartidor" && user.alcance_reparto === "externo" ? "externo · " : ""}
                          {home ? ROUTE_LABELS[home] : "Sin acceso"}
                        </p>
                        {editingUserId === user.user_id ? (
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <input
                              type="text"
                              maxLength={80}
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              placeholder="Nombre visible"
                              aria-label={`Nombre de ${user.email}`}
                              className="h-8 w-40 border border-white/15 bg-black/40 px-2 text-[12px] text-white placeholder:text-white/40"
                            />
                            {userRole === "repartidor" && (
                              <select
                                value={editAlcance}
                                onChange={(e) =>
                                  setEditAlcance(e.target.value === "externo" ? "externo" : "local")
                                }
                                aria-label={`Alcance de ${user.email}`}
                                className="h-8 border border-white/15 bg-black/40 px-2 text-[12px] text-white"
                              >
                                <option value="local">Local</option>
                                <option value="externo">Externo</option>
                              </select>
                            )}
                            <button
                              type="button"
                              disabled={busyId === user.user_id}
                              onClick={() => void saveProfile(user)}
                              className="h-8 bg-[var(--color-orange)] px-2.5 text-[11px] font-semibold text-black disabled:opacity-45"
                            >
                              Guardar
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingUserId(null)}
                              className="h-8 px-2 text-[11px] text-white/60 hover:text-white"
                            >
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => startEditProfile(user)}
                            className="mt-1 text-[11px] text-white/50 underline-offset-2 hover:text-[var(--color-orange)] hover:underline"
                          >
                            Editar nombre{userRole === "repartidor" ? " / alcance" : ""}
                          </button>
                        )}
                        <p className="mt-0.5 flex items-center gap-1 text-[10.5px] tabular-nums text-white/50">
                          <CariIcon name="calendar" size={11} />
                          {user.last_sign_in_at
                            ? new Date(user.last_sign_in_at).toLocaleDateString("es")
                            : "Nunca entró"}
                        </p>
                        {(userRole === "gm" || userRole === "recepcion") && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <input
                              type="password"
                              inputMode="numeric"
                              autoComplete="off"
                              maxLength={6}
                              value={pinDraft[user.user_id] ?? ""}
                              onChange={(e) =>
                                setPinDraft((prev) => ({
                                  ...prev,
                                  [user.user_id]: e.target.value.replace(/\D/g, "").slice(0, 6),
                                }))
                              }
                              placeholder={pinIds.has(user.user_id) ? "Nuevo PIN" : "PIN de caja"}
                              aria-label={`PIN de caja de ${user.email}`}
                              className="h-8 w-28 border border-white/15 bg-black/40 px-2 text-[12px] text-white placeholder:text-white/40"
                            />
                            <button
                              type="button"
                              className="h-8 border border-white/15 px-2 text-[11px] text-white/80 hover:text-white"
                              onClick={() => void savePin(user.user_id, pinDraft[user.user_id] ?? "")}
                            >
                              Guardar PIN
                            </button>
                            {pinIds.has(user.user_id) && (
                              <button
                                type="button"
                                className="h-8 px-2 text-[11px] text-white/55 hover:text-white"
                                onClick={() => void clearPin(user.user_id)}
                              >
                                Quitar PIN
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center justify-end gap-1.5">
                      <MenuSelect
                        id={`role-${user.user_id}`}
                        className="min-w-[9.5rem] flex-1 sm:flex-none"
                        label={`Rol de ${user.email}`}
                        title={isSelf ? "No podés cambiar tu propio rol" : `Rol de ${user.email}`}
                        value={userRole}
                        disabled={isSelf || busyId === user.user_id}
                        onChange={(next) => askChangeRole(user, next as StaffRole)}
                        buttonClassName={`${menuSelectCompactClass} sm:w-[9.5rem]`}
                        options={STAFF_ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
                      />
                      <button
                        type="button"
                        disabled={isSelf || busyId === user.user_id}
                        onClick={() => askToggleActiva(user)}
                        title={
                          isSelf
                            ? "No podés suspender tu propia cuenta"
                            : user.activa === false
                              ? "Reactivar cuenta"
                              : "Suspender cuenta sin borrar historial"
                        }
                        className={`h-8 shrink-0 border px-2 text-[11px] font-medium transition disabled:opacity-40 ${
                          user.activa === false
                            ? "border-emerald-400/35 bg-emerald-500/10 text-emerald-200 hover:border-emerald-300"
                            : "border-white/15 bg-white/[0.03] text-white/70 hover:border-amber-400/60 hover:text-amber-200"
                        }`}
                      >
                        {user.activa === false ? "Reactivar" : "Suspender"}
                      </button>
                      <IconButton
                        size="sm"
                        label={isSelf ? "No podés eliminar tu propia cuenta" : `Eliminar cuenta de ${user.email}`}
                        variant="danger"
                        disabled={isSelf || busyId === user.user_id}
                        onClick={() => askRemove(user)}
                      >
                        {busyId === user.user_id ? <Spinner /> : <Icon name="trash" className="h-3.5 w-3.5" />}
                      </IconButton>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      }
    />
    <ConfirmDialog request={confirmReq} onClose={() => setConfirmReq(null)} />
    </>
      )}
    </div>
  );
}

function CredentialRow({
  label,
  value,
  copied,
  onCopy,
}: {
  label: string;
  value: string;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-9 shrink-0 text-[10px] uppercase tracking-[0.12em] text-[var(--color-muted)]">{label}</span>
      <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-white">{value}</span>
      <button
        type="button"
        onClick={onCopy}
        aria-label={copied ? `${label} copiado` : `Copiar ${label.toLowerCase()}`}
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center text-white/45 transition hover:text-white"
      >
        <CariIcon name={copied ? "check" : "copy"} size={13} />
      </button>
    </div>
  );
}
