import type { APIRoute } from "astro";
import { resolveSiteOrigin } from "../lib/siteUrl";
import { getInstallationState } from "../lib/installationServer";

const PUBLIC_ROUTES: { path: string; changefreq: string; priority: string }[] = [
  { path: "/", changefreq: "daily", priority: "1.0" },
  { path: "/menu", changefreq: "daily", priority: "0.9" },
  { path: "/nosotros", changefreq: "monthly", priority: "0.7" },
  { path: "/contacto", changefreq: "monthly", priority: "0.8" },
  { path: "/privacidad", changefreq: "yearly", priority: "0.3" },
  { path: "/terminos", changefreq: "yearly", priority: "0.3" },
  { path: "/copyright", changefreq: "yearly", priority: "0.3" },
];

export const GET: APIRoute = async ({ url, site }) => {
  const origin = resolveSiteOrigin(url, site);
  const lastmod = new Date().toISOString().slice(0, 10);
  const installation = await getInstallationState();
  const routes = installation.clean && !installation.published ? [] : PUBLIC_ROUTES;

  const urls = routes.map(
    (r) => `  <url>
    <loc>${origin}${r.path}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>${r.changefreq}</changefreq>
    <priority>${r.priority}</priority>
  </url>`,
  ).join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;

  return new Response(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": installation.clean
        ? "no-store"
        : "public, max-age=3600, stale-while-revalidate=86400",
    },
  });
};
