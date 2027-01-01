import { useCallback, useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { ROUTE_LABELS, type StaffRoute } from "../../lib/roles";
import {
  CRITICAL_ADMIN_PERMISOS,
  DEFAULT_ROLE_DEFINITIONS,
  PERMISO_GRUPO_LABELS,
  PERMISO_GRUPOS,
  PERMISOS,
  STAFF_ROUTE_OPTIONS,
  type PermisoKey,
  type RoleDefinition,
} from "../../lib/permisos";
import { Badge, Card, Spinner } from "./ui";
import { ConfirmDialog, type ConfirmRequest } from "./ConfirmDialog";
import { CariIcon } from "../ui/CariIcon";

const fieldClass =
  "w-full min-w-0 border border-white/15 bg-[var(--color-bg)]/40 px-3 py-2 text-[13px] text-white placeholder:text-white/45 transition focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]";

function sameRole(a: RoleDefinition, b: RoleDefinition): boolean {
  if (
    a.nombre !== b.nombre ||
    a.descripcion !== b.descripcion ||
    a.home_route !== b.home_route ||
    a.requiere_mfa !== b.requiere_mfa ||
    a.activo !== b.activo
  ) {
    return false;
  }
  const pa = [...a.permisos].sort();
  const pb = [...b.permisos].sort();
  return pa.length === pb.length && pa.every((p, i) => p === pb[i]);
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^[^a-z]+/, "")
    .slice(0, 32);
}

