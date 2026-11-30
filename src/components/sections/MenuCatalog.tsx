import { useMemo } from "react";
import { AddToCartButton } from "../cart/AddToCartButton";
import { formatPrice, type MenuCategory, type MenuItem, type MenuCategoryId } from "../../data/menu";
import { resolveMediaSrc } from "../../lib/img";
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
  extras: "/media/food-5.jpg",
  bebidas: "/media/food-6.jpg",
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
  const thumbSrc = thumbUrl || resolveMediaSrc(item.image || CAT_IMG[catId]);
  const titleCls =
    skin === "orange"
      ? "text-white"
      : skin === "paper"
        ? "text-[var(--color-orange)]"
        : "text-[var(--color-orange)]";
  const descCls = skin === "orange" ? "text-white/80" : skin === "paper" ? "text-black/55" : "text-white/55";
  const priceCls =
    skin === "orange"
      ? "bg-black/85 text-white"
      : skin === "paper"
        ? "bg-[var(--color-orange)]/15 text-black"
        : "bg-white text-black";

  return (
    <article
      id={item.id}
      className={`grid scroll-mt-[calc(var(--header-h)+1rem)] grid-cols-[auto_1fr_auto] items-center gap-3 py-3 sm:gap-3.5 ${soldOut ? "opacity-55" : ""}`}
    >
      {thumbSrc ? (
        <img
          src={thumbSrc}
          alt=""
          width={56}
          height={56}
          loading="lazy"
          decoding="async"
          className={`h-12 w-12 shrink-0 rounded-[var(--radius-sm)] object-cover sm:h-14 sm:w-14 ${
            skin === "paper" ? "ring-1 ring-black/10" : "ring-1 ring-white/10"
          }`}
        />
      ) : (
        <span
          className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-[var(--radius-sm)] sm:h-14 sm:w-14 ${
            skin === "orange"
              ? "bg-black/20 text-white/40"
              : skin === "paper"
                ? "bg-black/[0.04] text-black/30"
                : "bg-white/5 text-white/25"
          }`}
        >
          <CariIcon name="bag" size={16} />
        </span>
      )}
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <h3
            className={`font-display text-[15px] uppercase leading-[1.05] sm:text-[16px] ${titleCls} ${
              soldOut ? "line-through opacity-60" : ""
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
                  ? "bg-black/25 text-white"
                  : "bg-[var(--color-orange)]/15 text-[var(--color-orange)]"
              }`}
            >
              Nuevo
            </span>
          )}
          {soldOut && (
            <span
              className={`inline-flex items-center rounded-[var(--radius-chip)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                skin === "paper" ? "bg-black/10 text-black/45" : "bg-white/10 text-white/50"
              }`}
            >
              Agotado
            </span>
          )}
        </div>
        <p className={`mt-0.5 line-clamp-2 text-[11px] leading-snug sm:line-clamp-none sm:text-[12.5px] ${descCls}`}>
          {item.description}
        </p>
      </div>
      <div className="self-center">
        {soldOut ? (
          <span
            className={`inline-flex min-h-10 min-w-10 items-center justify-center rounded-[var(--radius-cta)] border text-sm ${
              skin === "paper"
                ? "border-black/15 text-black/35"
                : skin === "orange"
                  ? "border-white/25 text-white/45"
                  : "border-white/15 text-white/40"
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

  const skin = CAT_SKIN[cat.id] ?? "ink";
  const { lead, accent } = splitTitle(cat.nombre);
  const kicker = CAT_KICKER[cat.id];

  const shell =
    skin === "orange"
      ? "rounded-[var(--radius-xl)] bg-[var(--color-orange)] px-4 py-5 sm:px-5 sm:py-6"
      : skin === "paper"
        ? "rounded-[var(--radius-xl)] bg-white px-4 py-5 text-black sm:px-5 sm:py-6"
        : "";

  const titleLead = skin === "orange" ? "text-white" : skin === "paper" ? "text-black" : "text-white";
  const titleAccent =
    skin === "orange" ? "text-black" : skin === "paper" ? "text-[var(--color-orange)]" : "text-[var(--color-orange)]";
  const rule = skin === "orange" ? "border-black/15" : skin === "paper" ? "border-black/10" : "border-white/[0.06]";
  const kickerCls =
    skin === "orange"
      ? "bg-black/20 text-white"
      : skin === "paper"
        ? "bg-black/[0.06] text-black/55"
        : "bg-white/[0.06] text-white/50";
  const rowRule = skin === "orange" ? "divide-black/10" : skin === "paper" ? "divide-black/[0.08]" : "divide-white/[0.06]";

  return (
    <section
      id={cat.id}
      data-cat-block={cat.id}
      className={`cari-cv scroll-mt-[calc(var(--header-h)+0.75rem)] ${colClass(cat.id)} ${shell}`}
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
          <MenuRow key={item.id} item={item} catId={cat.id} skin={skin} thumbUrl={thumbs?.[item.id]} />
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

  return (
    <div className="flex flex-col gap-8 pb-[calc(var(--cart-bar-h)+1rem)] lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-10 lg:gap-y-10">
      {sorted.map((cat) => (
        <CategoryBlock key={cat.id} cat={cat} items={items} thumbs={thumbs} />
      ))}
    </div>
  );
}
