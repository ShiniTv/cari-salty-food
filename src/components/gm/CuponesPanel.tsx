import { useCallback, useEffect, useState, type SyntheticEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { formatPrice } from "../../data/menu";
import type { CuponRow, CuponTipo } from "../../lib/cupones";
import { Badge, Card, EmptyState, MobileSplitView, Toggle, inputClass, type MobileSplitPane } from "./ui";
import { MenuSelect } from "./MenuSelect";
import { ConfirmDialog, type ConfirmRequest } from "./ConfirmDialog";
import { SkeletonBlock } from "../ui/Skeletons";

type Props = {
  supabase: SupabaseClient<Database>;
  success: (msg: string, action?: { label: string; onAction: () => void }) => void;
  error: (msg: string) => void;
};

export function CuponesPanel({ supabase, success, error: toastError }: Props) {
  const [cupones, setCupones] = useState<CuponRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pane, setPane] = useState<MobileSplitPane>("list");
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);
  const [editing, setEditing] = useState<CuponRow | null>(null);

  const [codigo, setCodigo] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [tipo, setTipo] = useState<CuponTipo>("pct");
  const [valor, setValor] = useState("10");
  const [minimoUsd, setMinimoUsd] = useState("0");
  const [maxUsos, setMaxUsos] = useState("");
  const [endsAt, setEndsAt] = useState("");

  const authHeaders = useCallback(async (): Promise<Record<string, string> | null> => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return null;
    return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  }, [supabase]);

  const load = useCallback(async () => {
    try {
      const headers = await authHeaders();
      if (!headers) {
        toastError("Sesión expirada. Recargá la página.");
        return;
      }
      const res = await fetch("/api/gm/cupones", { headers });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) {
        toastError(body?.error || "No se pudieron cargar los cupones");
      } else {
        setCupones(body.cupones ?? []);
      }
    } catch {
      toastError("Error de red al cargar los cupones");
    } finally {
      setLoading(false);
    }
  }, [authHeaders, toastError]);

  useEffect(() => {
    void load();
  }, [load]);

  async function crear(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    try {
      const headers = await authHeaders();
      if (!headers) {
        toastError("Sesión expirada");
        return;
      }
      const res = await fetch("/api/gm/cupones", {
        method: "POST",
        headers,
        body: JSON.stringify({
          codigo,
          descripcion: descripcion.trim() || null,
          tipo,
          valor: Number(valor) || 0,
          minimo_usd: Number(minimoUsd) || 0,
          max_usos: maxUsos.trim() ? Number(maxUsos) : null,
          activo: true,
          ends_at: endsAt ? new Date(endsAt).toISOString() : null,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) {
        toastError(body?.error || "No se pudo crear el cupón");
        return;
      }
      setCodigo("");
      setDescripcion("");
      setValor("10");
      setMinimoUsd("0");
      setMaxUsos("");
      setEndsAt("");
      success(`Cupón ${body.cupon.codigo} creado`);
      await load();
    } catch {
      toastError("Error de red al crear el cupón");
    } finally {
      setBusy(false);
    }
  }

  async function toggleActivo(c: CuponRow) {
    try {
      const headers = await authHeaders();
      if (!headers) return;
      const res = await fetch("/api/gm/cupones", {
        method: "PATCH",
        headers,
        body: JSON.stringify({ id: c.id, activo: !c.activo }),
      });
      if (res.ok) {
        setCupones((prev) => prev.map((x) => (x.id === c.id ? { ...x, activo: !c.activo } : x)));
      } else {
        toastError("No se pudo actualizar el cupón");
      }
    } catch {
      toastError("Error de red al actualizar el cupón");
    }
  }

  async function guardarEdicion(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    try {
      const headers = await authHeaders();
      if (!headers) {
        toastError("Sesión expirada");
        return;
      }
      const res = await fetch("/api/gm/cupones", {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          id: editing.id,
          codigo: editing.codigo,
          descripcion: editing.descripcion,
          tipo: editing.tipo,
          valor: Number(editing.valor),
          minimo_usd: Number(editing.minimo_usd) || 0,
          max_usos: editing.max_usos,
          ends_at: editing.ends_at,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) {
        toastError(body?.error || "No se pudo guardar el cupón");
        return;
      }
      setCupones((prev) => prev.map((x) => (x.id === editing.id ? body.cupon : x)));
      setEditing(null);
      success(`Cupón ${body.cupon.codigo} actualizado`);
    } catch {
      toastError("Error de red al guardar el cupón");
    } finally {
      setBusy(false);
    }
  }

  async function restaurar(c: CuponRow) {
    try {
      const headers = await authHeaders();
      if (!headers) {
        toastError("Sesión expirada");
        return;
      }
      const res = await fetch("/api/gm/cupones", {
        method: "POST",
        headers,
        body: JSON.stringify({
          id: c.id,
          usos_actuales: c.usos_actuales,
          codigo: c.codigo,
          descripcion: c.descripcion,
          tipo: c.tipo,
          valor: Number(c.valor),
          minimo_usd: Number(c.minimo_usd) || 0,
          max_usos: c.max_usos,
          activo: c.activo,
          starts_at: c.starts_at,
          ends_at: c.ends_at,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) {
        toastError(body?.error || "No se pudo restaurar el cupón");
        return;
      }
      success(`Cupón ${c.codigo} restaurado`);
      await load();
    } catch {
      toastError("Error de red al restaurar el cupón");
    }
  }

  function askEliminar(c: CuponRow) {
    setConfirmReq({
      title: "Eliminar cupón",
      message: `¿Eliminar el cupón ${c.codigo}? Podés deshacerlo desde el aviso.`,
      confirmLabel: "Eliminar",
      danger: true,
      onConfirm: () => eliminar(c),
    });
  }

  async function eliminar(c: CuponRow) {
    try {
      const headers = await authHeaders();
      if (!headers) {
        toastError("Sesión expirada. Recargá la página.");
        throw new Error("confirm-failed");
      }
      const res = await fetch("/api/gm/cupones", {
        method: "DELETE",
        headers,
        body: JSON.stringify({ id: c.id }),
      });
      if (res.ok) {
        setCupones((prev) => prev.filter((x) => x.id !== c.id));
        success(`Cupón ${c.codigo} eliminado`, {
          label: "Deshacer",
          onAction: () => void restaurar(c),
        });
      } else {
        toastError("No se pudo eliminar el cupón");
        throw new Error("confirm-failed");
      }
    } catch (err) {
      if (err instanceof Error && err.message === "confirm-failed") throw err;
      toastError("Error de red al eliminar el cupón");
      throw new Error("confirm-failed");
    }
  }

  return (
    <>
    <MobileSplitView
      pane={pane}
      onPaneChange={setPane}
      listLabel="Cupones"
      formLabel="+ Nuevo"
      count={cupones.length}
      form={
        <div className="lg:cari-scroll-ghost lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain">
          <Card className="p-3.5">
            <div className="mb-3 border-b border-white/10 pb-2">
              <h2 className="font-display text-[13px] uppercase tracking-tight text-white">
                Nuevo cupón
              </h2>
              <p className="mt-0.5 text-[11px] text-white/60">
                Códigos aplicables por el cliente en el carrito
              </p>
            </div>

            <form onSubmit={crear} className="grid grid-cols-2 gap-2">
              <div className="col-span-2">
                <input
                  required
                  maxLength={32}
                  placeholder="Código (ej. BIENVENIDO10)"
                  value={codigo}
                  onChange={(e) => setCodigo(e.target.value.toUpperCase())}
                  className={`${inputClass} font-mono uppercase sm:text-[13px]`}
                />
              </div>

              <div className="col-span-2">
                <input
                  maxLength={200}
                  placeholder="Descripción interna (opcional)"
                  value={descripcion}
                  onChange={(e) => setDescripcion(e.target.value)}
                  className={`${inputClass} sm:text-[13px]`}
                />
              </div>

              <MenuSelect
                label="Tipo de descuento"
                value={tipo}
                onChange={(next) => setTipo(next as CuponTipo)}
                options={[
                  { value: "pct", label: "% Porcentaje" },
                  { value: "fijo", label: "$ Monto fijo USD" },
                ]}
              />

              <input
                type="number"
                required
                min="0.01"
                max={tipo === "pct" ? 100 : 10000}
                step="0.01"
                placeholder={tipo === "pct" ? "Ej. 10" : "Ej. 5.00"}
                aria-label="Valor del descuento"
                value={valor}
                onChange={(e) => setValor(e.target.value)}
                className={`${inputClass} text-right tabular-nums sm:text-[13px]`}
              />

              <label className="block">
                <span className="text-[10.5px] uppercase tracking-wider text-white/60">Mínimo USD</span>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={minimoUsd}
                  onChange={(e) => setMinimoUsd(e.target.value)}
                  className={`${inputClass} mt-1 text-right tabular-nums sm:text-[13px]`}
                />
              </label>

              <label className="block">
                <span className="text-[10.5px] uppercase tracking-wider text-white/60">Límite usos</span>
                <input
                  type="number"
                  min="1"
                  placeholder="Ilimitado"
                  value={maxUsos}
                  onChange={(e) => setMaxUsos(e.target.value)}
                  className={`${inputClass} mt-1 text-right tabular-nums sm:text-[13px]`}
                />
              </label>

              <label className="col-span-2 block">
                <span className="text-[10.5px] uppercase tracking-wider text-white/60">
                  Vence el (opcional)
                </span>
                <input
                  type="datetime-local"
                  value={endsAt}
                  onChange={(e) => setEndsAt(e.target.value)}
                  className={`${inputClass} mt-1 [color-scheme:dark] sm:text-[13px]`}
                />
              </label>

              <button
                type="submit"
                disabled={busy}
                className="col-span-2 mt-1 min-h-11 bg-[var(--color-orange)] text-[13px] font-bold text-black transition hover:bg-[var(--color-orange-soft)] disabled:opacity-45 sm:min-h-10"
              >
                {busy ? "Creando…" : "Crear cupón"}
              </button>
            </form>
          </Card>
        </div>
      }
      list={
        <div className="lg:cari-scroll-ghost lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain">
        {loading ? (
          <div className="space-y-2" role="status" aria-label="Cargando cupones">
            {Array.from({ length: 4 }).map((_, i) => (
              <SkeletonBlock key={i} className="h-16 w-full" />
            ))}
          </div>
        ) : cupones.length === 0 ? (
          <EmptyState
            icon="bag"
            title="Sin cupones"
            description="Creá un código como BIENVENIDO10 o VIERNES5 para compartir por Instagram o WhatsApp."
          />
        ) : (
          <ul className="space-y-2">
            {cupones.map((c) => {
              const expired = Boolean(c.ends_at && new Date(c.ends_at).getTime() < Date.now());
              const maxed = c.max_usos != null && c.usos_actuales >= c.max_usos;
              return (
                <li key={c.id}>
                  <Card className="flex flex-wrap items-center justify-between gap-3 p-3.5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[15px] font-bold tracking-wide text-white">
                          {c.codigo}
                        </span>
                        <Badge tone="orange">
                          {c.tipo === "pct" ? `${Number(c.valor)}% OFF` : `−${formatPrice(Number(c.valor))}`}
                        </Badge>
                        {expired && <Badge tone="red">Vencido</Badge>}
                        {maxed && <Badge tone="neutral">Agotado</Badge>}
                      </div>
                      <p className="mt-1 text-[12px] text-white/50">
                        {c.descripcion ? `${c.descripcion} · ` : ""}
                        Usos: {c.usos_actuales}
                        {c.max_usos != null ? `/${c.max_usos}` : ""}
                        {Number(c.minimo_usd) > 0 ? ` · Mín. ${formatPrice(Number(c.minimo_usd))}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setEditing(c)}
                        className="inline-flex min-h-10 items-center px-2 text-[12px] text-white/70 transition hover:text-white"
                      >
                        Editar
                      </button>
                      <Toggle
                        checked={c.activo}
                        label={`Activar cupón ${c.codigo}`}
                        onChange={() => void toggleActivo(c)}
                      />
                      <button
                        type="button"
                        onClick={() => askEliminar(c)}
                        className="inline-flex min-h-10 items-center px-2 text-[12px] text-red-300/90 transition hover:text-red-200"
                      >
                        Eliminar
                      </button>
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
        </div>
      }
    />
    {editing && (
      <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/70 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label={`Editar cupón ${editing.codigo}`}>
        <form onSubmit={(e) => void guardarEdicion(e)} className="w-full max-w-md border border-white/10 bg-[var(--color-panel)] p-4">
          <h2 className="font-display text-[15px] uppercase tracking-tight text-white">Editar {editing.codigo}</h2>
          <label className="mt-3 block">
            <span className="text-[11px] uppercase tracking-wider text-white/65">Código</span>
            <input
              required
              maxLength={32}
              value={editing.codigo}
              onChange={(e) => setEditing({ ...editing, codigo: e.target.value.toUpperCase() })}
              className={`${inputClass} mt-1 font-mono uppercase`}
            />
          </label>
          <label className="mt-2 block">
            <span className="text-[11px] uppercase tracking-wider text-white/65">Descripción</span>
            <input
              maxLength={200}
              value={editing.descripcion ?? ""}
              onChange={(e) => setEditing({ ...editing, descripcion: e.target.value })}
              className={`${inputClass} mt-1`}
            />
          </label>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-[11px] uppercase tracking-wider text-white/65">Tipo</span>
              <MenuSelect
                className="mt-1"
                label="Tipo"
                value={editing.tipo}
                onChange={(next) => setEditing({ ...editing, tipo: next as CuponTipo })}
                options={[
                  { value: "pct", label: "Porcentaje" },
                  { value: "fijo", label: "Monto fijo" },
                ]}
              />
            </label>
            <label className="block">
              <span className="text-[11px] uppercase tracking-wider text-white/65">Valor</span>
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={editing.valor}
                onChange={(e) => setEditing({ ...editing, valor: Number(e.target.value) })}
                className={`${inputClass} mt-1`}
              />
            </label>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setEditing(null)} className="min-h-11 px-3 text-[13px] text-white/70">
              Cancelar
            </button>
            <button type="submit" disabled={busy} className="min-h-11 bg-[var(--color-orange)] px-4 text-[13px] font-bold text-black disabled:opacity-45">
              Guardar
            </button>
          </div>
        </form>
      </div>
    )}
    <ConfirmDialog request={confirmReq} onClose={() => setConfirmReq(null)} />
  </>
  );
}
