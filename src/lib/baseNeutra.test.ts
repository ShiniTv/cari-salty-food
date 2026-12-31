// @vitest-environment node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as legacySite from "../legado/cari/site";
import * as legacyMenu from "../legado/cari/menu";
import * as legacyCatalog from "../legado/cari/catalog";
import * as neutralSite from "../legado/neutro/site";
import * as neutralMenu from "../legado/neutro/menu";
import * as neutralCatalog from "../legado/neutro/catalog";
import { SITE } from "../data/site";
import { CATEGORIES, MENU_ITEMS } from "../data/menu";
import { registerInstallationContext } from "./installation";
import { getPublicSite } from "./publicSite";
import { suggestPassword } from "./staffUsers";
import { CARI_DATA_PATTERN, cleanMigration, readMigrations } from "../../scripts/lib/clean-install.mjs";
import {
  buildNeutralBase,
  exportNeutralBase,
  parseArgs,
  validateOptions,
} from "../../scripts/export-neutral-base.mjs";
import { SCAN_EXCEPTIONS, findLeaks, shouldCopy } from "../../scripts/lib/base-neutra-reglas.mjs";
import { sanitizeEnvExample } from "../../scripts/lib/base-neutra-plantillas.mjs";

vi.mock("./supabase/client", () => ({
  getSupabaseEnv: () => ({ configured: false }),
  createServiceClient: () => null,
  createBrowserClient: () => null,
}));

const ROOT = path.resolve(__dirname, "../..");
const hash = (file: string) => createHash("sha256").update(fs.readFileSync(path.join(ROOT, file))).digest("hex");

describe("datos heredados y contraparte neutra", () => {
  it("mantiene los datos originales como predeterminados", () => {
    expect(SITE).toBe(legacySite.SITE);
    expect(SITE.name).toBe("Cari Salty Food");
    expect(CATEGORIES).toBe(legacyMenu.CATEGORIES);
    expect(MENU_ITEMS).toBe(legacyMenu.MENU_ITEMS);
    expect(MENU_ITEMS.length).toBeGreaterThan(0);
  });

  it("ofrece las mismas exportaciones y claves sin contenido de CARI", () => {
    const pairs: [object, object][] = [
      [legacySite, neutralSite],
      [legacyMenu, neutralMenu],
      [legacyCatalog, neutralCatalog],
    ];
    for (const [legacy, neutral] of pairs) {
      expect(Object.keys(neutral).sort()).toEqual(Object.keys(legacy).sort());
      expect(findLeaks([["neutro.json", JSON.stringify(neutral, null, 1)]])).toEqual([]);
    }
    expect(Object.keys(neutralSite.SITE)).toEqual(Object.keys(legacySite.SITE));
    for (const key of Object.keys(neutralCatalog.DEFAULT_SITE_CONTENT)) {
      expect(legacyCatalog.DEFAULT_SITE_CONTENT).toHaveProperty([key]);
    }
    expect(neutralMenu.MENU_ITEMS).toEqual([]);
    expect(neutralCatalog.FALLBACK_RESENAS).toEqual([]);
  });

  it("no filtra coordenadas ni palabras heredadas en modo limpio", async () => {
    registerInstallationContext(() => ({ clean: true }));
    try {
      expect((await getPublicSite()).site.geo).toEqual({ lat: 8, lng: -66 });
      const spy = vi.spyOn(crypto, "getRandomValues").mockImplementation((array) => array);
      expect(suggestPassword()).not.toMatch(/cari|salty/);
      spy.mockRestore();
      registerInstallationContext(() => ({ clean: false }));
      const legacySpy = vi.spyOn(crypto, "getRandomValues").mockImplementation((array) => array);
      expect(suggestPassword()).toMatch(/^cari-cari-/);
      legacySpy.mockRestore();
    } finally {
      registerInstallationContext(() => undefined);
      vi.restoreAllMocks();
    }
  });
});

