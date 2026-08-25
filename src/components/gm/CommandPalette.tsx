import { useEffect, useMemo, useRef, useState } from "react";
import type { MenuItem } from "../../data/menu";
import { CATEGORIES } from "../../data/menu";
import { TAB_ITEMS, type Tab } from "./GmSidebar";
import { Icon } from "./ui";

export type PaletteAction =
  | { kind: "item"; item: MenuItem }
  | { kind: "category"; category: string }
  | { kind: "promo"; promoId: string }
  | { kind: "tab"; tab: Tab };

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
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQ("");
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const results = useMemo(() => {
    const query = q.trim().toLowerCase();
    const match = (s: string) => !query || s.toLowerCase().includes(query);
    return {
      items: items.filter((i) => match(i.title) || match(i.description)).slice(0, 8),
      categories: CATEGORIES.filter((c) => match(c.nombre)).slice(0, 6),
      promos: promoTitles.filter((p) => match(p.titulo)).slice(0, 6),
      tabs: TAB_ITEMS.filter((t) => match(t.label)).slice(0, 6),
    };
  }, [q, items, promoTitles]);

  if (!open) return null;

  const group = (title: string) => (
    <p className="px-4 pt-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/35">{title}</p>
  );

  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center pt-[12vh]" role="dialog" aria-modal="true" aria-label="Búsqueda rápida del panel">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-[min(34rem,calc(100vw-2rem))] overflow-hidden border border-white/10 bg-[var(--color-panel)] shadow-2xl">
        <div className="flex items-center gap-3 border-b border-white/10 px-4">
          <Icon name="search" className="h-4 w-4 text-white/35" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscá ítems, promos o categorías…"
            aria-label="Buscar en el panel"
            className="min-w-0 flex-1 bg-transparent py-4 text-[15px] text-white placeholder:text-white/30 focus:outline-none"
          />
          <kbd className="hidden rounded border border-white/15 bg-white/[0.04] px-1.5 py-0.5 text-[10px] text-white/40 sm:block">
            esc
          </kbd>
        </div>

        <div className="max-h-[55vh] overflow-y-auto py-2">
          {results.items.length === 0 &&
            results.categories.length === 0 &&
            results.promos.length === 0 &&
            results.tabs.length === 0 && (
              <p className="px-4 py-8 text-center text-sm text-white/40">
                Sin resultados para «{q.trim() || "…"}»
              </p>
            )}

          {results.tabs.length > 0 && (
            <>
              {group("Secciones")}
              {results.tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    onAction({ kind: "tab", tab: t.id });
                    onClose();
                  }}
                  className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-[15px] text-white/80 transition hover:bg-white/[0.06] hover:text-white"
                >
                  <span className="truncate">{t.label}</span>
                  <kbd className="shrink-0 text-[10px] uppercase tracking-wider text-white/25">{t.short}</kbd>
                </button>
              ))}
            </>
          )}

          {results.categories.length > 0 && (
            <>
              {group("Categorías")}
              {results.categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    onAction({ kind: "category", category: c.id });
                    onClose();
                  }}
                  className="flex w-full items-center justify-between px-4 py-2.5 text-left text-[14px] text-white/85 transition hover:bg-white/[0.06]"
                >
                  <span className="font-medium">{c.nombre}</span>
                  <Icon name="up" className="h-3.5 w-3.5 rotate-45 text-white/30" />
                </button>
              ))}
            </>
          )}

          {results.items.length > 0 && (
            <>
              {group("Ítems")}
              {results.items.map((i) => (
                <button
                  key={i.id}
                  type="button"
                  onClick={() => {
                    onAction({ kind: "item", item: i });
                    onClose();
                  }}
                  className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition hover:bg-white/[0.06]"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] font-medium text-white">{i.title}</span>
                    <span className="block truncate text-[11px] text-white/35">
                      {CATEGORIES.find((c) => c.id === i.category)?.nombre || i.category}
                    </span>
                  </span>
                  <span className="shrink-0 text-[13px] font-semibold text-[var(--color-orange)]">${i.price}</span>
                </button>
              ))}
            </>
          )}

          {results.promos.length > 0 && (
            <>
              {group("Promos")}
              {results.promos.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    onAction({ kind: "promo", promoId: p.id });
                    onClose();
                  }}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition hover:bg-white/[0.06]"
                >
                  <span className="truncate text-[14px] font-medium text-white">{p.titulo}</span>
                  <Icon name="edit" className="ml-auto h-3.5 w-3.5 text-white/30" />
                </button>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
