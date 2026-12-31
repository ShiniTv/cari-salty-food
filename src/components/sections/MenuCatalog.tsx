import { isCleanInstallation, NEUTRAL_IMAGE } from "../../lib/installation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { mesaSessionStore } from "../../lib/mesaSession";
import { AddToCartButton } from "../cart/AddToCartButton";
import { formatPrice, type MenuCategory, type MenuItem, type MenuCategoryId } from "../../data/menu";
import { resolveMediaKey, resolveMediaSrc } from "../../lib/img";
import { CariIcon } from "../ui/CariIcon";

/** Flyer-inspired panel skins — print menu energy, web proportions. */
type CatSkin = "ink" | "orange" | "paper";

const CAT_SKIN: Record<string, CatSkin> = {
  burgers: "ink",
  salchipapas: "ink",
  raciones: "ink",
  extras: "orange",
  hotdogs: "paper",
  especial: "orange",
  bebidas: "orange",
};

const CAT_IMG: Record<string, string> = {
  burgers: "/media/burger-bacon.jpg",
  salchipapas: "/media/food-1.jpg",
  hotdogs: "/media/food-4.jpg",
  especial: "/media/food-2.jpg",
  raciones: "/media/food-3.jpg",
  bebidas: "/media/food-6.jpg",
  extras: "/media/food-1.jpg",
};

const CAT_KICKER: Partial<Record<string, string>> = {
  burgers: "Pídela con acompañante",
  raciones: "Para compartir con tus panas",
  especial: "The most delicious",
};

/** Desktop: burgers column left; extras/hotdogs/etc right — mirrors flyer spread. */
const LEFT_IDS: MenuCategoryId[] = ["burgers", "salchipapas"];

function colClass(id: MenuCategoryId): string {
  return LEFT_IDS.includes(id) ? "lg:col-start-1" : "lg:col-start-2";
}

function splitTitle(nombre: string): { lead: string; accent: string } {
  const parts = nombre.trim().split(/\s+/);
  if (parts.length < 2) return { lead: nombre, accent: "" };
  // Two-tone like the print: last word orange (Salchi|papas, Hot|Dogs, Cari|Burgers)
  const accent = parts[parts.length - 1];
  const lead = parts.slice(0, -1).join(" ");
  return { lead, accent };
}

function MenuRow({
  item,
  catId,
  skin,
  thumbUrl,
}: {
  item: MenuItem;
  catId: string;
  skin: CatSkin;
  thumbUrl?: string;
}) {
  const soldOut = item.disponible === false;
  const fallbackSrc = isCleanInstallation() ? NEUTRAL_IMAGE : resolveMediaSrc(CAT_IMG[catId] || "/media/burger-bacon.jpg");
  const thumbSrc = thumbUrl || resolveMediaSrc(item.image) || fallbackSrc;
  const [broken, setBroken] = useState(false);
  const shownSrc = broken ? fallbackSrc : thumbSrc;
  const titleCls =
    skin === "orange"
      ? "text-black"
      : skin === "paper"
        ? "text-[#b83f0b]"
        : "text-[var(--color-orange)]";
  const descCls = skin === "orange" ? "text-black/80" : skin === "paper" ? "text-black/70" : "text-white/70";
  const priceCls =
    skin === "orange"
      ? "bg-black text-white"
      : skin === "paper"
        ? "bg-[#b83f0b]/12 text-black"
        : "bg-white text-black";

  return (
    <article
      id={item.id}
      className={`flex scroll-mt-[calc(var(--sticky-stack)+1rem)] items-start gap-3 py-3 sm:items-center sm:gap-3.5 ${soldOut ? "opacity-60" : ""}`}
    >
      {shownSrc ? (
        <img
          src={shownSrc}
          alt=""
          width={56}
          height={56}
          loading="lazy"
          decoding="async"
          onError={() => setBroken(true)}
          className={`h-14 w-14 shrink-0 rounded-[var(--radius-sm)] object-cover ${
            skin === "paper" ? "ring-1 ring-black/10" : skin === "orange" ? "ring-1 ring-black/15" : "ring-1 ring-white/10"
          }`}
        />
      ) : (
        <span
          className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-[var(--radius-sm)] ${
            skin === "orange"
              ? "bg-black/15 text-black/60"
              : skin === "paper"
                ? "bg-black/[0.06] text-black/45"
                : "bg-white/5 text-white/40"
          }`}
        >
          <CariIcon name="bag" size={16} />
        </span>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:gap-3.5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <h3
              className={`font-display text-[15px] uppercase leading-[1.1] sm:text-[16px] ${titleCls} ${
                soldOut ? "line-through opacity-70" : ""
              }`}
            >
              {item.title}
            </h3>
            <span
              className={`inline-flex shrink-0 items-center rounded-[var(--radius-md)] px-2 py-0.5 text-[11px] font-semibold tabular-nums sm:text-xs ${priceCls} ${
                soldOut ? "opacity-70" : ""
              }`}
            >
              {formatPrice(item.price)}
            </span>
            {item.nuevo && !soldOut && (
              <span
                className={`inline-flex items-center rounded-[var(--radius-chip)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                  skin === "orange"
                    ? "bg-black text-white"
                    : skin === "paper"
                      ? "bg-[#b83f0b] text-white"
                      : "bg-[var(--color-orange)]/20 text-[var(--color-orange-soft)]"
                }`}
              >
                Nuevo
              </span>
            )}
            {soldOut && (
              <span
                className={`inline-flex items-center rounded-[var(--radius-chip)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                  skin === "paper"
                    ? "bg-black/10 text-black/65"
                    : skin === "orange"
                      ? "bg-black/20 text-black/80"
                      : "bg-white/10 text-white/70"
                }`}
              >
                Agotado
              </span>
            )}
          </div>
          {item.description && (
            <p className={`mt-0.5 text-[12px] leading-snug sm:text-[12.5px] ${descCls}`}>
              {item.description}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center justify-end sm:self-center">
          {soldOut ? (
            <span
              className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-cta)] border text-sm sm:min-h-10 sm:min-w-10 ${
                skin === "paper"
                  ? "border-black/20 text-black/50"
                  : skin === "orange"
                    ? "border-black/30 text-black/65"
                    : "border-white/20 text-white/55"
              }`}
              aria-label={`${item.title} agotado`}
            >
              −
            </span>
          ) : (
            <AddToCartButton
              item={item}
              compact
              tone={skin === "orange" ? "onOrange" : "orange"}
            />
          )}
        </div>
      </div>
    </article>
  );
}

