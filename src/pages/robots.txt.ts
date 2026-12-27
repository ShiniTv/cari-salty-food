import type { APIRoute } from "astro";
import { resolveSiteOrigin } from "../lib/siteUrl";
import { getInstallationState } from "../lib/installationServer";

export const GET: APIRoute = async ({ url, site }) => {
  const origin = resolveSiteOrigin(url, site);
  const installation = await getInstallationState();
  if (installation.clean && !installation.published) {
    return new Response("User-agent: *\nDisallow: /\n", {
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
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
      "Cache-Control": installation.clean ? "no-store" : "public, max-age=3600",
    },
  });
};
