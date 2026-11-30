import type { APIRoute } from "astro";
import { resolveSiteOrigin } from "../lib/siteUrl";

export const GET: APIRoute = ({ url, site }) => {
  const origin = resolveSiteOrigin(url, site);
  const body = [
    "User-agent: *",
    "Allow: /",
    "Disallow: /api/",
    "Disallow: /gm",
    "Disallow: /pos",
    "Disallow: /cocina",
    "Disallow: /salon",
    "Disallow: /reparto",
    "Disallow: /staff",
    "Disallow: /admin",
    "Disallow: /pedido/",
    "Disallow: /design-system",
    "",
    `Sitemap: ${origin}/sitemap.xml`,
    "",
  ].join("\n");

  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
};
