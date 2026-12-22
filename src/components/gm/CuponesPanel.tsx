import { useCallback, useEffect, useState, type SyntheticEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import type { CuponRow, CuponTipo } from "../../lib/cupones";
import { Badge, Card, EmptyState, MobileSplitView, Toggle, inputClass, type MobileSplitPane } from "./ui";
import { ConfirmDialog, type ConfirmRequest } from "./ConfirmDialog";
import { SkeletonBlock } from "../ui/Skeletons";

type Props = {
  supabase: SupabaseClient<Database>;
};

export function CuponesPanel({ supabase }: Props) {
  const [cupones, setCupones] = useState<CuponRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pane, setPane] = useState<MobileSplitPane>("list");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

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
    setError(null);
    try {
      const headers = await authHeaders();
      if (!headers) {
        setError("Sesión expirada. Recargá la página.");
        return;
      }
      const res = await fetch("/api/gm/cupones", { headers });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) {
        setError(body?.error || "No se pudieron cargar los cupones");
      } else {
        setCupones(body.cupones ?? []);
      }
    } catch {
      setError("Error de red al cargar los cupones");
    } finally {
      setLoading(false);
    }
  }, [authHeaders]);

  useEffect(() => {
    void load();
  }, [load]);

  async function crear(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const headers = await authHeaders();
      if (!headers) {
        setError("Sesión expirada");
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
        setError(body?.error || "No se pudo crear el cupón");
        return;
      }
      setCodigo("");
      setDescripcion("");
      setValor("10");
      setMinimoUsd("0");
      setMaxUsos("");
      setEndsAt("");
      setNotice(`Cupón ${body.cupon.codigo} creado`);
      await load();
    } catch {
      setError("Error de red al crear el cupón");
    } finally {
      setBusy(false);
    }
  }

  async function toggleActivo(c: CuponRow) {
    setError(null);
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
        setError("No se pudo actualizar el cupón");
      }
    } catch {
      setError("Error de red al actualizar el cupón");
    }
  }

  function askEliminar(c: CuponRow) {
    setConfirmReq({
      title: "Eliminar cupón",
      message: `¿Eliminar el cupón ${c.codigo}? Esta acción no se puede deshacer.`,
      confirmLabel: "Eliminar",
      danger: true,
      onConfirm: () => eliminar(c),
    });
  }

  async function eliminar(c: CuponRow) {
    setError(null);
    try {
      const headers = await authHeaders();
      if (!headers) {
        setError("Sesión expirada. Recargá la página.");
        throw new Error("confirm-failed");
      }
      const res = await fetch("/api/gm/cupones", {
        method: "DELETE",
        headers,
        body: JSON.stringify({ id: c.id }),
      });
      if (res.ok) {
        setCupones((prev) => prev.filter((x) => x.id !== c.id));
        setNotice(`Cupón ${c.codigo} eliminado`);
      } else {
        setError("No se pudo eliminar el cupón");
        throw new Error("confirm-failed");
      }
    } catch (err) {
      if (err instanceof Error && err.message === "confirm-failed") throw err;
      setError("Error de red al eliminar el cupón");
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
        <div className="md:cari-scroll-ghost md:min-h-0 md:overflow-y-auto md:overscroll-contain">
          <Card className="p-3.5">
            <div className="mb-3 border-b border-white/10 pb-2">
              <h2 className="font-display text-[13px] uppercase tracking-tight text-white">
                Nuevo cupón
              </h2>
              <p className="mt-0.5 text-[11px] text-white/60">
                Códigos aplicables por el cliente en el carrito
              </p>
            </div>

            {error && (
              <p className="mb-2 border border-red-400/40 bg-red-500/10 px-2.5 py-1.5 text-[12px] text-red-200">
                {error}
              </p>
            )}
            {notice && (
              <p className="mb-2 border border-emerald-400/35 bg-emerald-500/10 px-2.5 py-1.5 text-[12px] text-emerald-200">
                {notice}
              </p>
            )}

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

              <select
                aria-label="Tipo de descuento"
                value={tipo}
                onChange={(e) => setTipo(e.target.value as CuponTipo)}
                className={`${inputClass} sm:text-[13px]`}
              >
                <option value="pct">% Porcentaje</option>
                <option value="fijo">$ Monto fijo USD</option>
              </select>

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
        <div className="md:cari-scroll-ghost md:min-h-0 md:overflow-y-auto md:overscroll-contain">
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
                          {c.tipo === "pct" ? `${Number(c.valor)}% OFF` : `-$${Number(c.valor).toFixed(2)}`}
                        </Badge>
                        {expired && <Badge tone="red">Vencido</Badge>}
                        {maxed && <Badge tone="neutral">Agotado</Badge>}
                      </div>
                      <p className="mt-1 text-[12px] text-white/50">
                        {c.descripcion ? `${c.descripcion} · ` : ""}
                        Usos: {c.usos_actuales}
                        {c.max_usos != null ? `/${c.max_usos}` : ""}
                        {Number(c.minimo_usd) > 0 ? ` · Mín. $${Number(c.minimo_usd).toFixed(2)}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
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
    <ConfirmDialog request={confirmReq} onClose={() => setConfirmReq(null)} />
  </>
  );
}
