import { AddToCartButton } from "../cart/AddToCartButton";
import { formatPrice, type MenuItem } from "../../data/menu";
import { CariIcon } from "../ui/CariIcon";

export type FeaturedRow = MenuItem & {
  imageSrc?: string;
  imageSrcSet?: string;
};

/** One island for all featured add-to-cart actions + rows (images pre-resolved in Astro). */
export function FeaturedRows({ items }: { items: FeaturedRow[] }) {
  return (
    <div className="mx-auto mt-14 flex w-[var(--container-wide)] flex-col">
      {items.map((item, index) => {
        const isEven = index % 2 === 0;
        return (
          <article
            key={item.id}
            className={index > 0 ? "feat-row border-t border-[var(--color-hairline)]" : "feat-row"}
          >
            <div
              className={`grid items-center gap-8 md:gap-12 lg:grid-cols-2 ${isEven ? "" : "lg:[direction:rtl]"}`}
            >
              <div className="relative" data-animate={isEven ? "reveal-left" : "reveal-right"}>
                <div
                  className="group relative aspect-[16/11] overflow-hidden rounded-[var(--radius-xl)] border border-white/10 shadow-[var(--shadow-soft)]"
                  data-animate="img-reveal"
                >
                  {item.imageSrc ? (
                    <img
                      src={item.imageSrc}
                      srcSet={item.imageSrcSet}
                      alt={item.title}
                      className="h-full w-full object-cover transition-transform duration-[var(--duration-slow)] ease-[var(--ease-out)] group-hover:scale-[1.03]"
                      loading="lazy"
                      decoding="async"
                      width={960}
                      height={660}
                      sizes="(min-width: 1024px) 50vw, 100vw"
                    />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center bg-white/[0.03] text-white/20">
                      <CariIcon name="bag" size={32} />
                    </span>
                  )}
                </div>
              </div>

              <div
                className="lg:[direction:ltr]"
                data-animate={isEven ? "reveal-right" : "reveal-left"}
                data-delay="0.08"
              >
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center rounded-[var(--radius-md)] bg-white/95 px-3 py-1 text-[13px] font-bold tabular-nums text-black">
                    {formatPrice(item.price)}
                  </span>
                </div>

                <h3 className="font-display mt-4 text-3xl uppercase leading-[0.95] tracking-tight text-white md:text-4xl lg:text-[2.75rem]">
                  {item.title}
                </h3>

                <p className="mt-3 max-w-lg text-[length:var(--text-base)] leading-relaxed text-[var(--color-muted)]">
                  {item.description}
                </p>

                <div className="mt-7 flex flex-wrap items-center gap-4">
                  <AddToCartButton item={item} />
                  <a
                    href={`/menu#${item.id}`}
                    className="text-[14px] font-medium text-[var(--color-orange)] transition hover:text-[var(--color-orange-soft)]"
                    aria-label={`Pedir ${item.title}`}
                  >
                    Pedir
                  </a>
                </div>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
