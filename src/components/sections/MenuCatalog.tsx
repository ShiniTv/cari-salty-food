import { useEffect, useMemo, useState } from "react";
import { AddToCartButton } from "../cart/AddToCartButton";
import { formatPrice, type MenuCategory, type MenuItem, type MenuCategoryId } from "../../data/menu";
import { resolveMediaSrc } from "../../lib/img";
import { CariIcon } from "../ui/CariIcon";

/** Flyer columns on desktop */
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

function colClass(id: MenuCategoryId): string {
  return LEFT_IDS.includes(id) ? "lg:col-start-1" : "lg:col-start-2";
}

function MenuRow({ item, catId }: { item: MenuItem; catId: string }) {
  const soldOut = item.disponible === false;
  const thumbSrc = resolveMediaSrc(item.image || CAT_IMG[catId]);

  return (
    <article
      className={`grid grid-cols-[auto_1fr_auto] items-center gap-3 py-2.5 sm:gap-3.5 ${
        soldOut ? "opacity-55" : ""
      }`}
    >
      {thumbSrc ? (
        <img
          src={thumbSrc}
          alt=""
          loading="lazy"
          decoding="async"
          className="h-14 w-14 shrink-0 rounded-[var(--radius-sm)] object-cover bg-white/5 ring-1 ring-white/10 sm:h-16 sm:w-16"
        />
      ) : (
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-white/5 text-white/25 ring-1 ring-white/10 sm:h-16 sm:w-16">
          <CariIcon name="bag" size={18} />
        </span>
      )}
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <h3
            className={`font-display text-[15px] uppercase leading-[1.05] text-white sm:text-[16px] ${
              soldOut ? "line-through decoration-white/40" : ""
            }`}
          >
            {item.title}
          </h3>
          <span
            className={`inline-flex shrink-0 items-center rounded-[var(--radius-md)] bg-white/95 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-black sm:text-xs ${
              soldOut ? "opacity-70" : ""
            }`}
          >
            {formatPrice(item.price)}
          </span>
          {item.nuevo && !soldOut && (
            <span className="inline-flex items-center rounded-[var(--radius-chip)] bg-[var(--color-orange)]/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--color-orange)]">
              Nuevo
            </span>
          )}
          {soldOut && (
            <span className="inline-flex items-center rounded-[var(--radius-chip)] bg-white/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white/50">
              Agotado
            </span>
          )}
        </div>
        <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-white/60 sm:line-clamp-none sm:text-[12.5px]">
          {item.description}
        </p>
      </div>
      <div className="self-center">
        {soldOut ? (
          <span
            className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-[var(--radius-cta)] border border-white/15 text-white/40"
            aria-label={`${item.title} agotado`}
          >
            −
          </span>
        ) : (
          <AddToCartButton item={item} compact tone="orange" />
        )}
      </div>
    </article>
  );
}

function CategoryBlock({ cat, items }: { cat: MenuCategory; items: MenuItem[] }) {
  const list = items.filter((i) => i.category === cat.id).sort((a, b) => a.orden - b.orden);
  if (!list.length) return null;

  const titleParts = cat.nombre.split(" ");

  return (
    <section id={cat.id} data-cat-block={cat.id} className={`scroll-mt-[calc(var(--header-h)+0.75rem)] ${colClass(cat.id)}`}>
      <div className="mb-3 flex flex-wrap items-end gap-2 border-b border-white/[0.06] pb-2">
        <h2 className="font-display text-[1.75rem] uppercase leading-none text-white sm:text-[2.1rem]">
          {titleParts.map((part, idx) => (
            <span key={part + idx} className={idx > 0 ? "text-[var(--color-orange)]" : undefined}>
              {idx > 0 ? ` ${part}` : part}
            </span>
          ))}
        </h2>
        {cat.id === "burgers" && (
          <span className="mb-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-white/45">
            Con acompañante
          </span>
        )}
      </div>
      <div className="divide-y divide-white/[0.06]">
        {list.map((item) => (
          <MenuRow key={item.id} item={item} catId={cat.id} />
        ))}
      </div>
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

  return (
    <div>
      <MenuIndex categories={categories} />

      <div className="mx-auto mb-10 mt-7 flex justify-center lg:mt-8">
        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent("cari:search-open"))}
          className="group inline-flex items-center gap-2 text-[13px] font-medium tracking-wide text-white/45 transition hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--color-orange)]"
        >
          <CariIcon name="search" size={15} />
          <span className="border-b border-white/15 pb-0.5 transition group-hover:border-white/40">
            Buscar en el menú
          </span>
          <span className="hidden text-[11px] text-white/25 sm:inline" aria-hidden="true">
            /
          </span>
        </button>
      </div>

      <div className="cari-cv flex flex-col gap-10 pb-[calc(var(--cart-bar-h)+1rem)] lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-12 lg:gap-y-12">
        {sorted.map((cat) => (
          <CategoryBlock key={cat.id} cat={cat} items={items} />
        ))}
      </div>
    </div>
  );
}

