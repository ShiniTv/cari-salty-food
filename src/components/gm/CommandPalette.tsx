import { useEffect, useMemo, useRef, useState } from "react";
import type { MenuItem } from "../../data/menu";
import { CATEGORIES } from "../../data/menu";
import { useModalLock } from "../../lib/useModalLock";
import { TAB_ITEMS, type Tab } from "./tabs";
import { Icon } from "./ui";

export type PaletteAction =
  | { kind: "item"; item: MenuItem }
  | { kind: "category"; category: string }
  | { kind: "promo"; promoId: string }
  | { kind: "tab"; tab: Tab };

type FlatEntry = {
  key: string;
  group: string;
  label: string;
  sublabel?: string;
  badge?: string;
  action: PaletteAction;
};

export function CommandPalette({
  items,
  promoTitles,
  open,
  onClose,
  onAction,
}: {
  items: MenuItem[];
  promoTitles: { id: string; titulo: string }[];
  open: boolean;
  onClose: () => void;
  onAction: (a: PaletteAction) => void;
}) {
  const [q, setQ] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useModalLock({ open, containerRef: panelRef, onClose, autoFocus: false });

  useEffect(() => {
    if (open) {
      setQ("");
      setActiveIdx(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const flat = useMemo<FlatEntry[]>(() => {
    const query = q.trim().toLowerCase();
    const match = (s: string) => !query || s.toLowerCase().includes(query);
    const entries: FlatEntry[] = [];

    for (const t of TAB_ITEMS.filter((x) => match(x.label)).slice(0, 6)) {
      entries.push({
        key: `tab:${t.id}`,
        group: "Secciones",
        label: t.label,
        badge: t.short,
        action: { kind: "tab", tab: t.id },
      });
    }
    for (const c of CATEGORIES.filter((x) => match(x.nombre)).slice(0, 6)) {
      entries.push({
        key: `cat:${c.id}`,
        group: "Categorías",
        label: c.nombre,
        action: { kind: "category", category: c.id },
      });
    }
    for (const i of items.filter((x) => match(x.title) || match(x.description)).slice(0, 8)) {
      entries.push({
        key: `item:${i.id}`,
        group: "Ítems",
        label: i.title,
        sublabel: CATEGORIES.find((c) => c.id === i.category)?.nombre || i.category,
        badge: `$${i.price}`,
        action: { kind: "item", item: i },
      });
    }
    for (const p of promoTitles.filter((x) => match(x.titulo)).slice(0, 6)) {
      entries.push({
        key: `promo:${p.id}`,
        group: "Promos",
        label: p.titulo,
        action: { kind: "promo", promoId: p.id },
      });
    }
    return entries;
  }, [q, items, promoTitles]);

  useEffect(() => {
    setActiveIdx(0);
  }, [q]);

  if (!open) return null;

  function trigger(entry: FlatEntry) {
    onAction(entry.action);
    onClose();
  }

  function onInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!flat.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((i) => (i + 1) % flat.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => (i - 1 + flat.length) % flat.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = flat[activeIdx] ?? flat[0];
      if (target) trigger(target);
    }
  }

  let lastGroup = "";

  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center pt-[10vh] sm:pt-[12vh]">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Búsqueda rápida del panel"
        className="relative w-[min(34rem,calc(100vw-2rem))] overflow-hidden border border-white/10 bg-[var(--color-panel)] shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-white/10 px-4">
          <Icon name="search" className="h-4 w-4 text-white/40" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onInputKeyDown}
            placeholder="Buscá ítems, promos o categorías…"
            aria-label="Buscar en el panel"
            className="min-w-0 flex-1 bg-transparent py-3.5 text-base text-white placeholder:text-white/35 focus:outline-none sm:py-4 sm:text-[15px]"
          />
          <kbd className="hidden rounded border border-white/15 bg-white/[0.04] px-1.5 py-0.5 text-[10px] text-white/45 sm:block">
            esc
          </kbd>
        </div>

        <div className="max-h-[55dvh] overflow-y-auto overscroll-contain py-2">
          {flat.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-white/50">
              Sin resultados para «{q.trim() || "…"}»
            </p>
          ) : (
            flat.map((entry, idx) => {
              const showHeader = entry.group !== lastGroup;
              lastGroup = entry.group;
              const isSelected = idx === activeIdx;
              return (
                <div key={entry.key}>
                  {showHeader && (
                    <p className="px-4 pt-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/45">
                      {entry.group}
                    </p>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => trigger(entry)}
                    className={`flex min-h-11 w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition ${
                      isSelected ? "bg-white/[0.08] text-white" : "text-white/80 hover:bg-white/[0.06]"
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[14px] font-medium">{entry.label}</span>
                      {entry.sublabel && (
                        <span className="block truncate text-[11px] text-white/45">{entry.sublabel}</span>
                      )}
                    </span>
                    {entry.badge && (
                      <span className="shrink-0 text-[12px] font-semibold text-[var(--color-orange)]">
                        {entry.badge}
                      </span>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
