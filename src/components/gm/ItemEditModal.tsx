import { isCleanInstallation } from "../../lib/installation";
import { useId, useRef, useState } from "react";
import { CATEGORIES, type MenuCategory, type MenuCategoryId, type MenuItem } from "../../data/menu";
import type { ModifierGroup } from "../../lib/modificadores";
import { useModalLock } from "../../lib/useModalLock";
import { ModificadoresEditor } from "./ModificadoresEditor";
import { inputClass, labelClass, Toggle, Spinner } from "./ui";
import { MenuSelect } from "./MenuSelect";

export type EditableItem = {
  id: string;
  title: string;
  description: string;
  price: number;
  category: MenuCategoryId;
  disponible: boolean;
  stock: number | null;
  destacado: boolean;
  nuevo: boolean;
  modificadores: ModifierGroup[];
};

export function toEditable(item: MenuItem): EditableItem {
  return {
    id: item.id,
    title: item.title,
    description: item.description,
    price: item.price,
    category: item.category,
    disponible: item.disponible !== false,
    stock: typeof item.stock === "number" ? item.stock : null,
    destacado: !!item.destacado,
    nuevo: !!item.nuevo,
    modificadores: item.modificadores ? structuredClone(item.modificadores) : [],
  };
}

export function ItemEditModal({
  item,
  categories = isCleanInstallation() ? [] : CATEGORIES,
  onClose,
  onSave,
}: {
  item: EditableItem;
  categories?: MenuCategory[];
  onClose: () => void;
  onSave: (item: EditableItem) => Promise<void>;
}) {
  const [draft, setDraft] = useState<EditableItem>(item);
  const [busy, setBusy] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const set = <K extends keyof EditableItem>(k: K, v: EditableItem[K]) => setDraft((d) => ({ ...d, [k]: v }));

  useModalLock({
    open: true,
    containerRef: dialogRef,
    onClose,
  });

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-end" role="presentation">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative flex h-dvh w-full flex-col overflow-hidden border-t border-white/10 bg-[var(--color-panel)] shadow-2xl sm:h-svh sm:max-w-lg sm:border-l sm:border-t-0"
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-white/10 px-6 py-5">
          <div>
            <h3 id={titleId} className="font-display text-lg uppercase tracking-tight text-white">
              Editar ítem
            </h3>
            <p className="mt-1 text-xs text-white/40">{item.id}</p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Cerrar edición"
            className="inline-flex h-11 w-11 items-center justify-center text-white/55 transition hover:text-white sm:h-9 sm:w-9"
          >
            ✕
          </button>
        </div>

        <form
          className="cari-scroll-ghost min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-6 py-5 pb-8"
          onSubmit={async (e) => {
            e.preventDefault();
            const price = Number(draft.price);
            if (!draft.title.trim()) {
              setValidationError("El título del plato es obligatorio.");
              return;
            }
            if (!Number.isFinite(price) || price < 0) {
              setValidationError("Ingresá un precio válido mayor o igual a 0.");
              return;
            }
            setValidationError(null);
            setBusy(true);
            try {
              await onSave({ ...draft, price, title: draft.title.trim() });
            } finally {
              setBusy(false);
            }
          }}
        >
          {validationError && (
            <p className="border border-red-400/40 bg-red-500/10 px-3 py-2 text-[13px] text-red-200" role="alert">
              {validationError}
            </p>
          )}
          <label className="block">
            <span className={labelClass}>Título</span>
            <input required className={`${inputClass} mt-1.5`} value={draft.title} onChange={(e) => set("title", e.target.value)} />
          </label>

          <label className="block">
            <span className={labelClass}>Descripción</span>
            <textarea rows={3} className={`${inputClass} mt-1.5`} value={draft.description} onChange={(e) => set("description", e.target.value)} />
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className={labelClass}>Precio ($)</span>
              <input
                type="number"
                step="0.1"
                min="0"
                required
                className={`${inputClass} mt-1.5`}
                value={draft.price}
                onChange={(e) => set("price", Number(e.target.value))}
              />
            </label>
            <label className="block">
              <span className={labelClass}>Categoría</span>
              <MenuSelect
                className="mt-1.5"
                label="Categoría"
                value={draft.category}
                onChange={(next) => set("category", next as MenuCategoryId)}
                options={categories.map((c) => ({ value: c.id, label: c.nombre }))}
              />
            </label>
          </div>

          <label className="block">
            <span className={labelClass}>Stock</span>
            <input
              className={`${inputClass} mt-1.5`}
              inputMode="numeric"
              value={draft.stock ?? ""}
              placeholder="Sin control"
              onChange={(e) => {
                const raw = e.target.value.trim();
                if (!raw) set("stock", null);
                else if (/^\d+$/.test(raw)) set("stock", Number(raw));
              }}
            />
            <span className="mt-1 block text-[11px] text-white/50">Vacío deja el ítem sin control de stock.</span>
          </label>

          <div className="grid gap-4 sm:grid-cols-3">
            <label className="flex items-center justify-between gap-3 border border-white/10 bg-black/30 px-3.5 py-3">
              <span className="text-sm text-white/70">Disponible</span>
              <Toggle checked={draft.disponible} label="Disponible" onChange={() => set("disponible", !draft.disponible)} />
            </label>
            <label className="flex items-center justify-between gap-3 border border-white/10 bg-black/30 px-3.5 py-3">
              <span className="text-sm text-white/70">Destacado</span>
              <Toggle checked={draft.destacado} label="Destacado" onChange={() => set("destacado", !draft.destacado)} />
            </label>
            <label className="flex items-center justify-between gap-3 border border-white/10 bg-black/30 px-3.5 py-3">
              <span className="text-sm text-white/70">Nuevo</span>
              <Toggle checked={draft.nuevo} label="Nuevo" onChange={() => set("nuevo", !draft.nuevo)} />
            </label>
          </div>

          <ModificadoresEditor
            value={draft.modificadores}
            onChange={(next) => set("modificadores", next)}
          />

          <div className="sticky bottom-0 -mx-6 -mb-6 flex justify-end gap-2 border-t border-white/10 bg-[var(--color-panel)] px-6 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-11 items-center justify-center border border-white/15 bg-white/[0.04] px-4 text-sm font-medium text-white/80 transition hover:bg-white/10"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex h-11 min-w-[8rem] items-center justify-center gap-2 bg-[var(--color-orange)] px-5 text-sm font-semibold text-black shadow-[var(--shadow-cta)] transition hover:bg-[var(--color-orange-soft)] disabled:opacity-60"
            >
              {busy && <Spinner />}
              Guardar
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