export function RolesPermisosPanel({
  supabase,
  success,
  error: notifyError,
}: {
  supabase: SupabaseClient<Database>;
  success: (msg: string) => void;
  error: (msg: string) => void;
}) {
  const [roles, setRoles] = useState<RoleDefinition[]>([...DEFAULT_ROLE_DEFINITIONS]);
  const [migrated, setMigrated] = useState(true);
  const [loading, setLoading] = useState(true);
  const [selectedSlug, setSelectedSlug] = useState<string>("recepcion");
  const [draft, setDraft] = useState<RoleDefinition | null>(null);
  const [saving, setSaving] = useState(false);
  const [creatingOpen, setCreatingOpen] = useState(false);
  const [newNombre, setNewNombre] = useState("");
  const [newSlug, setNewSlug] = useState("");
  const [newHome, setNewHome] = useState<StaffRoute | "">("/pos");
  const [newMfa, setNewMfa] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

  const loadRoles = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return;
      const res = await fetch("/api/gm/roles", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        migrated?: boolean;
        roles?: RoleDefinition[];
        error?: string;
      } | null;
      if (!res.ok || !json?.ok || !Array.isArray(json.roles)) {
        notifyError(json?.error || "No pudimos cargar los roles y permisos.");
        return;
      }
      setMigrated(json.migrated !== false);
      setRoles(json.roles);
      setSelectedSlug((prev) =>
        json.roles!.some((r) => r.slug === prev) ? prev : (json.roles![0]?.slug ?? "gm"),
      );
    } catch {
      notifyError("Sin conexión al cargar los roles.");
    } finally {
      setLoading(false);
    }
  }, [supabase, notifyError]);

  useEffect(() => {
    void loadRoles();
  }, [loadRoles]);

  const selectedOriginal = useMemo(
    () => roles.find((r) => r.slug === selectedSlug) ?? null,
    [roles, selectedSlug],
  );

  useEffect(() => {
    setDraft(selectedOriginal ? { ...selectedOriginal, permisos: [...selectedOriginal.permisos] } : null);
  }, [selectedOriginal]);

  const isDirty = Boolean(selectedOriginal && draft && !sameRole(selectedOriginal, draft));

  function togglePermiso(key: PermisoKey) {
    setDraft((prev) => {
      if (!prev) return prev;
      if (prev.slug === "gm" && CRITICAL_ADMIN_PERMISOS.includes(key)) return prev;
      const has = prev.permisos.includes(key);
      return {
        ...prev,
        permisos: has ? prev.permisos.filter((p) => p !== key) : [...prev.permisos, key],
      };
    });
  }

  function toggleGrupo(grupoKeys: readonly PermisoKey[]) {
    setDraft((prev) => {
      if (!prev) return prev;
      const allSelected = grupoKeys.every((k) => prev.permisos.includes(k));
      if (allSelected) {
        return {
          ...prev,
          permisos: prev.permisos.filter(
            (k) => !grupoKeys.includes(k) || (prev.slug === "gm" && CRITICAL_ADMIN_PERMISOS.includes(k)),
          ),
        };
      }
      const next = new Set<PermisoKey>(prev.permisos);
      for (const k of grupoKeys) next.add(k);
      return { ...prev, permisos: Array.from(next) };
    });
  }

  async function saveDraft() {
    if (!draft) return;
    setSaving(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) {
        notifyError("Sesión expirada.");
        return;
      }
      const res = await fetch("/api/gm/roles", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          slug: draft.slug,
          nombre: draft.nombre,
          descripcion: draft.descripcion,
          home_route: draft.home_route,
          requiere_mfa: draft.requiere_mfa,
          activo: draft.activo,
          permisos: draft.permisos,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        role?: RoleDefinition;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok || !json.role) {
        notifyError(json?.error || "No pudimos guardar el rol.");
        return;
      }
      setRoles((prev) => prev.map((r) => (r.slug === json.role!.slug ? json.role! : r)));
      success(`Rol «${json.role.nombre}» actualizado.`);
    } catch {
      notifyError("Sin conexión al guardar el rol.");
    } finally {
      setSaving(false);
    }
  }

  async function createRole(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    setCreateError(null);
    const slug = (newSlug.trim() || slugify(newNombre)).toLowerCase();
    if (!slug) {
      setCreateError("Indicá un identificador válido.");
      return;
    }
    setCreating(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) {
        setCreateError("Sesión expirada.");
        return;
      }
      const res = await fetch("/api/gm/roles", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          slug,
          nombre: newNombre.trim(),
          descripcion: "",
          home_route: newHome === "" ? null : newHome,
          requiere_mfa: newMfa,
          permisos: draft ? [...draft.permisos] : ["pedidos.leer"],
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        role?: RoleDefinition;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok || !json.role) {
        setCreateError(json?.error || "No pudimos crear el rol.");
        return;
      }
      setRoles((prev) => [...prev, json.role!]);
      setSelectedSlug(json.role.slug);
      setNewNombre("");
      setNewSlug("");
      setNewMfa(false);
      setCreatingOpen(false);
      success(`Rol personalizado «${json.role.nombre}» creado.`);
    } catch {
      setCreateError("Sin conexión al crear el rol.");
    } finally {
      setCreating(false);
    }
  }

  function requestDelete(role: RoleDefinition) {
    setConfirmReq({
      title: `Eliminar rol «${role.nombre}»`,
      message: "Esta acción borra el rol personalizado y su matriz de permisos. No afecta roles del sistema.",
      confirmLabel: "Eliminar rol",
      danger: true,
      onConfirm: async () => {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token) return;
        const res = await fetch("/api/gm/roles", {
          method: "DELETE",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ slug: role.slug }),
        });
        const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
        if (!res.ok || !json?.ok) {
          notifyError(json?.error || "No pudimos eliminar el rol.");
          throw new Error("delete-role-failed");
        }
        setRoles((prev) => prev.filter((r) => r.slug !== role.slug));
        setSelectedSlug("recepcion");
        success(`Rol «${role.nombre}» eliminado.`);
      },
    });
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12 text-white/60">
        <Spinner />
        <span className="ml-2 text-[13px]">Cargando matriz de roles…</span>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 lg:overflow-hidden">
      {!migrated && (
        <div
          role="status"
          className="border border-amber-400/35 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-100/90"
        >
          Mostrando la matriz predeterminada en modo lectura. Aplicá la migración{" "}
          <code className="text-amber-200">20270101000049_roles_permisos.sql</code> para guardar cambios y crear roles personalizados.
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[260px_minmax(0,1fr)]">
        {/* Lista de roles */}
        <Card className="flex min-h-0 flex-col p-3">
          <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-2">
            <div>
              <h2 className="font-display text-[13px] uppercase tracking-tight text-white">Roles</h2>
              <p className="text-[11px] text-white/50">{roles.length} configurados</p>
            </div>
            <button
              type="button"
              onClick={() => setCreatingOpen((v) => !v)}
              disabled={!migrated}
              className="inline-flex h-8 items-center gap-1 border border-white/20 px-2.5 text-[11px] font-medium text-white transition hover:border-[var(--color-orange)]/60 disabled:opacity-40"
            >
              <CariIcon name="plus" size={13} />
              Nuevo
            </button>
          </div>

          {creatingOpen && (
            <form onSubmit={createRole} className="mb-3 space-y-2 border border-white/10 bg-black/25 p-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-white/70">
                Crear rol (clona permisos del actual)
              </p>
              <input
                type="text"
                required
                value={newNombre}
                onChange={(e) => {
                  setNewNombre(e.target.value);
                  if (!newSlug) setNewSlug(slugify(e.target.value));
                }}
                placeholder="Ej: Encargado de turno"
                className={fieldClass}
              />
              <input
                type="text"
                required
                value={newSlug}
                onChange={(e) => setNewSlug(e.target.value.toLowerCase())}
                placeholder="identificador_rol"
                className={fieldClass}
              />
              <select
                value={newHome}
                onChange={(e) => setNewHome(e.target.value as StaffRoute | "")}
                className={fieldClass}
                aria-label="Pantalla de inicio"
              >
                <option value="">Sin acceso</option>
                {STAFF_ROUTE_OPTIONS.map((r) => (
                  <option key={r} value={r}>
                    {ROUTE_LABELS[r]}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-2 text-[12px] text-white/75">
                <input
                  type="checkbox"
                  checked={newMfa}
                  onChange={(e) => setNewMfa(e.target.checked)}
                />
                Exigir MFA (2 pasos)
              </label>
              {createError && (
                <p role="alert" className="text-[11px] text-red-200">
                  {createError}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreatingOpen(false)}
                  className="h-8 px-2 text-[11px] text-white/60 hover:text-white"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="h-8 bg-[var(--color-orange)] px-3 text-[11px] font-semibold text-black disabled:opacity-50"
                >
                  {creating ? "Creando…" : "Crear rol"}
                </button>
              </div>
            </form>
          )}

          <ul className="cari-scroll-ghost space-y-1.5 overflow-y-auto pr-1">
            {roles.map((role) => {
              const active = role.slug === selectedSlug;
              return (
                <li key={role.slug}>
                  <button
                    type="button"
                    onClick={() => setSelectedSlug(role.slug)}
                    className={`w-full border px-2.5 py-2 text-left transition ${
                      active
                        ? "border-[var(--color-orange)]/70 bg-[var(--color-orange)]/10 text-white"
                        : "border-white/10 bg-white/[0.02] text-white/75 hover:border-white/25"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[13px] font-semibold">{role.nombre}</span>
                      <Badge tone={role.es_sistema ? "neutral" : "orange"}>
                        {role.es_sistema ? "Sistema" : "Custom"}
                      </Badge>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-white/45">
                      <span>{role.slug}</span>
                      <span className="tabular-nums">{role.permisos.length} perm.</span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </Card>

        {/* Editor de matriz del rol seleccionado */}
        {draft ? (
          <Card className="flex min-h-0 flex-col p-3 sm:p-4">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-3">
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={draft.nombre}
                    disabled={!migrated}
                    onChange={(e) => setDraft({ ...draft, nombre: e.target.value })}
                    aria-label="Nombre del rol"
                    className="border-b border-white/15 bg-transparent pb-0.5 font-display text-[17px] uppercase tracking-tight text-white focus:border-[var(--color-orange)] focus:outline-none disabled:opacity-70"
                  />
                  <code className="border border-white/10 bg-black/30 px-1.5 py-0.5 text-[11px] text-white/60">
                    {draft.slug}
                  </code>
                  {draft.requiere_mfa && <Badge tone="orange">MFA obligatorio</Badge>}
                  {!draft.activo && <Badge tone="neutral">Inactivo</Badge>}
                </div>
                <input
                  type="text"
                  value={draft.descripcion}
                  disabled={!migrated}
                  onChange={(e) => setDraft({ ...draft, descripcion: e.target.value })}
                  placeholder="Descripción del rol..."
                  aria-label="Descripción del rol"
                  className={fieldClass}
                />
                <div className="flex flex-wrap items-center gap-4 pt-1 text-[12px] text-white/75">
                  <label className="flex items-center gap-2">
                    <span className="text-white/50">Inicio:</span>
                    <select
                      value={draft.home_route ?? ""}
                      disabled={!migrated}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          home_route: e.target.value === "" ? null : (e.target.value as StaffRoute),
                        })
                      }
                      className="border border-white/15 bg-[var(--color-bg)] px-2 py-1 text-[12px] text-white disabled:opacity-60"
                    >
                      <option value="">Sin acceso</option>
                      {STAFF_ROUTE_OPTIONS.map((r) => (
                        <option key={r} value={r}>
                          {ROUTE_LABELS[r]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={draft.requiere_mfa}
                      disabled={!migrated || draft.slug === "gm"}
                      onChange={(e) => setDraft({ ...draft, requiere_mfa: e.target.checked })}
                    />
                    Exigir MFA (2 pasos)
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={draft.activo}
                      disabled={!migrated || draft.slug === "gm"}
                      onChange={(e) => setDraft({ ...draft, activo: e.target.checked })}
                    />
                    Rol activo
                  </label>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {!draft.es_sistema && migrated && (
                  <button
                    type="button"
                    onClick={() => requestDelete(draft)}
                    className="h-9 border border-red-400/40 px-3 text-[12px] text-red-200 transition hover:bg-red-500/15"
                  >
                    Eliminar
                  </button>
                )}
                {isDirty && (
                  <button
                    type="button"
                    onClick={() =>
                      selectedOriginal &&
                      setDraft({ ...selectedOriginal, permisos: [...selectedOriginal.permisos] })
                    }
                    className="h-9 border border-white/20 px-3 text-[12px] text-white/75 transition hover:text-white"
                  >
                    Descartar
                  </button>
                )}
                <button
                  type="button"
                  disabled={!migrated || !isDirty || saving}
                  onClick={() => void saveDraft()}
                  className="inline-flex h-9 items-center gap-1.5 bg-[var(--color-orange)] px-4 text-[12px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)] disabled:opacity-40"
                >
                  {saving && <Spinner />}
                  Guardar cambios
                </button>
              </div>
            </div>

            {/* Matriz de permisos por grupo */}
            <div className="cari-scroll-ghost mt-3 flex-1 space-y-4 overflow-y-auto pr-1">
              {PERMISO_GRUPOS.map((grupo) => {
                const items = PERMISOS.filter((p) => p.grupo === grupo);
                const keys = items.map((p) => p.key);
                const count = keys.filter((k) => draft.permisos.includes(k)).length;
                return (
                  <section key={grupo} className="space-y-2">
                    <div className="flex items-center justify-between border-b border-white/[0.08] pb-1">
                      <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/70">
                        {PERMISO_GRUPO_LABELS[grupo]}{" "}
                        <span className="ml-1 text-white/40 tabular-nums">
                          ({count}/{items.length})
                        </span>
                      </h3>
                      {migrated && (
                        <button
                          type="button"
                          onClick={() => toggleGrupo(keys)}
                          className="text-[11px] text-[var(--color-orange)] hover:underline"
                        >
                          {count === items.length ? "Quitar todos" : "Marcar todos"}
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {items.map((permiso) => {
                        const checked = draft.permisos.includes(permiso.key);
                        const locked =
                          !migrated ||
                          (draft.slug === "gm" && CRITICAL_ADMIN_PERMISOS.includes(permiso.key));
                        return (
                          <label
                            key={permiso.key}
                            className={`flex items-start gap-2.5 border p-2.5 transition ${
                              checked
                                ? "border-[var(--color-orange)]/40 bg-[var(--color-orange)]/[0.06]"
                                : "border-white/[0.08] bg-white/[0.015]"
                            } ${locked ? "opacity-75" : "cursor-pointer hover:border-white/25"}`}
                          >
                            <input
                              type="checkbox"
                              className="mt-0.5 shrink-0"
                              checked={checked}
                              disabled={locked}
                              onChange={() => togglePermiso(permiso.key)}
                            />
                            <span className="min-w-0">
                              <span className="block text-[13px] font-medium text-white">
                                {permiso.label}
                              </span>
                              <span className="block text-[11px] leading-snug text-white/50">
                                {permiso.descripcion}
                              </span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          </Card>
        ) : (
          <Card className="flex items-center justify-center p-6 text-[13px] text-white/50">
            Seleccioná un rol para ver o editar sus permisos.
          </Card>
        )}
      </div>

      <ConfirmDialog request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}