function CategoryBlock({
  cat,
  items,
  thumbs,
}: {
  cat: MenuCategory;
  items: MenuItem[];
  thumbs?: Record<string, string>;
}) {
  const list = items.filter((i) => i.category === cat.id).sort((a, b) => a.orden - b.orden);
  if (!list.length) return null;

  // Un negocio nuevo no hereda textos, colores ni columnas pensados para otro menú.
  const clean = isCleanInstallation();
  const skin = clean ? "ink" : CAT_SKIN[cat.id] ?? "ink";
  const { lead, accent } = splitTitle(cat.nombre);
  const kicker = clean ? undefined : CAT_KICKER[cat.id];

  const shell =
    skin === "orange"
      ? "rounded-[var(--radius-xl)] bg-[var(--color-orange)] px-4 py-5 sm:px-5 sm:py-6"
      : skin === "paper"
        ? "rounded-[var(--radius-xl)] bg-white px-4 py-5 text-black sm:px-5 sm:py-6"
        : "";

  const titleLead = skin === "orange" ? "text-black" : skin === "paper" ? "text-black" : "text-white";
  const titleAccent =
    skin === "orange" ? "text-black/80" : skin === "paper" ? "text-[#b83f0b]" : "text-[var(--color-orange)]";
  const rule = skin === "orange" ? "border-black/15" : skin === "paper" ? "border-black/10" : "border-white/[0.06]";
  const kickerCls =
    skin === "orange"
      ? "bg-black/15 text-black"
      : skin === "paper"
        ? "bg-black/[0.07] text-black/70"
        : "bg-white/[0.08] text-white/75";
  const rowRule = skin === "orange" ? "divide-black/15" : skin === "paper" ? "divide-black/[0.08]" : "divide-white/[0.06]";

  return (
    <section
      id={cat.id}
      data-cat-block={cat.id}
      className={`cari-cv scroll-mt-[calc(var(--sticky-stack)+0.75rem)] ${clean ? "" : colClass(cat.id)} ${shell}`}
    >
      <div className={`mb-3 flex flex-wrap items-end gap-2 pb-2 ${skin === "ink" ? `border-b ${rule}` : ""}`}>
        <h2 className="font-display text-[1.75rem] uppercase leading-none sm:text-[2.15rem]">
          <span className={titleLead}>{lead}</span>
          {accent ? <span className={titleAccent}>{lead ? ` ${accent}` : accent}</span> : null}
        </h2>
        {kicker && (
          <span className={`mb-0.5 inline-flex rounded-[var(--radius-chip)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.12em] ${kickerCls}`}>
            {kicker}
          </span>
        )}
      </div>
      <div className={`divide-y ${rowRule}`}>
        {list.map((item) => (
          <MenuRow
            key={item.id}
            item={item}
            catId={cat.id}
            skin={skin}
            thumbUrl={thumbs?.[resolveMediaKey(item.image) ?? ""] ?? thumbs?.[item.id]}
          />
        ))}
      </div>
    </section>
  );
}

