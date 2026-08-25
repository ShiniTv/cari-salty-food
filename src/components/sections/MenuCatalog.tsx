import { useEffect, useMemo, useRef, useState } from "react";
import { AddToCartButton } from "../cart/AddToCartButton";
import { formatPrice, type MenuCategory, type MenuItem, type MenuCategoryId } from "../../data/menu";
import { LOCAL_MEDIA } from "../../lib/img";
import { CariIcon } from "../ui/CariIcon";

type Surface = "dark" | "orange" | "white";

/** Flyer columns on desktop — mobile keeps CATEGORIES.orden in a single DOM */
const LEFT_IDS: MenuCategoryId[] = ["burgers", "salchipapas", "hotdogs"];

const CAT_IMG: Record<string, string> = {
  burgers: "/media/burger-bacon.jpg",
  salchipapas: "/media/food-1.jpg",
  hotdogs: "/media/food-4.jpg",
  especial: "/media/food-2.jpg",
  raciones: "/media/food-3.jpg",
  extras: "/media/food-5.jpg",
  bebidas: "/media/food-6.jpg",
};

function resolveImg(raw?: string): string | undefined {
  if (!raw) return undefined;
  const fallback = LOCAL_MEDIA[raw]?.src ?? raw;
  const base = raw.replace(/\.[^.]+$/, "");
  return LOCAL_MEDIA[`${base}.avif`]?.src ?? LOCAL_MEDIA[`${base}.webp`]?.src ?? fallback;
}

function surfaceFor(cat: MenuCategory): Surface {
  if (cat.highlight) return "orange";
  if (cat.id === "hotdogs") return "white";
  return "dark";
}

function colClass(id: MenuCategoryId): string {
  return LEFT_IDS.includes(id) ? "lg:col-start-1" : "lg:col-start-2";
}

/**
 * Flyer-style row: orange title + white price pill + desc.
 * The price/+ control sits in a relative cell so a floating image peek can
 * reveal itself on hover (desktop only) without breaking flyer density.
 */
function MenuRow({ item, catId, surface }: { item: MenuItem; catId: string; surface: Surface }) {
  const title =
    surface === "orange"
      ? "text-white"
      : "text-[var(--color-orange)]";
  const desc =
    surface === "orange" ? "text-white/90" : surface === "white" ? "text-black/75" : "text-white/70";
  const meta =
    surface === "orange"
      ? "text-white/80"
      : surface === "white"
        ? "text-[var(--color-orange)]"
        : "text-[var(--color-orange-soft)]";
  const btnTone = surface === "dark" ? "orange" : surface === "orange" ? "onOrange" : "ink";
  const soldOut = item.disponible === false;
  const peekSrc = resolveImg(item.image || CAT_IMG[catId]);

  return (
    <article
      className={`menu-row group relative grid grid-cols-[1fr_auto] items-start gap-x-2 py-1.5 sm:py-[0.4rem] rounded-[var(--radius-sm)] transition-colors duration-200 ${
        soldOut ? "opacity-55" : ""
      } ${surface === "dark" ? "px-1.5 hover:bg-white/[0.03]" : ""}`}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0">
          <h3 className={`font-display text-[15px] uppercase leading-[1.05] sm:text-[17px] ${title} ${soldOut ? "line-through decoration-white/40" : ""}`}>
            {item.title}
          </h3>
          <span className={`inline-flex shrink-0 items-center rounded-[var(--radius-md)] bg-white px-2.5 py-0.5 text-[11px] font-semibold tabular-nums leading-tight text-black sm:text-xs ${soldOut ? "opacity-70" : ""}`}>
            {formatPrice(item.price)}
          </span>
          {item.nuevo && !soldOut && (
            <span className={`inline-flex items-center rounded-[var(--radius-chip)] bg-[var(--color-orange)]/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--color-orange)] ${meta}`}>
              Nuevo
            </span>
          )}
          {soldOut && (
            <span className={`inline-flex items-center rounded-[var(--radius-chip)] bg-black/40 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${meta}`}>
              Agotado
            </span>
          )}
        </div>
        <p
          className={`mt-0.5 line-clamp-2 max-w-xl text-[11px] leading-snug sm:line-clamp-none sm:text-[12.5px] ${desc}`}
        >
          {item.description}
        </p>
      </div>
      <div className="relative self-center pt-0.5">
        {peekSrc && (
          <span className="menu-peek" aria-hidden="true">
            <img src={peekSrc} alt="" loading="lazy" decoding="async" />
          </span>
        )}
        {soldOut ? (
          <span
            className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-[var(--radius-cta)] border border-white/15 text-white/40"
            aria-label={`${item.title} agotado`}
            title="Agotado"
          >
            −
          </span>
        ) : (
          <AddToCartButton item={item} compact tone={btnTone} />
        )}
      </div>
    </article>
  );
}

