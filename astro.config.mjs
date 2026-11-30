// @ts-check
import { defineConfig } from "astro/config";
import tailwindcss from "@tailwindcss/vite";
import react from "@astrojs/react";
import vercel from "@astrojs/vercel";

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
        /^\/staff/,
        /^\/cocina/,
        /^\/pos/,
        /^\/salon/,
        /^\/reparto/,
        /^\/api/,
        /^\/sitemap\.xml$/,
        /^\/robots\.txt$/,
      ],
    },
  }),
  integrations: [react()],
  image: {
    remotePatterns: [{ protocol: "https", hostname: "**.supabase.co" }],
  },
  prefetch: {
    defaultStrategy: "hover",
    prefetchAll: false,
  },
  devToolbar: {
    enabled: false,
  },
  vite: {
    plugins: [tailwindcss()],
  },
});
