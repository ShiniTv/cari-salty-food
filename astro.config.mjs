// @ts-check
import { defineConfig } from "astro/config";
import tailwindcss from "@tailwindcss/vite";
import react from "@astrojs/react";
import vercel from "@astrojs/vercel";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import { assertSupabaseEnvironment } from "./src/lib/environmentGuard.mjs";
import { neutralizeBuildOutput } from "./scripts/lib/clean-build.mjs";

/** @type {import("vite").Plugin} */
const environmentPlugin = {
  name: "cari-environment",
  /**
   * @param {unknown} _config
   * @param {{ mode: string }} options
   */
  config(_config, { mode }) {
    /** @type {Record<string, string | undefined>} */
    const fileEnv = {};
    for (const name of [".env", ".env.local", `.env.${mode}`, `.env.${mode}.local`]) {
      const path = resolve(process.cwd(), name);
      if (existsSync(path)) Object.assign(fileEnv, parseEnv(readFileSync(path, "utf8")));
    }
    const env = { ...fileEnv, ...process.env };
    assertSupabaseEnvironment(env, { requireConfigured: true });

    // Solo identificadores no secretos: el navegador también debe aplicar el aislamiento.
    const buildEnv = {
      VERCEL_ENV: env.VERCEL_ENV || "",
      VERCEL_TARGET_ENV: env.VERCEL_TARGET_ENV || "",
      CARI_ENV: env.CARI_ENV || "",
      CARI_PRODUCTION_SUPABASE_REFS: env.CARI_PRODUCTION_SUPABASE_REFS || "",
      CARI_TEST_SUPABASE_REFS: env.CARI_TEST_SUPABASE_REFS || "",
    };
    return { define: { __CARI_BUILD_ENV__: JSON.stringify(buildEnv) } };
  },
};

/** @param {string} mode */
function installationMode(mode) {
  /** @type {Record<string, string | undefined>} */
  const fileEnv = {};
  for (const name of [".env", ".env.local", `.env.${mode}`, `.env.${mode}.local`]) {
    const path = resolve(process.cwd(), name);
    if (existsSync(path)) Object.assign(fileEnv, parseEnv(readFileSync(path, "utf8")));
  }
  return (process.env.PUBLIC_CARI_INSTALLATION || fileEnv.PUBLIC_CARI_INSTALLATION || "").trim();
}

const initialMode = installationMode(process.env.NODE_ENV === "development" ? "development" : "production");
const cleanBuild = initialMode !== "" && initialMode !== "cari";

/** @type {import("astro").AstroIntegration} */
const cleanAssetsIntegration = {
  name: "clean-installation-assets",
  hooks: {
    "astro:build:done": async ({ dir }) => {
      if (!cleanBuild) return;
      const { fileURLToPath } = await import("node:url");
      neutralizeBuildOutput(fileURLToPath(dir));
      neutralizeBuildOutput(resolve(process.cwd(), ".vercel", "output", "static"));
    },
  },
};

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
        // Una instalación nueva nunca debe servir desde caché una vista previa o un sitio sin publicar.
        ...(cleanBuild ? [/^\/.*/] : []),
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
  integrations: [react(), cleanAssetsIntegration],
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
    plugins: [environmentPlugin, tailwindcss()],
  },
});