function CategoryBlock({ cat, items }: { cat: MenuCategory; items: MenuItem[] }) {
  const list = items
    .filter((i) => i.category === cat.id)
    .sort((a, b) => a.orden - b.orden);
  if (!list.length) return null;

  const surface = surfaceFor(cat);
  const titleParts = cat.nombre.split(" ");

  return (
    <section id={cat.id} data-cat-block={cat.id} className={`scroll-mt-[calc(var(--header-h)+0.75rem)] ${colClass(cat.id)}`}>
      <div className="mb-1.5 flex flex-wrap items-end gap-2 sm:mb-2">
        <h2 className="font-display text-[1.85rem] uppercase leading-none text-white sm:text-[2.35rem] md:text-[2.6rem]">
          {titleParts.map((part, idx) => (
            <span key={part + idx} className={idx > 0 ? "text-[var(--color-orange)]" : undefined}>
              {idx > 0 ? ` ${part}` : part}
            </span>
          ))}
        </h2>
        {cat.id === "burgers" && (
          <span className="mb-0.5 bg-white px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-black">
            Pídela con acompañante
          </span>
        )}
        {cat.id === "raciones" && (
          <span className="mb-0.5 font-script text-sm text-white/85 sm:text-base">
            para compartir con tus panas
          </span>
        )}
      </div>

      {surface === "orange" ? (
        <div className="rounded-[var(--radius-lg)] bg-[var(--color-orange)] px-3 py-2 sm:px-5 sm:py-2.5">
          {list.map((item) => (
            <MenuRow key={item.id} item={item} catId={cat.id} surface="orange" />
          ))}
        </div>
      ) : surface === "white" ? (
        <div className="rounded-[var(--radius-lg)] bg-white px-3 py-2 sm:px-5 sm:py-2.5">
          {list.map((item) => (
            <MenuRow key={item.id} item={item} catId={cat.id} surface="white" />
          ))}
        </div>
      ) : (
        <div className="divide-y divide-white/[0.06]">
          {list.map((item) => (
            <MenuRow key={item.id} item={item} catId={cat.id} surface="dark" />
          ))}
        </div>
      )}
    </section>
  );
}

