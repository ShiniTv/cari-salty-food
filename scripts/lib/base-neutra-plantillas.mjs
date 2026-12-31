/** Archivos generados dentro de la copia neutra. No se incluye en la copia. */

export const CI_HEAD = `name: CI

on:
  push:
    branches: [main]
  pull_request:
  workflow_dispatch:

permissions:
  contents: read

jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - run: npm run typecheck
      - run: npm run lint
      - run: npm run test:unit
      - run: npm run build
      - run: npm audit --omit=dev --audit-level=high

`;

/** Conserva los trabajos de base de datos y la compuerta final del CI original. */
export function neutralCi(original) {
  const text = original.replace(/\r\n/g, "\n");
  const start = text.search(/^ {2}database:\n/m);
  if (start === -1) throw new Error("No se encontró el trabajo «database» en .github/workflows/ci.yml.");
  return CI_HEAD + text.slice(start);
}

/** .gitignore original más los archivos .env de ejemplo. */
export function neutralGitignore(original) {
  const text = original.replace(/\r\n/g, "\n").trimEnd();
  return `${text}\n\n# La plantilla de variables sí se versiona.\n!.env.example\ncoverage/\n`;
}

const SAFE_ENV_VALUES = new Set(["3000", "true", "supabase", "clean"]);

/** Conserva nombres y comentarios; vacía cualquier valor que no sea un ejemplo inocuo. */
export function sanitizeEnvExample(original, dominio) {
  const kept = [];
  const source = original.replace(/\r\n/g, "\n").split("# --- Instalación de un negocio nuevo")[0];
  for (const line of source.split("\n")) {
    const m = line.match(/^(#\s*)?([A-Z][A-Z0-9_]*)=(.*)$/);
    if (!m) {
      if (line.trim() === "" || line.startsWith("#")) kept.push(line.replace(/\s*\(docs\/DEPLOYMENT\.md\)/, ""));
      continue;
    }
    const [, comment = "", key, value] = m;
    if (/^GM_TEST_|^PUBLIC_CARI_INSTALLATION$|^PUBLIC_SITE_URL$/.test(key)) {
      if (kept.at(-1)?.startsWith("# E2E only")) kept.pop();
      continue;
    }
    if (key === "CARI_GITHUB_REPOSITORY") kept.push(`${comment}${key}=usuario/repositorio`);
    else if (key === "BACKUP_DIR") kept.push(`${comment}${key}=D:/respaldos/principal`);
    else if (key === "BACKUP_COPY_DIR") kept.push(`${comment}${key}=E:/respaldos/externa`);
    else kept.push(`${comment}${key}=${SAFE_ENV_VALUES.has(value.trim()) ? value.trim() : ""}`);
  }
  return `# Esta base funciona siempre en modo clean.
# URL pública del negocio.
PUBLIC_SITE_URL=${dominio || ""}

${kept.join("\n").trim()}

# --- Instalación del negocio (docs/INSTALACION_LIMPIA.md) ---
# Solo en la terminal del instalador:
# INSTALL_DATABASE_URL=
# INSTALL_ALLOW_REMOTE=
`;
}

export function neutralReadme({ nombre, dominio, docs }) {
  return `# ${nombre}

Plataforma de pedidos, punto de venta y administración para un negocio de comida. Está construida con Astro (SSR en Vercel), React, Tailwind y Supabase.

Este proyecto es una base neutra: no incluye marca, catálogo, reseñas, zonas de entrega ni fotos. Siempre funciona en modo de instalación limpia.

Sitio configurado en \`astro.config.mjs\`: ${dominio || "https://example.com (reemplazarlo por el dominio real)"}.

## Primeros pasos

\`\`\`bash
npm ci
cp .env.example .env.local
npm run dev
\`\`\`

Sin una base de datos instalada, el sitio muestra una página de espera. Para instalar el negocio, seguí [docs/INSTALACION_LIMPIA.md](docs/INSTALACION_LIMPIA.md):

\`\`\`bash
# Definí antes INSTALL_DATABASE_URL en la terminal.
npm run install:business -- --nombre "Mi negocio" --slug ${nombre}
\`\`\`

Después, el dueño configura la marca, los pagos, los horarios y el catálogo en \`/gm?tab=instalacion\`.

## Comandos

| Comando | Uso |
|---|---|
| \`npm run typecheck\`, \`npm run lint\`, \`npm run test:unit\` | Verificaciones locales |
| \`npm run build\` | Build de producción |
| \`npm run test:staff\` | Comprueba que las pantallas del personal cargan (requiere el servidor de desarrollo) |
| \`npm run check:migrations\` | Compatibilidad de migraciones |
| \`npm run test:db\`, \`npm run test:clean-install\` | Pruebas contra PostgreSQL local (\`TEST_DATABASE_URL\`) |
| \`npm run test:restore\` | Ensayo de respaldo y restauración |

## Convenciones

- Usar los tokens de \`src/styles/tokens.css\`.
- Los precios se recalculan siempre en el servidor. La clave \`SUPABASE_SERVICE_ROLE_KEY\` nunca llega al navegador.
- Los pedidos del POS entran por \`POST /api/pos/pedidos\`. El límite real de permisos es RLS.
- Leaflet se carga solo con importación dinámica.
- Las migraciones integradas no se modifican; aplicá las nuevas con \`npm run install:business -- --upgrade\`.

## Identificadores internos

Quedan nombres técnicos heredados con un mismo prefijo: componentes como \`CariIcon\`, clases CSS como \`cari-toast\`, eventos, claves de almacenamiento local, variables de entorno \`CARI_*\`, nombres de funciones y restricciones, la firma interna de los respaldos y el valor interno de \`public.instalacion.modo\` previo a la inicialización. No se muestran a los clientes y se conservan por compatibilidad.

## Documentación

${docs.map((d) => `- [${d.replace(/^docs\//, "").replace(/\.md$/, "")}](${d})`).join("\n")}
`;
}

export const NEUTRAL_TEST = `// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveBrand } from "./brand";
import { getCatalog, getDeliveryZonas, getReseñas } from "./catalog";
import { deploymentRequestsClean, isCleanInstallation, registerInstallationContext } from "./installation";
import { buildWhatsAppUrl } from "./whatsapp";
import { generatePedidoCodigo } from "./orders";
import { CITY_CENTER } from "./geo";
import { parseCatalogoCsv } from "./catalogoCsv";
import { SITE } from "../data/site";

import { buildCleanInstallSql, readMigrations, validateBusiness } from "../../scripts/lib/clean-install.mjs";

beforeEach(() => {
  for (const key of ["PUBLIC_SUPABASE_URL", "SUPABASE_URL", "PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"]) {
    vi.stubEnv(key, "");
  }
  vi.stubEnv("PUBLIC_CARI_INSTALLATION", "");
  registerInstallationContext(() => ({ clean: false }));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("base neutra", () => {
  it("trabaja en modo limpio sin configuración", () => {
    expect(deploymentRequestsClean()).toBe(true);
    expect(isCleanInstallation()).toBe(true);
  });

  it("no incluye datos de otro negocio", async () => {
    expect(resolveBrand()).toMatchObject({ nombre: "Nuevo negocio", whatsappE164: "", direccion: "" });
    expect(SITE.whatsappUrl).toBe("");
    expect(await getCatalog()).toEqual({ categories: [], items: [] });
    expect(await getDeliveryZonas()).toEqual([]);
    expect(await getReseñas()).toEqual([]);
    expect(buildWhatsAppUrl([])).toBe("");
    expect(generatePedidoCodigo()).toMatch(/^PED-/);
    expect({ ...CITY_CENTER }).toEqual({ lat: 8, lng: -66 });
  });

  it("genera el SQL de instalación", () => {
    const migrations = readMigrations();
    expect(migrations.length).toBeGreaterThan(0);
    const sql = buildCleanInstallSql({
      business: validateBusiness({ nombre: "Pizza Norte", slug: "pizza-norte" }),
      version: "0.0.0",
      migrations,
    });
    expect(sql.includes("public.instalacion_inicializar")).toBe(true);
  });

  it("acepta la importación CSV del catálogo", () => {
    const result = parseCatalogoCsv("titulo;categoria;precio\\nArepa;Desayunos;2,50\\n");
    expect(result.ok && result.filas[0].precio).toBe(2.5);
  });
});
`;
