import { useEffect, useMemo, useRef, useState } from "react";
import { formatPrice, type MenuCategory, type MenuItem } from "../../data/menu";
import { useModalLock } from "../../lib/useModalLock";
import { TAB_ITEMS, type Tab } from "./tabs";
import { tabActiva } from "../../lib/modulos";
import { modulosCliente } from "../../lib/useModulos";
import { Icon } from "./ui";

export type PaletteAction =
  | { kind: "item"; item: MenuItem }
  | { kind: "category"; category: string }
  | { kind: "promo"; promoId: string }
  | { kind: "pedido"; codigo: string }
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
  categories,
  promoTitles,
  open,
  onClose,
  onAction,
  lookupPedido,
}: {
  items: MenuItem[];
  categories: MenuCategory[];
  promoTitles: { id: string; titulo: string }[];
  open: boolean;
  onClose: () => void;
  onAction: (a: PaletteAction) => void;
  lookupPedido?: (codigo: string) => Promise<{ codigo: string; nombre: string | null } | null>;
}) {
  const [q, setQ] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const [pedidoHit, setPedidoHit] = useState<{ codigo: string; nombre: string | null } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listId = "gm-palette-list";

  useModalLock({ open, containerRef: panelRef, onClose, autoFocus: false });

  useEffect(() => {
    if (open) {
      setQ("");
      setActiveIdx(0);
      setPedidoHit(null);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  useEffect(() => {
    const raw = q.trim().toUpperCase();
    if (!lookupPedido || raw.length < 4) {
      setPedidoHit(null);
      return;
    }
    let alive = true;
    const timer = window.setTimeout(() => {
      void lookupPedido(raw).then((hit) => {
        if (alive) setPedidoHit(hit);
      });
    }, 180);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [q, lookupPedido]);

  const flat = useMemo<FlatEntry[]>(() => {
    const query = q.trim().toLowerCase();
    const match = (s: string) => !query || s.toLowerCase().includes(query);
    const entries: FlatEntry[] = [];

    for (const t of TAB_ITEMS.filter((x) => tabActiva(modulosCliente(), x.id) && (match(x.label) || match(x.description)))) {
      entries.push({
        key: `tab:${t.id}`,
        group: "Secciones",
        label: t.label,
        badge: t.short,
        action: { kind: "tab", tab: t.id },
      });
    }
    if (pedidoHit) {
      entries.push({
        key: `pedido:${pedidoHit.codigo}`,
        group: "Pedidos",
        label: pedidoHit.codigo,
        sublabel: pedidoHit.nombre || "Abrir en Pedidos",
        action: { kind: "pedido", codigo: pedidoHit.codigo },
      });
    }
    for (const c of categories.filter((x) => match(x.nombre)).slice(0, 6)) {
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
        sublabel: categories.find((c) => c.id === i.category)?.nombre || i.category,
        badge: formatPrice(i.price),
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
  }, [q, items, categories, promoTitles, pedidoHit]);

  useEffect(() => {
    setActiveIdx(0);
  }, [q, pedidoHit]);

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
  const activeId = flat[activeIdx] ? `gm-palette-${flat[activeIdx].key}` : undefined;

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
          <Icon name="search" className="h-4 w-4 text-white/55" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onInputKeyDown}
            placeholder="Buscá secciones, pedidos, ítems o promos…"
            aria-label="Buscar en el panel"
            aria-controls={listId}
            aria-activedescendant={activeId}
            role="combobox"
            aria-expanded="true"
            aria-autocomplete="list"
            className="min-w-0 flex-1 bg-transparent py-3.5 text-base text-white placeholder:text-white/55 focus:outline-none sm:py-4 sm:text-[15px]"
          />
          <kbd className="hidden rounded border border-white/15 bg-white/[0.04] px-1.5 py-0.5 text-[10px] text-white/55 sm:block">
            esc
          </kbd>
        </div>

        <div
          id={listId}
          role="listbox"
          aria-label="Resultados"
          className="cari-scroll-ghost max-h-[55dvh] overflow-y-auto overscroll-contain py-2"
        >
          {flat.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-white/55">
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
                    <p className="px-4 pt-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/55">
                      {entry.group}
                    </p>
                  )}
                  <button
                    type="button"
                    id={`gm-palette-${entry.key}`}
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => trigger(entry)}
                    className={`flex min-h-11 w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition ${
                      isSelected ? "bg-white/[0.08] text-white" : "text-white/80 hover:bg-white/[0.06]"
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[14px] font-medium">{entry.label}</span>
                      {entry.sublabel && (
                        <span className="block truncate text-[11px] text-white/55">{entry.sublabel}</span>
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
