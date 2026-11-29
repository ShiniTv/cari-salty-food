import { useEffect, useId, useRef, useState } from "react";
import { CATEGORIES, type MenuCategoryId, type MenuItem } from "../../data/menu";
import type { ModifierGroup } from "../../lib/modificadores";
import { ModificadoresEditor } from "./ModificadoresEditor";
import { inputClass, labelClass, Toggle, Spinner } from "./ui";

export type EditableItem = {
  id: string;
  title: string;
  description: string;
  price: number;
  category: MenuCategoryId;
  disponible: boolean;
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
    destacado: !!item.destacado,
    nuevo: !!item.nuevo,
    modificadores: item.modificadores ? structuredClone(item.modificadores) : [],
  };
}

export function ItemEditModal({
  item,
  onClose,
  onSave,
}: {
  item: EditableItem;
  onClose: () => void;
  onSave: (item: EditableItem) => Promise<void>;
}) {
  const [draft, setDraft] = useState<EditableItem>(item);
  const [busy, setBusy] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const set = <K extends keyof EditableItem>(k: K, v: EditableItem[K]) => setDraft((d) => ({ ...d, [k]: v }));

  useEffect(() => {
    closeBtnRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab" && dialogRef.current) {
        const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        );
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-end" role="presentation">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative flex h-svh w-full flex-col overflow-hidden border-t border-white/10 bg-[var(--color-panel)] shadow-2xl sm:h-svh sm:max-w-lg sm:border-l sm:border-t-0"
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
            className="inline-flex h-9 w-9 items-center justify-center text-white/50 transition hover:text-white"
          >
            ✕
          </button>
        </div>

        <form
          className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5 pb-8"
          onSubmit={async (e) => {
            e.preventDefault();
            const price = Number(draft.price);
            if (!draft.title.trim() || !Number.isFinite(price) || price < 0) return;
            setBusy(true);
            try {
              await onSave({ ...draft, price, title: draft.title.trim() });
            } finally {
              setBusy(false);
            }
          }}
        >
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
              <select
                className={`${inputClass} mt-1.5`}
                value={draft.category}
                onChange={(e) => set("category", e.target.value as MenuCategoryId)}
              >
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </label>
          </div>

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

          <div className="sticky bottom-0 -mt-2 flex justify-end gap-2 border-t border-white/10 bg-[var(--color-panel)] px-6 py-4">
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