describe("exportador de la base neutra", () => {
  let tmp: string;
  let files: Map<string, string>;
  let target: string;
  const watched = ["astro.config.mjs", "src/lib/installation.ts", "supabase/migrations/20260322000001_seed_menu.sql"];
  let before: string[];
  const get = (file: string) => files.get(file) ?? "";

  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "base-neutra-"));
    target = path.join(tmp, "copia");
    before = watched.map(hash);
    const result = exportNeutralBase({ destino: target, nombre: "pizza-norte", dominio: "https://pedidos.ejemplo.com" });
    files = new Map((result.written as string[]).map((f) => [f, fs.readFileSync(path.join(target, f), "utf8")]));
  }, 60_000);

  afterAll(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("lee los argumentos y rechaza destinos u opciones inválidos", () => {
    expect(parseArgs(["--destino", "x", "--nombre=y"])).toEqual({ destino: "x", nombre: "y" });
    expect(() => parseArgs(["--otra"])).toThrow(/desconocido/);
    expect(() => parseArgs(["--destino"])).toThrow(/Falta el valor/);
    expect(() => validateOptions({})).toThrow(/--destino/);
    expect(() => validateOptions({ destino: path.join(ROOT, "copia") })).toThrow(/fuera/);
    expect(() => validateOptions({ destino: ROOT })).toThrow(/fuera/);
    expect(() => validateOptions({ destino: target })).toThrow(/vacía/);
    const libre = path.join(tmp, "libre");
    expect(() => validateOptions({ destino: libre, nombre: "Con Espacios" })).toThrow(/--nombre/);
    expect(() => validateOptions({ destino: libre, nombre: "cari-salty-food" })).toThrow(/negocio original/);
    expect(() => validateOptions({ destino: libre, dominio: "http://ejemplo.com" })).toThrow(/https/);
    expect(() => validateOptions({ destino: libre, dominio: "https://ejemplo.com/ruta" })).toThrow(/origen/);
  });

  it("no modifica el repositorio de origen", () => {
    expect(watched.map(hash)).toEqual(before);
  });

  it("excluye secretos, artefactos, contenido heredado y el propio exportador", () => {
    for (const file of [
      ".git/config", ".env", ".env.local", ".vercel/project.json", "node_modules/a/index.js", "dist/a.js",
      "test-results/a.txt", "backups/a.sql", "src/secrets.json", "src/clave.pem", "src/assets/media/food-1.jpg",
      "src/legado/cari/site.ts", "public/media/hero-bg.png", "public/favicon.ico", "AGENTS.md",
      "scripts/export-neutral-base.mjs", "scripts/lib/base-neutra-reglas.mjs", "scripts/verify-prod.mjs",
      "tests/smoke.spec.ts", "src/lib/baseNeutra.test.ts",
    ]) {
      expect(shouldCopy(file), file).toBe(false);
      expect(files.has(file), file).toBe(false);
    }
    expect(sanitizeEnvExample("CRON_SECRET=valor-real\n# BACKUP_PASSPHRASE=otra-cosa\n", null)).not.toMatch(/valor-real|otra-cosa/);
    expect(get(".env.example")).toContain("PUBLIC_SITE_URL=https://pedidos.ejemplo.com");
  });

  it("fija el modo limpio, el nombre, el dominio y los recursos neutros", () => {
    expect(JSON.parse(get("package.json")).name).toBe("pizza-norte");
    expect(JSON.parse(get("package-lock.json")).packages[""].name).toBe("pizza-norte");
    expect(get("astro.config.mjs")).toContain('site: "https://pedidos.ejemplo.com"');
    expect(get("astro.config.mjs")).toContain("const cleanBuild = true;");
    expect(get("src/lib/installation.ts")).toContain('return "clean";');
    expect(get("src/lib/installation.ts")).not.toContain("PUBLIC_CARI_INSTALLATION");
    expect(get("scripts/clean-build.mjs")).not.toContain("PUBLIC_CARI_INSTALLATION");
    expect(get("src/data/site.ts")).toContain("legado/neutro/site");
    expect(get("public/favicon.svg")).toBe(get("public/neutral-icon.svg"));
    expect(JSON.parse(get("public/manifest.webmanifest")).name).toBe("Pedidos en línea");
    expect(get("README.md")).toContain("npm run install:business");
  });

  it("retira las semillas de las migraciones copiadas y el instalador sigue funcionando", () => {
    const copied = readMigrations(target) as { name: string; sql: string }[];
    expect(copied.map((m) => m.name)).toEqual(readMigrations(ROOT).map((m: { name: string }) => m.name));
    for (const migration of copied) {
      expect(migration.sql.trim()).not.toBe("");
      for (const seed of cleanMigration(migration).seeds as string[]) expect(seed).toContain("Nuevo negocio");
    }
    const output = path.join(tmp, "install.sql");
    execFileSync(process.execPath, ["scripts/install-business.mjs", "--nombre", "Pizza Norte", "--slug", "pizza-norte", "--output", output], { cwd: target });
    expect(fs.readFileSync(output, "utf8")).toContain("public.instalacion_inicializar");
  });

  it("deja scripts y CI que solo llaman a lo que existe", () => {
    const scripts: Record<string, string> = JSON.parse(get("package.json")).scripts;
    expect(scripts["base:neutra"]).toBeUndefined();
    expect(scripts["test:e2e"]).toBeUndefined();
    for (const command of Object.values(scripts)) {
      for (const ref of command.match(/(?:scripts|src)\/\S+\.(?:mjs|ts)/g) ?? []) expect(files.has(ref), ref).toBe(true);
    }
    const ci = get(".github/workflows/ci.yml");
    expect(ci).toContain("npm run test:clean-install");
    expect(ci).not.toMatch(/test:e2e|lhci|setup-ci-e2e/);
    for (const [, name] of ci.matchAll(/npm run ([\w:.-]+)/g)) expect(scripts[name]).toBeDefined();
  });

  it("no deja datos identificables y detecta fugas", () => {
    const pattern = new RegExp(CARI_DATA_PATTERN, "i");
    expect([...files].filter(([f, c]) => pattern.test(f) || pattern.test(c)).map(([f]) => f)).toEqual([]);
    expect(findLeaks(files)).toEqual([]);
    for (const sample of ["Cari Salty Food", "hola Cari", '"CARI"', "CARI-AB12", "0426-0478368", "https://cari-five.vercel.app"]) {
      expect(findLeaks([["src/a.ts", sample]]), sample).toHaveLength(1);
    }
    expect(findLeaks([["src/a.ts", '<CariIcon className="cari-toast" /> CARI_ENV "cari-cart-v1"']])).toEqual([]);
    expect(findLeaks([["src/a.ts", `ghp_${"a".repeat(36)}`]])).toEqual([{ file: "src/a.ts", line: 1, match: "posible secreto" }]);
    for (const exception of SCAN_EXCEPTIONS) expect(exception.reason).toBeTruthy();
  });

  it("cancela la exportación si queda una fuga desconocida", () => {
    const fixture = path.join(tmp, "origen");
    const required = ["package.json", "astro.config.mjs", "src/lib/installation.ts", "scripts/clean-build.mjs", "public/neutral-icon.svg"];
    for (const file of required) {
      fs.mkdirSync(path.dirname(path.join(fixture, file)), { recursive: true });
      fs.copyFileSync(path.join(ROOT, file), path.join(fixture, file));
    }
    fs.writeFileSync(path.join(fixture, "src/fuga.ts"), 'export const x = "@anareina44";\n');
    expect(() => buildNeutralBase({ root: fixture, files: [...required, "src/fuga.ts"] })).toThrow(/src\/fuga\.ts:1/);
  });
});