export function MenuCatalog({
  categories,
  items,
}: {
  categories: MenuCategory[];
  items: MenuItem[];
}) {
  const sorted = useMemo(() => [...categories].sort((a, b) => a.orden - b.orden), [categories]);
  const [q, setQ] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if ((e.key === "/" || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k")) && searchRef.current) {
        e.preventDefault();
        searchRef.current.focus();
        searchRef.current.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    if (!query) return items;
    return items.filter(
      (i) => i.title.toLowerCase().includes(query) || i.description.toLowerCase().includes(query),
    );
  }, [q, items]);

  const visibleCats = useMemo(() => {
    if (!q.trim()) return sorted;
    return sorted.filter((c) => filtered.some((i) => i.category === c.id));
  }, [sorted, filtered, q]);

  return (
    <div>
      <MenuIndex categories={categories} />

      {/* Search */}
      <div className="relative mx-auto mb-8 mt-6 w-full max-w-md lg:mt-8">
        <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-white/35">
          <CariIcon name="search" size={16} />
        </span>
        <input
          ref={searchRef}
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscá por nombre o ingrediente… ( / )"
          aria-label="Buscar en el menú"
          className="w-full rounded-[var(--radius-cta)] border border-white/12 bg-black/40 py-3 pl-10 pr-4 text-[15px] text-white placeholder:text-white/30 transition focus:border-[var(--color-orange)]/60 focus:outline-none"
        />
      </div>

      {q.trim() && filtered.length === 0 ? (
        <p className="py-12 text-center text-[15px] text-white/50" role="status">
          No encontramos nada para «{q.trim()}». Probá con otro ingrediente.
        </p>
      ) : (
        <div className="cari-cv flex flex-col gap-8 pb-[calc(var(--cart-bar-h)+1rem)] lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-12 lg:gap-y-10">
          {visibleCats.map((cat) => (
            <CategoryBlock key={cat.id} cat={cat} items={filtered} />
          ))}
        </div>
      )}
    </div>
  );
}

/** Mobile sticky chip nav — shows while scrolling the catalog */
export function MobileMenuNav({ categories }: { categories: MenuCategory[] }) {
  const sorted = [...categories].sort((a, b) => a.orden - b.orden);
  return (
    <nav
      className="sticky top-[var(--header-h)] z-40 -mx-4 mt-6 mb-2 flex gap-2 overflow-x-auto px-4 py-2 lg:hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      aria-label="Índice del menú"
    >
      {sorted.map((c) => (
        <a
          key={c.id}
          href={`#${c.id}`}
          className="shrink-0 whitespace-nowrap rounded-[var(--radius-chip)] border border-white/12 bg-black/85 px-4 py-2 text-[12px] font-semibold uppercase tracking-wide text-white/75 transition hover:border-[var(--color-orange)]/50 hover:text-white"
        >
          {c.nombre}
        </a>
      ))}
    </nav>
  );
}

/** Desktop typographic index with scroll-spy active state */
export function MenuIndex({ categories }: { categories: MenuCategory[] }) {
  const sorted = useMemo(() => [...categories].sort((a, b) => a.orden - b.orden), [categories]);
  const [active, setActive] = useState<MenuCategoryId | null>(sorted[0]?.id ?? null);

  useEffect(() => {
    const ids = sorted.map((c) => c.id);
    let raf = 0;

    const update = () => {
      if (window.scrollY <= 1) {
        setActive(ids[0]);
        return;
      }
      const header = document.querySelector<HTMLElement>("header.fixed")?.offsetHeight ?? 48;
      const threshold = header + 24;
      let current: MenuCategoryId | null = null;
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= threshold) current = id;
      }
      if (current) setActive(current);
    };

    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(raf);
    };
  }, [sorted]);

  return (
    <nav className="mt-5 hidden lg:block" aria-label="Índice del menú">
      <ul className="flex flex-wrap items-baseline justify-center gap-x-1 gap-y-1 text-[11px] font-bold uppercase tracking-[0.14em] text-white/40">
        {sorted.map((cat, i) => (
          <li key={cat.id} className="inline-flex items-baseline">
            {i > 0 && (
              <span className="mx-1.5 text-white/20" aria-hidden>
                ·
              </span>
            )}
            <a
              href={`#${cat.id}`}
              data-menu-index={cat.id}
              data-active={String(active === cat.id)}
              className="relative transition hover:text-[var(--color-orange)] focus-visible:text-[var(--color-orange)] focus-visible:outline-none"
            >
              {cat.nombre}
              <span
                className={`pointer-events-none absolute -bottom-1 left-1/2 h-px -translate-x-1/2 bg-[var(--color-orange)] transition-all duration-300 ${
                  active === cat.id ? "w-full opacity-100" : "w-0 opacity-0"
                }`}
                aria-hidden="true"
              />
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** @deprecated use MenuIndex — kept name for older imports */
export const CategoryNav = MenuIndex;
