import { AddToCartButton } from "../cart/Cart";
import type { MenuItem } from "../../data/menu";

export type FeaturedRow = MenuItem & {
  imageSrc?: string;
  imageSrcSet?: string;
};

function formatPrice(n: number) {
  return new Intl.NumberFormat("es-VE", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: n % 1 === 0 ? 0 : 2,
  }).format(n);
}

/** One island for all featured add-to-cart actions + rows (images pre-resolved in Astro). */
export function FeaturedRows({ items }: { items: FeaturedRow[] }) {
  return (
    <div className="mx-auto mt-14 flex w-[var(--container-wide)] flex-col">
      {items.map((item, index) => {
        const isEven = index % 2 === 0;
        const num = String(index + 1).padStart(2, "0");
        return (
          <article
            key={item.id}
            className={index > 0 ? "feat-row border-t border-[var(--color-hairline)]" : "feat-row"}
          >
            <div
              className={`grid items-center gap-8 md:gap-12 lg:grid-cols-2 ${isEven ? "" : "lg:[direction:rtl]"}`}
            >
              <div className="relative" data-animate={isEven ? "reveal-left" : "reveal-right"}>
                <span className="feat-num" aria-hidden="true">
                  {num}
                </span>
                <div
                  className="group relative aspect-[16/11] overflow-hidden rounded-[var(--radius-xl)] border border-white/10 shadow-[var(--shadow-raised)]"
                  data-animate="img-reveal"
                >
                  {item.imageSrc && (
                    <img
                      src={item.imageSrc}
                      srcSet={item.imageSrcSet}
                      alt={item.title}
                      className="h-full w-full object-cover transition-transform duration-[var(--duration-slow)] ease-[var(--ease-out)] group-hover:scale-105"
                      loading="lazy"
                      decoding="async"
                      width={960}
                      height={660}
                      sizes="(min-width: 1024px) 50vw, 100vw"
                    />
                  )}
                </div>
              </div>

              <div
                className="lg:[direction:ltr]"
                data-animate={isEven ? "reveal-right" : "reveal-left"}
                data-delay="0.08"
              >
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-chip)] border border-[var(--color-orange)]/30 bg-[var(--color-orange)]/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[var(--color-orange)]">
                    Destacado
                  </span>
                  <span className="inline-flex items-center rounded-[var(--radius-md)] bg-[var(--color-orange)] px-3 py-1 text-[13px] font-bold tabular-nums text-black">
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
