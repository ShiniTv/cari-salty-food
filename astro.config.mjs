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
      // Cache on-demand pages at the CDN edge (TTL 1h). Order/dashboard/API
      // routes stay uncached so order status is always fresh.
      expiration: 3600,
      exclude: [/^\/pedido/, /^\/gm/, /^\/admin/, /^\/api/],
    },
  }),
  integrations: [react()],
  image: {
    remotePatterns: [{ protocol: "https", hostname: "**.supabase.co" }],
  },
  prefetch: {
    defaultStrategy: "viewport",
    prefetchAll: true,
  },
  devToolbar: {
    enabled: false,
  },
  vite: {
    plugins: [tailwindcss()],
  },
});
