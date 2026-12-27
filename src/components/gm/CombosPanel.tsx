import { isCleanInstallation } from "../../lib/installation";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { formatPrice, type MenuCategory, type MenuCategoryId, type MenuItem } from "../../data/menu";
import { Card, EmptyState, MobileSplitView, Spinner, inputClass, labelClass } from "./ui";
import { MenuSelect } from "./MenuSelect";

type ComboRow = {
  id: string;
  titulo: string;
  precio: number;
  categoria: string;
  disponible: boolean;
  combo_componentes: { item_id: string; cantidad: number }[];
};

type ComponentDraft = { item_id: string; cantidad: number };

const fieldClass = `${inputClass} h-10`;

export function CombosPanel({
  supabase,
  items,
  categories,
  success,
  error: notifyError,
}: {
  supabase: SupabaseClient<Database>;
  items: MenuItem[];
  categories: MenuCategory[];
  success: (msg: string) => void;
  error: (msg: string) => void;
}) {
  const catalogItems = useMemo(() => items.filter((item) => !item.id.startsWith("combo:")), [items]);
  const titleById = useMemo(() => new Map(items.map((item) => [item.id, item.title])), [items]);
  const categoryName = useMemo(() => new Map(categories.map((category) => [category.id, category.nombre])), [categories]);

  const [combos, setCombos] = useState<ComboRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [titulo, setTitulo] = useState("");
  const [precio, setPrecio] = useState("");
  const [categoria, setCategoria] = useState<MenuCategoryId>(categories[0]?.id ?? (isCleanInstallation() ? "" as MenuCategoryId : "burgers"));
  const [componentes, setComponentes] = useState<ComponentDraft[]>([
    { item_id: catalogItems[0]?.id ?? "", cantidad: 1 },
  ]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) {
      setLoading(false);
      return;
    }
    const res = await fetch("/api/gm/combos", { headers: { Authorization: `Bearer ${token}` } });
    const body = (await res.json().catch(() => null)) as { ok?: boolean; combos?: ComboRow[]; error?: string } | null;
    if (res.ok && body?.ok) setCombos(body.combos ?? []);
    else notifyError(body?.error || "No pudimos leer los combos");
    setLoading(false);
  }, [supabase, notifyError]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!catalogItems.length) return;
    setComponentes((prev) =>
      prev.map((row) => (row.item_id ? row : { ...row, item_id: catalogItems[0].id })),
    );
  }, [catalogItems]);

  function updateComponent(index: number, patch: Partial<ComponentDraft>) {
    setComponentes((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  async function create() {
    const price = Number(precio);
    const parts = componentes
      .filter((row) => row.item_id && row.cantidad >= 1)
      .map((row) => ({ item_id: row.item_id, cantidad: Math.min(20, Math.max(1, Math.round(row.cantidad))) }));
    if (!titulo.trim() || !Number.isFinite(price) || price < 0 || parts.length === 0) {
      notifyError("Completá nombre, precio y al menos un componente");
      return;
    }
    setBusy(true);
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) {
      setBusy(false);
      return;
    }
    const res = await fetch("/api/gm/combos", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        titulo: titulo.trim(),
        precio: price,
        categoria,
        componentes: parts,
      }),
    });
    const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    setBusy(false);
    if (!res.ok || !body?.ok) {
      notifyError(body?.error || "No se pudo crear el combo");
      return;
    }
    setTitulo("");
    setPrecio("");
    setComponentes([{ item_id: catalogItems[0]?.id ?? "", cantidad: 1 }]);
    success("Combo creado");
    void load();
  }

  return (
    <MobileSplitView
      listLabel="Combos"
      formLabel="+ Nuevo combo"
      count={combos.length}
      wide
      form={
        <div className="lg:cari-scroll-ghost lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:pr-1">
          <Card className="p-3">
            <div className="mb-2 border-b border-white/10 pb-2">
              <h2 className="font-display text-[13px] uppercase tracking-tight text-white">Nuevo combo</h2>
              <p className="mt-1 text-[12px] leading-snug text-white/55">
                Precio propio. El servidor descuenta cada componente.
              </p>
            </div>
            <form
              className="grid gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void create();
              }}
            >
              <label className="block">
                <span className={labelClass}>Nombre</span>
                <input
                  className={`${fieldClass} mt-1`}
                  value={titulo}
                  onChange={(e) => setTitulo(e.target.value)}
                  autoComplete="off"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className={labelClass}>Precio ($)</span>
                  <input
                    className={`${fieldClass} mt-1`}
                    type="number"
                    min={0}
                    step="0.1"
                    inputMode="decimal"
                    value={precio}
                    onChange={(e) => setPrecio(e.target.value)}
                  />
                </label>
                <label className="block">
                  <span className={labelClass}>Categoría</span>
                  <MenuSelect
                    className="mt-1"
                    label="Categoría"
                    value={categoria}
                    onChange={(next) => setCategoria(next as MenuCategoryId)}
                    options={categories.map((category) => ({ value: category.id, label: category.nombre }))}
                  />
                </label>
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className={labelClass}>Componentes</span>
                  <button
                    type="button"
                    disabled={componentes.length >= 12 || catalogItems.length === 0}
                    onClick={() =>
                      setComponentes((prev) => [...prev, { item_id: catalogItems[0]?.id ?? "", cantidad: 1 }])
                    }
                    className="min-h-8 text-[12px] font-medium text-white/70 transition hover:text-white disabled:opacity-40"
                  >
                    Agregar
                  </button>
                </div>
                <ul className="grid gap-2">
                  {componentes.map((row, index) => (
                    <li
                      key={`${row.item_id}-${index}`}
                      className={`grid gap-1.5 ${componentes.length > 1 ? "grid-cols-[minmax(0,1fr)_4.5rem_auto]" : "grid-cols-[minmax(0,1fr)_4.5rem]"}`}
                    >
                      <MenuSelect
                        label={`Componente ${index + 1}`}
                        value={row.item_id}
                        onChange={(itemId) => updateComponent(index, { item_id: itemId })}
                        options={catalogItems.map((item) => ({ value: item.id, label: item.title }))}
                      />
                      <input
                        className={fieldClass}
                        type="number"
                        min={1}
                        max={20}
                        value={row.cantidad}
                        aria-label={`Cantidad del componente ${index + 1}`}
                        onChange={(e) => updateComponent(index, { cantidad: Number(e.target.value) })}
                      />
                      {componentes.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setComponentes((prev) => prev.filter((_, i) => i !== index))}
                          className="min-h-10 border border-white/15 px-2 text-[12px] text-white/70 transition hover:text-white"
                          aria-label={`Quitar componente ${index + 1}`}
                        >
                          Quitar
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
              <button
                type="submit"
                disabled={busy || catalogItems.length === 0}
                className="inline-flex h-9 items-center justify-center bg-[var(--color-orange)] px-4 text-[13px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)] disabled:opacity-45"
              >
                {busy ? "Creando…" : "Crear combo"}
              </button>
            </form>
          </Card>
        </div>
      }
      list={
        <div className="flex min-w-0 flex-col lg:min-h-0 lg:overflow-hidden">
          <div className="mb-1.5 flex shrink-0 items-baseline justify-between gap-3">
            <h2 className="font-display text-[13px] uppercase tracking-tight text-white">
              Combos
              {loading && <Spinner className="ml-2 align-middle" />}
            </h2>
            <span className="text-[10.5px] uppercase tracking-[0.14em] text-white/55">
              {combos.length} {combos.length === 1 ? "combo" : "combos"}
            </span>
          </div>
          <div className="cari-scroll-ghost min-h-0 flex-1 overflow-y-auto overscroll-contain lg:pr-1">
            {loading ? (
              <p className="px-1 py-6 text-[13px] text-white/50" role="status">
                Cargando combos…
              </p>
            ) : combos.length === 0 ? (
              <EmptyState
                title="Todavía no hay combos"
                description="Armá el primero con nombre, precio y los ítems que lo componen."
              />
            ) : (
              <ul className="divide-y divide-white/10 border border-white/10 bg-[var(--color-panel)]">
                {combos.map((combo) => (
                  <li key={combo.id} className="px-3 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-[14px] font-semibold text-white">{combo.titulo}</p>
                        <p className="mt-0.5 text-[11px] uppercase tracking-[0.12em] text-white/45">
                          {categoryName.get(combo.categoria as MenuCategoryId) ?? combo.categoria}
                          {combo.disponible ? "" : " · oculto"}
                        </p>
                      </div>
                      <span className="shrink-0 text-[13px] font-semibold tabular-nums text-[var(--color-orange)]">
                        {formatPrice(Number(combo.precio))}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[12px] leading-snug text-white/60">
                      {(combo.combo_componentes ?? [])
                        .map((part) => `${part.cantidad}× ${titleById.get(part.item_id) ?? part.item_id}`)
                        .join(" · ") || "Sin componentes"}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      }
    />
  );
}
