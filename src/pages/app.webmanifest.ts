import type { APIRoute } from "astro";
import { getSiteContent } from "../lib/catalog";
import { resolveBrand } from "../lib/brand";

export const GET: APIRoute = async () => {
  const content = await getSiteContent().catch(() => ({}));
  const brand = resolveBrand(content);
  const logo = brand.logoUrl;
  const logoType = logo
    ? /\.png(\?|$)/i.test(logo)
      ? "image/png"
      : /\.webp(\?|$)/i.test(logo)
        ? "image/webp"
        : /\.svg(\?|$)/i.test(logo)
          ? "image/svg+xml"
          : /\.jpe?g(\?|$)/i.test(logo)
            ? "image/jpeg"
            : null
    : null;

  const icons =
    logo && logoType
      ? [{ src: logo, sizes: "any", type: logoType, purpose: "any" }]
      : [{ src: "/neutral-icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }];

  return new Response(
    JSON.stringify({
      name: brand.nombre,
      short_name: brand.nombre.slice(0, 12),
      description: brand.tagline,
      start_url: "/",
      display: "standalone",
      background_color: "#0a0a0a",
      theme_color: "#0a0a0a",
      lang: "es-VE",
      icons,
    }),
    {
      headers: {
        "Content-Type": "application/manifest+json; charset=utf-8",
        "Cache-Control": "no-store",
      },
    },
  );
};
