import { useEffect, useMemo, useState } from "react";
import { AddToCartButton } from "../cart/AddToCartButton";
import { formatPrice, type MenuCategory, type MenuItem, type MenuCategoryId } from "../../data/menu";
import { LOCAL_MEDIA } from "../../lib/img";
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

function resolveImg(raw?: string): string | undefined {
  if (!raw) return undefined;
  const fallback = LOCAL_MEDIA[raw]?.src ?? raw;
  const base = raw.replace(/\.[^.]+$/, "");
  return LOCAL_MEDIA[`${base}.avif`]?.src ?? LOCAL_MEDIA[`${base}.webp`]?.src ?? fallback;
}

function colClass(id: MenuCategoryId): string {
  return LEFT_IDS.includes(id) ? "lg:col-start-1" : "lg:col-start-2";
}

function MenuRow({ item, catId }: { item: MenuItem; catId: string }) {
  const soldOut = item.disponible === false;
  const thumbSrc = resolveImg(item.image || CAT_IMG[catId]);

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

      <div className="mx-auto mb-8 mt-6 flex justify-center lg:mt-8">
        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent("cari:search-open"))}
          className="cari-frost inline-flex items-center gap-2 rounded-[var(--radius-cta)] border border-white/10 px-5 py-2.5 text-[14px] text-white/55 transition hover:border-white/20 hover:text-white active:scale-[0.98]"
        >
          <CariIcon name="search" size={16} />
          Buscar en el menú
          <kbd className="ml-1 hidden rounded border border-white/15 px-1.5 py-0.5 font-mono text-[10px] text-white/35 sm:inline">/</kbd>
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

/** Mobile sticky chip nav */
export function MobileMenuNav({ categories }: { categories: MenuCategory[] }) {
  const sorted = [...categories].sort((a, b) => a.orden - b.orden);
  return (
    <nav
      className="cari-frost sticky top-[var(--header-h)] z-40 -mx-4 mt-6 mb-2 flex gap-2 overflow-x-auto border-y border-white/[0.06] px-4 py-2.5 lg:hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      aria-label="Índice del menú"
    >
      {sorted.map((c) => (
        <a
          key={c.id}
          href={`#${c.id}`}
          className="shrink-0 whitespace-nowrap rounded-[var(--radius-chip)] border border-white/10 bg-black/30 px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-white/70 transition hover:border-[var(--color-orange)]/40 hover:text-white"
        >
          {c.nombre}
        </a>
      ))}
    </nav>
  );
}

/** Desktop typographic index with scroll-spy */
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

/** @deprecated use MenuIndex */
export const CategoryNav = MenuIndex;
