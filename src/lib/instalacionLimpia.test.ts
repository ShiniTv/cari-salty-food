// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  configured: false,
  installation: null as null | { modo: string; publicado_at: string | null },
  content: [] as { section_key: string; field_key: string; value_text: string }[],
  admin: false,
}));

vi.mock("./supabase/client", () => {
  function query(table: string) {
    const result = () => {
      if (table === "instalacion") return { data: state.installation, error: null };
      if (table === "site_content") return { data: state.content, error: null };
      return { data: [], error: null };
    };
    const q: Record<string, unknown> = {};
    for (const method of ["select", "eq", "order", "limit", "in"]) q[method] = () => q;
    q.maybeSingle = async () => result();
    q.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve(result()).then(resolve, reject);
    return q;
  }
  const client = { from: query };
  return {
    getSupabaseEnv: () => ({ configured: state.configured }),
    createServiceClient: () => (state.configured ? client : null),
    createBrowserClient: () => null,
  };
});

vi.mock("./staffAuth", () => ({
  bearerToken: (request: Request) => request.headers.get("authorization")?.replace(/^Bearer /, "") || null,
  authorizeStaff: async () =>
    state.admin ? { ok: true, userId: "admin", role: "gm" } : { ok: false, error: "No autorizado", status: 403 },
}));

import { resolveBrand, defaultOutputBrand } from "./brand";
import { getCatalog, getDeliveryZonas, getReseñas, getSiteContent } from "./catalog";
import { registerInstallationContext, setInstallationBrand, type InstallationContext } from "./installation";
import { buildWhatsAppMessage, buildWhatsAppUrl } from "./whatsapp";
import { buildTicketHtml } from "./printTicket";
import { generatePedidoCodigo } from "./orders";
import { CITY_CENTER } from "./geo";
import { runInstallationGate, checkOrderPublication } from "./installationServer";
import { parseCatalogoCsv, CATALOGO_CSV_HEADERS } from "./catalogoCsv";
import { buildCsv } from "./csv";
import {
  buildCleanInstallSql,
  cleanMigration,
  readMigrations,
  splitSql,
  validateBusiness,
} from "../../scripts/lib/clean-install.mjs";
import { neutralizeBuildOutput } from "../../scripts/lib/clean-build.mjs";

const CARI =
  /cari salty|carisalty|cari\.saltyfood|cari-five|cariburgers|san fernando|apure|0426-?0478368|584260478368|calle mu[ñn]oz|anareina44|marionnyg|aqu[ií] ser[aá]s un poco feliz|creadores de las burgers|\bcari\b|\/media\/(hero-bg|burger-|food-)/i;

function findCari(value: unknown): string | null {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.match(CARI)?.[0] ?? null;
}

let context: InstallationContext;