export function MenuCatalog({
  categories,
  items,
  thumbs,
}: {
  categories: MenuCategory[];
  items: MenuItem[];
  thumbs?: Record<string, string>;
}) {
  const sorted = useMemo(() => [...categories].sort((a, b) => a.orden - b.orden), [categories]);
  const mesaSession = useSyncExternalStore(
    mesaSessionStore.subscribe,
    mesaSessionStore.getSnapshot,
    mesaSessionStore.getServerSnapshot,
  );

  if (!items.length) {
    return (
      <div className="border border-white/10 bg-[var(--color-panel)] px-6 py-12 text-center" role="status">
        <p className="font-display text-xl uppercase text-white">Menú en actualización</p>
        <p className="mt-2 text-sm text-white/60">
          Estamos actualizando nuestra carta. Recargá en unos segundos o escribinos por WhatsApp.
        </p>
        <a
          href="/contacto"
          className="mt-5 inline-flex min-h-11 items-center justify-center bg-[var(--color-orange)] px-5 text-sm font-semibold text-black transition hover:bg-[var(--color-orange-soft)]"
        >
          Ir a contacto
        </a>
      </div>
    );
  }

  const nonEmptyCats = useMemo(
    () => sorted.filter((cat) => items.some((i) => i.category === cat.id)),
    [sorted, items],
  );
  const [activeCat, setActiveCat] = useState<string>(nonEmptyCats[0]?.id ?? "");
  const navRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const link = navRef.current?.querySelector<HTMLElement>(`a[href="#${activeCat}"]`);
    link?.scrollIntoView({ inline: "nearest", block: "nearest", behavior: "smooth" });
  }, [activeCat]);

  useEffect(() => {
    if (nonEmptyCats.length < 2) return;
    const syncActive = () => {
      const offset = 128;
      let current = nonEmptyCats[0]?.id ?? "";
      for (const cat of nonEmptyCats) {
        const el = document.getElementById(cat.id);
        if (el && el.getBoundingClientRect().top <= offset) current = cat.id;
      }
      if (current) setActiveCat(current);
    };
    syncActive();
    window.addEventListener("scroll", syncActive, { passive: true });
    window.addEventListener("hashchange", syncActive);
    return () => {
      window.removeEventListener("scroll", syncActive);
      window.removeEventListener("hashchange", syncActive);
    };
  }, [nonEmptyCats]);

  return (
    <div className="space-y-5 pb-4 sm:space-y-7">
      {mesaSession && (
        <p className="border border-[var(--color-orange)]/35 bg-[var(--color-orange)]/10 px-3 py-2.5 text-[13px] leading-snug text-white" role="status">
          En mesa {mesaSession.label}. Pedís acá y pagás al final en caja.
        </p>
      )}
      {nonEmptyCats.length > 1 && (
        <nav
          ref={navRef}
          aria-label="Saltar a categoría"
          className="scrollbar-none sticky top-[calc(var(--header-h)+env(safe-area-inset-top))] z-30 -mx-4 overflow-x-auto border-y border-white/[0.08] bg-[var(--color-bg)]/92 px-4 py-1 backdrop-blur-xl sm:mx-0 sm:border-x-0 sm:px-0"
        >
          <div className="flex min-w-max items-stretch gap-0 pr-8">
            {nonEmptyCats.map((cat) => {
              const active = cat.id === activeCat;
              return (
                <a
                  key={cat.id}
                  href={`#${cat.id}`}
                  aria-current={active ? "true" : undefined}
                  onClick={() => setActiveCat(cat.id)}
                  className={`inline-flex min-h-10 shrink-0 items-center border-b-2 px-3 text-[12px] font-semibold tracking-[0.04em] whitespace-nowrap transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] ${
                    active
                      ? "border-[var(--color-orange)] text-white"
                      : "border-transparent text-white/55 hover:text-white"
                  }`}
                >
                  {cat.nombre}
                </a>
              );
            })}
          </div>
        </nav>
      )}
      <div className="flex flex-col gap-6 sm:gap-8 lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-10 lg:gap-y-10">
        {sorted.map((cat) => (
          <CategoryBlock key={cat.id} cat={cat} items={items} thumbs={thumbs} />
        ))}
      </div>
    </div>
  );
}
