import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AddToCartButton } from "../cart/AddToCartButton";
import { formatPrice, type MenuItem } from "../../data/menu";
import { resolveMediaSrc } from "../../lib/img";
import { isCleanInstallation } from "../../lib/installation";
import { parseModifierGroups, type ModifierGroup } from "../../lib/modificadores";
import { useModalLock } from "../../lib/useModalLock";
import { CariIcon } from "../ui/CariIcon";
import { GlobalSearchSkeleton } from "../ui/Skeletons";

type CatalogItem = {
  id: string;
  title: string;
  price: number;
  disponible: boolean;
  image: string | null;
  category?: string;
  description?: string;
  modificadores?: ModifierGroup[];
};

function toMenuItem(row: CatalogItem): MenuItem {
  return {
    id: row.id,
    title: row.title,
    price: row.price,
    description: row.description ?? "",
    image: row.image || undefined,
    category: (row.category || "extras") as MenuItem["category"],
    disponible: row.disponible,
    orden: 0,
    destacado: false,
    nuevo: false,
    modificadores: parseModifierGroups(row.modificadores),
  };
}

export function GlobalSearch() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const loadCatalog = useCallback(async (force = false) => {
    if (loaded && !force) return;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/catalog");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.ok && Array.isArray(data.items)) {
        setItems(data.items);
        setLoaded(true);
      } else {
        throw new Error("Respuesta inválida del catálogo");
      }
    } catch {
      setLoadError("No pudimos cargar el menú. Revisá tu conexión e intentá de nuevo.");
    } finally {
      setLoading(false);
    }
  }, [loaded]);

  const openSearch = useCallback(() => {
    void loadCatalog();
    setOpen(true);
    setQ("");
  }, [loadCatalog]);

  const closeSearch = useCallback(() => {
    setOpen(false);
    setQ("");
  }, []);

  const { keyboardInset } = useModalLock({
    open,
    containerRef: panelRef,
    onClose: closeSearch,
    autoFocus: false,
    trackKeyboard: true,
  });

  useEffect(() => {
    const onOpen = () => openSearch();
    const onPageLoad = () => setOpen(false);
    window.addEventListener("cari:search-open", onOpen);
    document.addEventListener("astro:page-load", onPageLoad);
    return () => {
      window.removeEventListener("cari:search-open", onOpen);
      document.removeEventListener("astro:page-load", onPageLoad);
    };
  }, [openSearch]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing =
        t &&
        (t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.tagName === "SELECT" ||
          t.isContentEditable);

      if (typing && !(open && t === inputRef.current)) return;

      if (e.key === "/" || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k")) {
        e.preventDefault();
        if (open) {
          inputRef.current?.focus();
          inputRef.current?.select();
        } else {
          openSearch();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, openSearch]);

  useEffect(() => {
    if (!open) return;
    const id = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(id);
  }, [open]);

  const results = useMemo(() => {
    const query = q.trim().toLowerCase();
    const pool = items.filter((i) => i.disponible !== false);
    if (!query) return pool.slice(0, 8);
    return pool.filter(
      (i) =>
        i.title.toLowerCase().includes(query) ||
        (i.description ?? "").toLowerCase().includes(query),
    );
  }, [q, items]);

  if (!open) return null;

  return (
    <div
      className="cari-search-overlay fixed inset-0 z-[80] flex items-start justify-center bg-black/55 px-4 pt-[calc(var(--header-h)+0.75rem+env(safe-area-inset-top))] backdrop-blur-md sm:pt-[calc(var(--header-h)+2rem)]"
      style={keyboardInset > 0 ? { paddingBottom: keyboardInset + 12 } : undefined}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeSearch();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Buscar en el menú"
        className="cari-frost flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-[var(--radius-lg)] ring-1 ring-white/10"
      >
        <div className="flex items-center gap-2 border-b border-white/10 px-4 py-2.5 focus-within:ring-2 focus-within:ring-inset focus-within:ring-[var(--color-orange)]">
          <CariIcon name="search" size={18} className="shrink-0 text-white/45" />
          <input
            ref={inputRef}
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={isCleanInstallation() ? "Buscá en el menú…" : "Buscá burgers, bebidas, extras…"}
            aria-label="Buscar productos"
            className="min-w-0 flex-1 bg-transparent py-1 text-[16px] text-white placeholder:text-white/40 focus:outline-none"
          />
          <button
            type="button"
            onClick={closeSearch}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-chip)] text-white/55 transition hover:bg-white/8 hover:text-white active:scale-[0.97] sm:h-8 sm:w-8"
            aria-label="Cerrar búsqueda"
          >
            <CariIcon name="x" size={16} />
          </button>
        </div>

        <div className="cari-scroll-ghost max-h-[min(60dvh,28rem)] overflow-y-auto overscroll-contain px-2 py-2" data-lenis-prevent>
          {loading && !loaded ? (
            <GlobalSearchSkeleton />
          ) : loadError && !loaded ? (
            <div className="px-4 py-10 text-center" role="alert">
              <p className="font-display text-base uppercase text-white/85">Error de conexión</p>
              <p className="mt-2 text-[14px] text-white/55">{loadError}</p>
              <button
                type="button"
                onClick={() => void loadCatalog(true)}
                className="mt-5 inline-flex min-h-11 items-center justify-center bg-[var(--color-orange)] px-5 text-[14px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)]"
              >
                Reintentar
              </button>
            </div>
          ) : results.length === 0 ? (
            <div className="px-4 py-10 text-center" role="status">
              <p className="font-display text-lg uppercase text-white/80">Sin resultados</p>
              <p className="mt-2 text-[14px] text-white/55">
                {q.trim()
                  ? `No encontramos «${q.trim()}». Probá otro ingrediente.`
                  : "No hay productos disponibles ahora."}
              </p>
              <a
                href="/menu"
                onClick={closeSearch}
                className="mt-5 inline-flex min-h-11 items-center text-[14px] font-medium text-[var(--color-orange)] transition hover:text-[var(--color-orange-soft)]"
              >
                Ver menú completo
              </a>
            </div>
          ) : (
            <ul className="divide-y divide-white/[0.06]">
              {results.map((row) => {
                const img = resolveMediaSrc(row.image);
                const item = toMenuItem(row);
                return (
                  <li key={row.id} className="flex items-center gap-3 px-2 py-2.5">
                    {img ? (
                      <img
                        src={img}
                        alt=""
                        width={48}
                        height={48}
                        loading="lazy"
                        decoding="async"
                        className="h-12 w-12 shrink-0 rounded-[var(--radius-sm)] object-cover bg-white/5 ring-1 ring-white/10"
                      />
                    ) : (
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-white/5 text-white/30 ring-1 ring-white/10">
                        <CariIcon name="bag" size={18} />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-medium text-white">{row.title}</p>
                      <p className="mt-0.5 text-[12px] tabular-nums text-white/55">{formatPrice(row.price)}</p>
                    </div>
                    <AddToCartButton item={item} compact tone="orange" />
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-white/10 px-4 py-2.5 text-[11px] text-white/50">
          <span>
            <kbd className="rounded border border-white/15 px-1.5 py-0.5 font-mono text-[10px]">/</kbd>
            {" "}o{" "}
            <kbd className="rounded border border-white/15 px-1.5 py-0.5 font-mono text-[10px]">⌘K</kbd>
            {" "}para buscar
          </span>
          <a
            href="/menu"
            onClick={closeSearch}
            className="font-medium text-white/70 transition hover:text-[var(--color-orange)]"
          >
            Menú completo
          </a>
        </div>
      </div>
    </div>
  );
}