beforeEach(() => {
  context = { clean: false };
  registerInstallationContext(() => context);
  state.configured = false;
  state.installation = null;
  state.content = [];
  state.admin = false;
  vi.stubEnv("PUBLIC_CARI_INSTALLATION", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("instalación limpia", () => {
  it("conserva los datos de CARI cuando no hay configuración", async () => {
    expect(resolveBrand().nombre).toBe("Cari Salty Food");
    expect((await getCatalog()).items.length).toBeGreaterThan(0);
    expect((await getDeliveryZonas()).length).toBeGreaterThan(0);
    expect((await getReseñas()).length).toBeGreaterThan(0);
    expect(buildWhatsAppUrl([])).toContain("584260478368");
    expect(findCari(await getSiteContent())).not.toBeNull();
  });

  it.each(["variable", "base"])("no muestra datos de CARI en un negocio nuevo (%s)", async (source) => {
    if (source === "variable") vi.stubEnv("PUBLIC_CARI_INSTALLATION", "clean");
    else context.clean = true;

    const content = await getSiteContent();
    const catalog = await getCatalog();
    const output = {
      brand: resolveBrand(content),
      content,
      catalog,
      zonas: await getDeliveryZonas(),
      resenas: await getReseñas(),
      whatsapp: buildWhatsAppUrl([]),
      mensaje: buildWhatsAppMessage([]),
      codigo: generatePedidoCodigo(),
      mapa: { ...CITY_CENTER },
      ticket: buildTicketHtml({
        codigo: "PED-1234",
        createdAt: "2026-12-27T12:00:00Z",
        lines: [{ title: "Pizza", qty: 1, price: 8 }],
        totalUsd: 8,
      }),
    };
    expect(findCari(output)).toBeNull();
    expect(catalog.items).toEqual([]);
    expect(output.zonas).toEqual([]);
    expect(output.resenas).toEqual([]);
    expect(output.whatsapp).toBe("");

    const brand = resolveBrand({ "brand.nombre": "Pizza Norte", "brand.whatsapp": "0414-1112233" });
    setInstallationBrand(brand);
    expect(buildWhatsAppUrl([])).toMatch(/^https:\/\/wa\.me\/584141112233\?/);
    expect(defaultOutputBrand().nombre).toBe("Pizza Norte");
  });

  it("genera una instalación sin semillas y exige una base vacía", () => {
    const migrations = readMigrations();
    const seeds = migrations.flatMap((m) => cleanMigration(m).seeds);
    expect(seeds.length).toBeGreaterThan(0);
    expect(findCari(seeds.join("\n"))).not.toBeNull();

    const sql = buildCleanInstallSql({
      business: validateBusiness({ nombre: "Pizza Norte", slug: "pizza-norte" }),
      version: "0.2.0",
      migrations,
    });
    expect(sql.includes("Instalación bloqueada: la base de destino ya contiene tablas")).toBe(true);
    expect(sql.includes("public.instalacion_inicializar")).toBe(true);
    for (const migration of migrations) {
      const cleaned = cleanMigration(migration);
      for (const seed of cleaned.seeds) {
        expect(cleaned.sql).not.toContain(seed.trim());
      }
    }
    // Las funciones pueden insertar datos cuando el dueño configura o importa su negocio.
    const inserts = splitSql(sql)
      .map((statement) => statement.replace(/^(?:\s*--[^\n]*(?:\n|$))*\s*/, ""))
      .filter((statement) => /^insert\s+into\s+public\.(items|categorias|resenas|delivery_zonas|site_content)\b/i.test(statement))
      .map((statement) => statement.slice(0, 120));
    expect(inserts).toEqual([]);
  });

  it("neutraliza los archivos estáticos del build", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "clean-build-"));
    try {
      fs.writeFileSync(path.join(dir, "manifest.webmanifest"), JSON.stringify({ name: "Cari Salty Food" }));
      fs.writeFileSync(path.join(dir, "neutral-icon.svg"), "<svg/>");
      fs.writeFileSync(path.join(dir, "favicon.ico"), "x");
      fs.mkdirSync(path.join(dir, "menu"));
      fs.writeFileSync(path.join(dir, "menu", "cari.jpg"), "x");
      neutralizeBuildOutput(dir);
      expect(findCari(fs.readFileSync(path.join(dir, "manifest.webmanifest"), "utf8"))).toBeNull();
      expect(fs.existsSync(path.join(dir, "menu"))).toBe(false);
      expect(fs.existsSync(path.join(dir, "favicon.ico"))).toBe(false);
      expect(fs.readFileSync(path.join(dir, "favicon.svg"), "utf8")).toBe("<svg/>");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("publicación", () => {
  async function visit(pathname: string, method = "GET") {
    const url = new URL(`http://localhost${pathname}`);
    const request = new Request(url, {
      method,
      headers: state.admin ? { Authorization: "Bearer token" } : {},
    });
    return runInstallationGate(
      { url, request },
      context,
      async () => new Response("tienda", { status: 200 }),
    );
  }

  it("bloquea visitantes y pedidos hasta que el dueño publique", async () => {
    state.configured = true;
    state.installation = { modo: "clean", publicado_at: null };

    const home = await visit("/");
    expect(home.status).toBe(503);
    expect(await home.text()).not.toContain("tienda");
    expect((await visit("/api/pedidos", "POST")).status).toBe(503);
    expect((await visit("/gm")).status).toBe(200);
    const blocked = await checkOrderPublication(new Request("http://localhost/api/pedidos", { method: "POST" }));
    expect(blocked.blocked?.status).toBe(503);

    state.admin = true;
    const preview = await visit("/");
    expect(preview.status).toBe(200);
    expect(preview.headers.get("Cache-Control")).toContain("no-store");
    expect(context.preview).toBe(true);

    state.admin = false;
    context = { clean: false };
    state.installation = { modo: "clean", publicado_at: "2026-12-27T12:00:00Z" };
    expect((await visit("/")).status).toBe(200);
  });

  it("mantiene publicado el negocio original", async () => {
    state.configured = true;
    state.installation = { modo: "cari", publicado_at: "2026-12-27T12:00:00Z" };
    expect((await visit("/")).status).toBe(200);
    expect(context.clean).toBe(false);
  });

  it("cierra un despliegue limpio conectado a una base original", async () => {
    vi.stubEnv("PUBLIC_CARI_INSTALLATION", "clean");
    state.configured = true;
    state.installation = { modo: "cari", publicado_at: "2026-12-27T12:00:00Z" };
    expect((await visit("/")).status).toBe(503);
  });
});

describe("importación CSV del catálogo", () => {
  it("lee la plantilla, comillas y saltos de línea e ignora identificadores", () => {
    const csv = buildCsv(
      ["id", ...CATALOGO_CSV_HEADERS],
      [["id-ajeno", 'Pizza "grande"', "Pizzas", "8.50", "Tomate,\nmozzarella", "", "3", "si", "no", "", ""]],
    );
    const result = parseCatalogoCsv(csv);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.filas[0]).toMatchObject({
        titulo: 'Pizza "grande"',
        categoria: "Pizzas",
        precio: 8.5,
        descripcion: "Tomate,\nmozzarella",
        stock: 3,
        disponible: true,
      });
      expect(result.filas[0]).not.toHaveProperty("id");
    }
  });

  it("acepta punto y coma con decimales", () => {
    const result = parseCatalogoCsv("titulo;categoria;precio\nArepa;Desayunos;2,50\n");
    expect(result.ok && result.filas[0].precio).toBe(2.5);
  });

  it.each([
    "",
    "titulo,precio\nArepa,2",
    "titulo,categoria,precio\nArepa,Desayunos,-1",
    "titulo,categoria,precio\n,Desayunos,2",
    "titulo,categoria,precio,imagen_url\nArepa,Desayunos,2,javascript:alert(1)",
    'titulo,categoria,precio\n"Arepa,Desayunos,2',
    "titulo,categoria,precio\nArepa,Desayunos",
  ])("rechaza un archivo inválido: %s", (csv) => {
    expect(parseCatalogoCsv(csv).ok).toBe(false);
  });
});
