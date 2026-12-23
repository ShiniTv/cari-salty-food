import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { MenuItem } from "../../data/menu";
import { formatPrice } from "../../data/menu";
import {
  modifiersKey,
  validateAndPriceModifiers,
  type ModifierGroup,
  type SelectedModifier,
} from "../../lib/modificadores";
import { useModalLock } from "../../lib/useModalLock";
import { CariIcon } from "../ui/CariIcon";

type ModifierModalItem = Pick<MenuItem, "id" | "title" | "price" | "modificadores"> & {
  image?: string | null;
  description?: string;
};

type ModifierModalInitial = {
  modificadores?: SelectedModifier[];
  notes?: string;
  qty?: number;
};

type Props = {
  item: ModifierModalItem;
  open: boolean;
  initial?: ModifierModalInitial | null;
  mode?: "add" | "edit";
  onClose: () => void;
  onConfirm: (result: {
    qty: number;
    unitPrice: number;
    modificadores: SelectedModifier[];
    modificadoresLabels: string[];
    notes?: string;
  }) => void;
};

export function ModifierModal({ item, open, initial, mode = "add", onClose, onConfirm }: Props) {
  const groups: ModifierGroup[] = useMemo(() => item.modificadores ?? [], [item.modificadores]);
  const [selected, setSelected] = useState<Record<string, string[]>>({});
  const [notes, setNotes] = useState("");
  const [qty, setQty] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const initialRef = useRef(initial);
  initialRef.current = initial;
  const initialKey = initial
    ? `${initial.qty ?? ""}|${initial.notes ?? ""}|${modifiersKey(initial.modificadores)}`
    : "";

  const { keyboardInset } = useModalLock({
    open,
    containerRef: dialogRef,
    onClose,
    trackKeyboard: true,
  });

  useEffect(() => {
    if (!open) return;
    const seed = initialRef.current;
    const next: Record<string, string[]> = {};
    for (const sel of seed?.modificadores ?? []) {
      const group = groups.find((g) => g.id === sel.groupId);
      if (!group) continue;
      const option = group.opciones.find((o) => o.id === sel.optionId && o.disponible !== false);
      if (!option) continue;
      const current = next[group.id] ?? [];
      if (current.includes(option.id) || current.length >= group.max) continue;
      next[group.id] = [...current, option.id];
    }
    // Pre-select first available option for required single-choice groups
    for (const g of groups) {
      if (g.requerido && g.max === 1 && !(next[g.id]?.length)) {
        const first = g.opciones.find((o) => o.disponible !== false);
        if (first) next[g.id] = [first.id];
      }
    }
    setSelected(next);
    setNotes((seed?.notes || "").slice(0, 200));
    setQty(Math.min(50, Math.max(1, seed?.qty ?? 1)));
    setError(null);
  }, [open, groups, initialKey]);

  const flatSelected = useMemo<SelectedModifier[]>(() => {
    const out: SelectedModifier[] = [];
    for (const [groupId, optionIds] of Object.entries(selected)) {
      for (const optionId of optionIds) {
        out.push({ groupId, optionId });
      }
    }
    return out;
  }, [selected]);

  const validation = useMemo(
    () => validateAndPriceModifiers(groups, flatSelected),
    [groups, flatSelected],
  );

  // Live extra calculation even while another required group hasn't been picked yet.
  const extraUsd = useMemo(() => {
    if (validation.ok) return validation.extraUsd;
    let sum = 0;
    for (const g of groups) {
      const ids = selected[g.id] ?? [];
      for (const id of ids) {
        const opt = g.opciones.find((o) => o.id === id && o.disponible !== false);
        if (opt && opt.precio > 0) sum += opt.precio;
      }
    }
    return Math.round(sum * 100) / 100;
  }, [validation, groups, selected]);

  const unitPrice = Math.round((item.price + extraUsd) * 100) / 100;
  const lineTotal = Math.round(unitPrice * qty * 100) / 100;

  if (!open || typeof document === "undefined") return null;

  function toggleOption(group: ModifierGroup, optionId: string) {
    setError(null);
    setSelected((prev) => {
      const current = prev[group.id] ?? [];
      const exists = current.includes(optionId);
      if (group.max === 1) {
        if (exists && !group.requerido) {
          return { ...prev, [group.id]: [] };
        }
        return { ...prev, [group.id]: [optionId] };
      }
      if (exists) {
        return { ...prev, [group.id]: current.filter((id) => id !== optionId) };
      }
      if (current.length >= group.max) {
        return prev;
      }
      return { ...prev, [group.id]: [...current, optionId] };
    });
  }

  function handleConfirm() {
    if (!validation.ok) {
      setError(validation.error);
      return;
    }
    onConfirm({
      qty,
      unitPrice,
      modificadores: validation.normalized,
      modificadoresLabels: validation.labels,
      notes: notes.trim() || undefined,
    });
    onClose();
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center bg-black/80 backdrop-blur-sm sm:items-center sm:p-4"
      style={keyboardInset > 0 ? { paddingBottom: keyboardInset } : undefined}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={mode === "edit" ? `Editar ${item.title}` : `Personalizar ${item.title}`}
        className="flex max-h-[90dvh] w-full max-w-lg flex-col border border-white/15 bg-[#121212] text-white shadow-2xl focus:outline-none"
        style={keyboardInset > 0 ? { maxHeight: `calc(100dvh - ${keyboardInset + 16}px)` } : undefined}
      >
        {/* Header */}
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-white/10 px-4 py-3.5">
          <div className="min-w-0">
            <h3 className="font-display text-[19px] uppercase leading-tight tracking-tight text-white">
              {item.title}
            </h3>
            <p className="mt-0.5 text-[12px] text-white/60">
              Base {formatPrice(item.price)}
              {item.description ? ` · ${item.description}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar personalización"
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center border border-white/15 text-white/75 transition hover:border-white/35 hover:text-white sm:min-h-9 sm:min-w-9"
          >
            <CariIcon name="x" size={16} />
          </button>
        </header>

        {/* Groups */}
        <div
          className="cari-scroll-ghost min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4"
          data-lenis-prevent
        >
          {groups.map((group) => {
            const chosen = selected[group.id] ?? [];
            const isRadio = group.max === 1;
            return (
              <section key={group.id} className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-[13px] font-semibold uppercase tracking-wider text-white">
                    {group.nombre}
                  </h4>
                  <span
                    className={`px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                      group.requerido
                        ? "border border-[var(--color-orange)]/40 bg-[var(--color-orange)]/15 text-[var(--color-orange)]"
                        : "border border-white/15 bg-white/[0.04] text-white/60"
                    }`}
                  >
                    {group.requerido
                      ? isRadio
                        ? "Obligatorio · elige 1"
                        : `Obligatorio · máx ${group.max}`
                      : isRadio
                        ? "Opcional · elige 1"
                        : `Opcional · máx ${group.max}`}
                  </span>
                </div>

                <div className="divide-y divide-white/[0.06] border border-white/10">
                  {group.opciones.map((opt) => {
                    const checked = chosen.includes(opt.id);
                    const disabled =
                      opt.disponible === false || (!checked && !isRadio && chosen.length >= group.max);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => toggleOption(group, opt.id)}
                        className={`flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-[14px] transition sm:text-[13px] ${
                          checked
                            ? "bg-[var(--color-orange)]/15 text-white"
                            : "bg-white/[0.02] text-white/85 hover:bg-white/[0.05]"
                        } disabled:opacity-40`}
                      >
                        <span className="flex items-center gap-2.5">
                          <span
                            className={`flex h-4 w-4 shrink-0 items-center justify-center border ${
                              isRadio ? "rounded-full" : ""
                            } ${
                              checked
                                ? "border-[var(--color-orange)] bg-[var(--color-orange)] text-black"
                                : "border-white/30"
                            }`}
                          >
                            {checked && <CariIcon name="check" size={11} />}
                          </span>
                          <span>
                            {opt.nombre}
                            {opt.disponible === false && (
                              <span className="ml-1.5 text-[11px] text-white/45">(Agotado)</span>
                            )}
                          </span>
                        </span>
                        <span className="shrink-0 tabular-nums text-[12px] text-white/65">
                          {opt.precio > 0 ? `+${formatPrice(opt.precio)}` : "Incluido"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}

          <label className="block pt-1">
            <span className="text-[11px] font-medium uppercase tracking-wider text-white/60">
              Nota para cocina (opcional)
            </span>
            <input
              type="text"
              maxLength={200}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej: Sin cebolla, salsa aparte…"
              className="mt-1.5 w-full border border-white/15 bg-black/50 px-3 py-2.5 text-base text-white placeholder:text-white/35 focus:border-[var(--color-orange)] focus:outline-none sm:py-2 sm:text-[13px]"
            />
          </label>

          {error && (
            <p className="border border-red-400/40 bg-red-500/10 px-3 py-2 text-[12px] text-red-200" role="alert">
              {error}
            </p>
          )}
        </div>

        {/* Footer */}
        <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-white/10 bg-[#0d0d0d] px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="inline-flex h-11 items-center border border-white/15 bg-black/40">
            <button
              type="button"
              aria-label="Restar cantidad"
              onClick={() => setQty((q) => Math.max(1, q - 1))}
              className="flex h-full w-11 items-center justify-center text-white/75 hover:text-white sm:w-10"
            >
              <CariIcon name="minus" size={14} />
            </button>
            <span className="min-w-7 text-center text-[14px] font-bold tabular-nums text-white">
              {qty}
            </span>
            <button
              type="button"
              aria-label="Sumar cantidad"
              onClick={() => setQty((q) => Math.min(50, q + 1))}
              className="flex h-full w-11 items-center justify-center text-white/75 hover:text-white sm:w-10"
            >
              <CariIcon name="plus" size={14} />
            </button>
          </div>

          <button
            type="button"
            onClick={handleConfirm}
            className="flex min-h-11 flex-1 items-center justify-center gap-2 bg-[var(--color-orange)] px-4 text-[14px] font-bold text-black transition hover:bg-[var(--color-orange-soft)] active:scale-[0.99]"
          >
            {mode === "edit" ? "Guardar" : "Agregar"} · {formatPrice(lineTotal)}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