function useMenuScrollSpy(sorted: MenuCategory[]) {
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
      const sticky = document.querySelector<HTMLElement>("[data-menu-sticky-nav]")?.offsetHeight ?? 0;
      const threshold = header + sticky + 16;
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

  return active;
}

/** Mobile sticky editorial index (same language as desktop, not chips) */
export function MobileMenuNav({ categories }: { categories: MenuCategory[] }) {
  const sorted = useMemo(() => [...categories].sort((a, b) => a.orden - b.orden), [categories]);
  const active = useMenuScrollSpy(sorted);

  return (
    <nav
      data-menu-sticky-nav
      className="sticky top-[var(--header-h)] z-40 -mx-4 mt-6 border-y border-white/[0.06] bg-[var(--color-bg)]/92 backdrop-blur-md lg:hidden"
      aria-label="Índice del menú"
    >
      <ul className="flex items-baseline gap-x-0 overflow-x-auto px-4 py-3.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {sorted.map((cat, i) => {
          const isActive = active === cat.id;
          return (
            <li key={cat.id} className="inline-flex shrink-0 items-baseline">
              {i > 0 && (
                <span className="mx-2 text-[10px] text-white/20" aria-hidden>
                  ·
                </span>
              )}
              <a
                href={`#${cat.id}`}
                data-active={String(isActive)}
                className={`relative whitespace-nowrap pb-1 text-[11px] font-bold uppercase tracking-[0.14em] transition focus-visible:outline-none ${
                  isActive ? "text-white" : "text-white/40 hover:text-white/70"
                }`}
              >
                {cat.nombre}
                <span
                  className={`pointer-events-none absolute bottom-0 left-1/2 h-px -translate-x-1/2 bg-[var(--color-orange)] transition-all duration-300 ${
                    isActive ? "w-full opacity-100" : "w-0 opacity-0"
                  }`}
                  aria-hidden="true"
                />
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Desktop typographic index with scroll-spy */
export function MenuIndex({ categories }: { categories: MenuCategory[] }) {
  const sorted = useMemo(() => [...categories].sort((a, b) => a.orden - b.orden), [categories]);
  const active = useMenuScrollSpy(sorted);

  return (
    <nav className="mt-5 hidden lg:block" aria-label="Índice del menú">
      <ul className="flex flex-wrap items-baseline justify-center gap-x-1 gap-y-1 text-[11px] font-bold uppercase tracking-[0.14em] text-white/40">
        {sorted.map((cat, i) => {
          const isActive = active === cat.id;
          return (
            <li key={cat.id} className="inline-flex items-baseline">
              {i > 0 && (
                <span className="mx-1.5 text-white/20" aria-hidden>
                  ·
                </span>
              )}
              <a
                href={`#${cat.id}`}
                data-menu-index={cat.id}
                data-active={String(isActive)}
                className={`relative pb-1 transition hover:text-[var(--color-orange)] focus-visible:text-[var(--color-orange)] focus-visible:outline-none ${
                  isActive ? "text-white" : ""
                }`}
              >
                {cat.nombre}
                <span
                  className={`pointer-events-none absolute bottom-0 left-1/2 h-px -translate-x-1/2 bg-[var(--color-orange)] transition-all duration-300 ${
                    isActive ? "w-full opacity-100" : "w-0 opacity-0"
                  }`}
                  aria-hidden="true"
                />
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** @deprecated use MenuIndex */
export const CategoryNav = MenuIndex;
