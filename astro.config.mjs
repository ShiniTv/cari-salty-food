// @ts-check
import { defineConfig } from "astro/config";
import tailwindcss from "@tailwindcss/vite";
import react from "@astrojs/react";
import vercel from "@astrojs/vercel";
import sitemap from "@astrojs/sitemap";

export default defineConfig({
  site: "https://carisaltyfood.com",
  output: "server",
  adapter: vercel({
    imageService: true,
    isr: {
      // Content pages read editable data (items, categories, promotions,
      // site_content) from Supabase, so they render fresh on every request so
      // GM panel changes appear immediately. Only utility pages stay cached.
      expiration: 3600,
      exclude: [
        /^\/$/,
        /^\/menu/,
        /^\/nosotros/,
        /^\/contacto/,
        /^\/pedido/,
        /^\/gm/,
        /^\/admin/,
        /^\/cocina/,
        /^\/pos/,
        /^\/salon/,
        /^\/api/,
      ],
    },
  }),
  integrations: [
    react(),
    sitemap({
      changefreq: "weekly",
      lastmod: new Date(),
      filter: (page) => {
        // Excluir secciones privadas/dinámicas del índice público.
        return !/(\/pedido\/|\/gm\/?$|\/admin|\/cocina|\/pos|\/salon|\/design-system)/.test(
          new URL(page).pathname,
        );
      },
    }),
  ],
  image: {
    remotePatterns: [{ protocol: "https", hostname: "**.supabase.co" }],
  },
  prefetch: {
    defaultStrategy: "hover",
    prefetchAll: true,
  },
  devToolbar: {
    enabled: false,
  },
  vite: {
    plugins: [tailwindcss()],
  },
});
