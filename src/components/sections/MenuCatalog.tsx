import { useEffect, useMemo, useRef, useState } from "react";
import { AddToCartButton } from "../cart/Cart";
import { formatPrice, type MenuCategory, type MenuItem, type MenuCategoryId } from "../../data/menu";

type Surface = "dark" | "orange" | "white";

/** Flyer columns on desktop — mobile keeps CATEGORIES.orden in a single DOM */
const LEFT_IDS: MenuCategoryId[] = ["burgers", "salchipapas", "hotdogs"];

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
 * No row borders / boxes — density like the printed menu.
 */
function MenuRow({ item, surface }: { item: MenuItem; surface: Surface }) {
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

  return (
    <article
      className={`grid grid-cols-[1fr_auto] items-start gap-x-2 py-1.5 sm:py-[0.4rem] rounded-[var(--radius-sm)] transition-colors duration-200 ${
        soldOut ? "opacity-55" : ""
      } ${surface === "dark" ? "px-1.5 hover:bg-white/[0.03]" : ""}`}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0">
          <h3 className={`font-display text-[15px] uppercase leading-[1.05] sm:text-[17px] ${title} ${soldOut ? "line-through decoration-white/40" : ""}`}>
            {item.title}
          </h3>
          <span className={`inline-flex shrink-0 items-center rounded-[var(--radius-cta)] bg-white px-2.5 py-0.5 text-[11px] font-semibold tabular-nums leading-tight text-black sm:text-xs ${soldOut ? "opacity-70" : ""}`}>
            {formatPrice(item.price)}
          </span>
          {item.nuevo && !soldOut && <span className={`font-script text-[13px] leading-none ${meta}`}>new</span>}
          {soldOut && (
            <span className={`inline-flex items-center rounded-[var(--radius-cta)] bg-black/40 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${meta}`}>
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
      <div className="self-center pt-0.5">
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
    <section id={cat.id} className={`scroll-mt-[calc(var(--header-h)+0.75rem)] ${colClass(cat.id)}`}>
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
            <MenuRow key={item.id} item={item} surface="orange" />
          ))}
        </div>
      ) : surface === "white" ? (
        <div className="rounded-[var(--radius-lg)] bg-white px-3 py-2 sm:px-5 sm:py-2.5">
          {list.map((item) => (
            <MenuRow key={item.id} item={item} surface="white" />
          ))}
        </div>
      ) : (
        <div className="divide-y divide-white/[0.06]">
          {list.map((item) => (
            <MenuRow key={item.id} item={item} surface="dark" />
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
  const sorted = [...categories].sort((a, b) => a.orden - b.orden);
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

  return (
    <div>
      {/* Search */}
      <div className="relative mx-auto mb-8 w-full max-w-md">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/35"
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-4-4" />
        </svg>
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
        <p className="py-12 text-center text-[15px] text-white/50">
          No encontramos nada para «{q.trim()}». Probá con otro ingrediente.
        </p>
      ) : (
        <div className="cari-cv flex flex-col gap-8 pb-[calc(var(--cart-bar-h)+1rem)] lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-12 lg:gap-y-10">
          {sorted.map((cat) => (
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
          className="shrink-0 whitespace-nowrap rounded-full border border-white/12 bg-black/60 px-4 py-2 text-[12px] font-semibold uppercase tracking-wide text-white/75 backdrop-blur transition hover:border-[var(--color-orange)]/50 hover:text-white"
        >
          {c.nombre}
        </a>
      ))}
    </nav>
  );
}

/** Desktop-only typographic index — no sticky chrome (mobile relies on section titles) */
export function MenuIndex({ categories }: { categories: MenuCategory[] }) {
  const sorted = [...categories].sort((a, b) => a.orden - b.orden);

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
              className="transition hover:text-[var(--color-orange)] focus-visible:text-[var(--color-orange)] focus-visible:outline-none"
            >
              {cat.nombre}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** @deprecated use MenuIndex — kept name for older imports */
export const CategoryNav = MenuIndex;
