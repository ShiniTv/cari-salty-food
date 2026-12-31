/**
 * Reglas del exportador de la base neutra: qué se copia, cómo se neutraliza y
 * qué datos identificables se buscan en el resultado. No se incluye en la copia.
 */
import path from "node:path";
import { CARI_DATA_PATTERN, cleanMigration, splitSql } from "./clean-install.mjs";
import { stripComments } from "../check-migrations.mjs";

export const LEGACY_DIR = "src/legado/cari/";
export const NEUTRAL_DIR = "src/legado/neutro/";

// ---------------------------------------------------------------------------
// Selección de archivos
// ---------------------------------------------------------------------------

/** Rutas que nunca se copian, aunque estén versionadas. */
const SENSITIVE = [
  /(^|\/)\.git(\/|$)/i,
  /(^|\/)\.env/i,
  /(^|\/)\.vercel(\/|$)/i,
  /(^|\/)node_modules(\/|$)/i,
  /(^|\/)(dist|\.astro|coverage|test-results|playwright-report|blob-report|\.lighthouseci|\.lighthouse|\.temp)(\/|$)/i,
  /(^|\/)(backups?|respaldos?|dumps?|secrets?|secretos?|credentials?)(\/|$)/i,
  /\.(dump|dump\.enc|enc|bak|backup|old|orig|pem|key|p12|pfx|crt|jks|keystore|sqlite|db|log|zip|tar|gz|7z|rar)$/i,
  /(^|\/)(\.npmrc|\.netrc|\.pgpass|pgpass\.conf|id_rsa[^/]*|id_ed25519[^/]*)$/i,
  /(^|\/)[^/]*(secret|credential|service[-_]?account|backup|respaldo|\.dump)[^/]*\.(json|txt|sql|ya?ml|csv|xlsx|toml|env)$/i,
  /(^|\/)[^/]+\.local(\.[^/]+)?$/i,
];

const ROOT_FILES = new Set([
  ".gitignore",
  ".vscode/extensions.json",
  ".vscode/launch.json",
  "astro.config.mjs",
  "eslint.config.js",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "vercel.json",
  "vitest.config.ts",
  "supabase/config.toml",
  "public/neutral-icon.svg",
  "public/neutral-image.svg",
  ".github/workflows/ci.yml",
  ".github/workflows/backup.yml",
  ".github/workflows/deploy-production.yml",
]);

export const KEPT_SCRIPTS = new Set(
  [
    "backup",
    "check-hydration",
    "check-migrations",
    "clean-build",
    "deployment-gate",
    "install-business",
    "plataforma",
    "rehearse-restore",
    "reset-demo-data",
    "restore",
    "seed-test-data",
    "test-clean-install",
    "test-db",
  ].map((n) => `scripts/${n}.mjs`).concat(
    ["backup-common.mjs", "clean-build.mjs", "clean-install.mjs", "local-supabase.sql"].map((n) => `scripts/lib/${n}`),
  ),
);

export const KEPT_DOCS = new Set(
  [
    "ENTORNOS",
    "INSTALACION_LIMPIA",
    "MIGRACIONES",
    "MODULOS",
    "ONBOARDING_CLIENTE",
    "PAGOS_AUDITORIA",
    "RESPALDOS",
    "SEGURIDAD",
    "SOPORTE_PILOTOS",
    "SUSCRIPCIONES",
  ].map((n) => `docs/${n}.md`),
);

/** Pruebas atadas al modo original o al exportador. */
export const EXCLUDED_TESTS = new Set([
  "src/lib/baseNeutra.test.ts",
  "src/lib/instalacionLimpia.test.ts",
]);

export function isSensitive(file) {
  return SENSITIVE.some((re) => re.test(file));
}

/** Lista de permitidos: lo que no se reconoce no se copia. */
export function shouldCopy(file) {
  if (isSensitive(file)) return false;
  if (ROOT_FILES.has(file) || KEPT_SCRIPTS.has(file) || KEPT_DOCS.has(file)) return true;
  if (/^supabase\/(migrations|tests)\/[^/]+\.sql$/.test(file)) return true;
  if (!file.startsWith("src/")) return false;
  if (file.startsWith("src/assets/") || file.startsWith(LEGACY_DIR) || EXCLUDED_TESTS.has(file)) return false;
  // Los archivos ocultos y los formatos ajenos al código fuente quedan fuera.
  if (file.split("/").some((part) => part.startsWith("."))) return false;
  return /\.(ts|tsx|mts|mjs|js|jsx|astro|css|json)$/.test(file);
}

// ---------------------------------------------------------------------------
// Búsqueda de datos identificables
// ---------------------------------------------------------------------------

/** Refs de proyectos Supabase del negocio original. Hoy ninguno está versionado. */
export const LEGACY_SUPABASE_REFS = [];

const EXTRA_PATTERN = [
  "cari[-_ .]?salty",
  "salty ?food",
  "bakery & salty",
  "san fernando",
  "\\bapure\\b",
  "047[- .]?83[- .]?68",
  "cementerio viejo",
  "isaacphotooo",
  "maylis",
  "mariex",
  "sofi\\.comeria",
  "losmarquitosve",
  "shinitv",
  "ser[aá]s un poco",
  "inversiones cari",
  "@cari\\.",
  "7\\.8836[0-9]*|-67\\.47[0-9]*",
  "\\bcari(?:-\\d|\\d)",
  ...LEGACY_SUPABASE_REFS,
].join("|");

const DATA_RE = new RegExp(`${CARI_DATA_PATTERN}|${EXTRA_PATTERN}`, "i");
// Mención suelta de la marca. Quedan fuera identificadores internos: cari-clase, cari:evento,
// CARI_ENV, CariIcon, __cariX, cari.ratelimit.context.
const WORD_RE = /(?:(?<![\w$])|(?<=\\n))(?:cari|Cari)(?![\w$]|[-:][a-z]|[a-zA-Z0-9]|\.ratelimit)|(?<![A-Za-z0-9_$])CARI(?![\w$])/;

const SECRET_RES = [
  /-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/,
  /\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{20,}/,
  /\bsb_secret_[A-Za-z0-9_-]{16,}/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/,
  /\bgithub_pat_[A-Za-z0-9_]{30,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bpostgres(?:ql)?:\/\/[^:\s"'`$<]+:(?!postgres@|x@|pass(?:word)?@|clave@|\[)[^@\s"'`$<[]{8,}@[a-z0-9.-]*supabase/i,
];

/** Excepciones deliberadas. Cada una se limita a archivos y fragmentos concretos. */
export const SCAN_EXCEPTIONS = [
  {
    files: ["supabase/migrations/20261227000040_instalacion_limpia.sql"],
    pattern: /'cari'/g,
    reason: "Valor interno del estado previo a la inicialización en public.instalacion.modo; lo exigen el esquema y el instalador.",
  },
  {
    files: ["src/lib/supabase/database.types.ts", "src/components/gm/InstalacionPanel.tsx"],
    pattern: /modo\??: "cari"/g,
    reason: "Tipo de TypeScript que refleja el valor interno de public.instalacion.modo.",
  },
  {
    files: ["src/lib/environmentGuard.mjs"],
    pattern: /\bcari\b/g,
    reason: "Variable local que contiene el valor de CARI_ENV.",
  },
];

function allowed(file, line) {
  let out = line;
  for (const ex of SCAN_EXCEPTIONS) {
    if (ex.files.includes(file)) out = out.replace(ex.pattern, "");
  }
  return out;
}

/** Devuelve las fugas encontradas en un conjunto de archivos. */
export function findLeaks(files) {
  const leaks = [];
  for (const [file, content] of files) {
    const nameHit = file.match(DATA_RE) || file.match(WORD_RE);
    if (nameHit) leaks.push({ file, line: 0, match: nameHit[0] });
    if (file === "package-lock.json") {
      const head = content.split("\n").slice(0, 12).join("\n");
      const hit = head.match(DATA_RE);
      if (hit) leaks.push({ file, line: 2, match: hit[0] });
      continue;
    }
    const lines = content.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (SECRET_RES.some((re) => re.test(line))) {
        leaks.push({ file, line: i + 1, match: "posible secreto" });
        continue;
      }
      const text = allowed(file, line);
      const hit = text.match(DATA_RE) || text.match(WORD_RE);
      if (hit) leaks.push({ file, line: i + 1, match: hit[0] });
    }
  }
  return leaks;
}

// ---------------------------------------------------------------------------
// Transformaciones
// ---------------------------------------------------------------------------

const NAME = "Nuevo negocio";
const IMG = "/neutral-image.svg";

/** Sustitución obligatoria: si el código cambió, la exportación se detiene. */
function must(find, replace) {
  return { find, replace, required: true };
}
function cut(start, end, replace) {
  return {
    replace,
    required: true,
    find: `${start.trim()}…`,
    apply(text) {
      const a = text.indexOf(start);
      const b = a === -1 ? -1 : text.indexOf(end, a + start.length);
      if (b === -1) return text;
      return text.slice(0, a) + replace + text.slice(b + end.length);
    },
  };
}
const emptyMap = (name) => [new RegExp(`(const ${name}\\b[^=]*= )\\{[\\s\\S]*?\\n\\};`), "$1{};"];

/** Cambios por archivo. Un par simple [buscar, reemplazar] es opcional. */
function perFile({ nombre, dominio }) {
  const fallbackOrigin = dominio || "http://localhost";
  return {
    "src/lib/installation.ts": [
      cut("/**\n * Modo de instalación.", "*/", "/** Modo de instalación. Esta base funciona siempre en modo clean. */"),
      cut("function configuredMode(): string {", "\n}\n", 'function configuredMode(): string {\n  // Base neutra: el modo limpio está fijo, sin depender de variables de entorno.\n  return "clean";\n}\n'),
      must('return mode !== "" && mode !== "cari";', 'return mode === "clean";'),
      [/^ *\/\/ Un valor desconocido[^\n]*\n/m, ""],
    ],
    "scripts/clean-build.mjs": [
      must(
        /^[\s\S]*$/,
        `import path from "node:path";
import { neutralizeBuildOutput } from "./lib/clean-build.mjs";

for (const dir of ["dist/client", ".vercel/output/static"]) {
  neutralizeBuildOutput(path.join(process.cwd(), dir));
}
console.log("Archivos públicos neutralizados para la instalación limpia.");
`,
      ),
    ],
    "astro.config.mjs": [
      cut("/** @param {string} mode */\nfunction installationMode", 'initialMode !== "cari";', "/** Base neutra: el modo limpio está siempre activo. */\nconst cleanBuild = true;"),
      must('site: "https://carisaltyfood.com"', `site: ${JSON.stringify(dominio || "https://example.com")}`),
    ],
    "supabase/config.toml": [[/project_id\s*=\s*"[^"]*"/, `project_id = "${nombre}"`]],
    "src/lib/siteUrl.ts": [
      [": \"https://carisaltyfood.com\";", `: "${fallbackOrigin}";`],
      ['? "http://localhost" :', `? "${fallbackOrigin}" :`],
    ],
    "src/lib/staffUsers.ts": [['["cari", "salty", "burger",', '["mesa", "plato", "sabor",']],
    "src/components/staff/StaffHeader.tsx": [
      ['isCleanInstallation() || name.trim().toLowerCase() !== "cari salty food"', 'isCleanInstallation() || name.trim() !== ""'],
      [': "cari"}', ': ""}'],
    ],
    "src/components/ui/Footer.astro": [[">cari</p>", ">{brand.nombre}</p>"]],
    "src/pages/design-system.astro": [
      ['"Design System — Cari"', '"Design System"'],
      ["cari script", "Pacifico script"],
      [" Ver PRODUCT.md y DESIGN.md.", ""],
      [", street-food ready.", "."],
    ],
    "src/pages/nosotros.astro": [
      cut("  ) : (\n    <>\n  {/* 1 — Hero", "\n    </>\n  )}", "  ) : null}"),
      ['const cocinaImg = content["media.nosotros_cocina"] || mediaFallback("/media/burger-hands.jpg");\n', ""],
      [": carne 100% de res, pan brioche y street food hecha al momento con", " con"],
    ],
    "src/pages/menu.astro": [
      ['<><span class="text-white">Cari</span><span class="text-[var(--color-orange)]">Burgers</span></>', '<span class="text-white">{brand.nombre}</span>'],
      [": burgers, hot dogs, salchipapas, raciones y bebidas con", " con"],
    ],
    "src/components/sections/Hero.astro": [
      cut("      ) : (\n        <>\n", "        </>\n      )}", "      ) : null}"),
      ["Hamburguesas y comida callejera de", "Comida de"],
    ],
    "src/layouts/Layout.astro": [
      ["Burgers, hot dogs y street food en", "Pedidos en línea en"],
      [" — Burgers #1 en", " en"],
      ['["Comida venezolana", "Burgers", "Hot Dogs", "Street Food"]', '["Comida venezolana"]'],
    ],
    "src/pages/index.astro": [
      [" — Burgers #1 en", " en"],
      ["Pedí burgers, hot dogs y street food con", "Pedí con"],
    ],
    "src/components/sections/SocialProof.astro": [
      cut("  : [\n      { img: gallery[1]", "\n    ];", "  : [];"),
      ["el crunch del día", "las novedades"],
    ],
    "src/components/sections/Reviews.astro": [
      ["quienes ya probaron las burgers #1 de la ciudad", "nuestros clientes"],
      ["pruebes las burgers #1 de la ciudad", "pruebes nuestro menú"],
    ],
    "src/components/sections/Categories.astro": [
      emptyMap("CAT_IMG"),
      emptyMap("TAGLINES"),
      ["Encontrá la combinación perfecta de sabor, crunch y felicidad.", "Explorá nuestro menú y encontrá algo para cada gusto."],
    ],
    "src/components/sections/Featured.astro": [["Listos para el crunch.", "Listos para disfrutar."]],
    "src/components/search/GlobalSearch.tsx": [["Buscá burgers, bebidas, extras…", "Buscá en el menú…"]],
    "src/components/sections/MenuCatalog.tsx": [
      emptyMap("CAT_SKIN"),
      emptyMap("CAT_IMG"),
      emptyMap("CAT_KICKER"),
      [/\/\*\* Desktop: burgers[^\n]*\n/, ""],
      [/(const LEFT_IDS[^=]*= )\[[^\]]*\]/, "$1[]"],
      [" (Salchi|papas, Hot|Dogs, Cari|Burgers)", ""],
    ],
    "src/components/gm/GmApp.tsx": [
      emptyMap("CAT_PHOTO_FALLBACK"),
      emptyMap("CAT_TAGLINES"),
      ['"Creadores de las burgers #1 de la ciudad"', '""'],
      ['"Aquí serás un poco FELIZ"', '""'],
      ['{CAT_TAGLINES[cat.id] || "Imperdible"}', '{CAT_TAGLINES[cat.id] || "Ver menú"}'],
    ],
    "src/components/gm/MarcaPanel.tsx": [['"Ej: burgers & grill"', '"Ej: cocina casera"']],

    // Instalador
    "scripts/lib/clean-install.mjs": [
      ["/**\n * Genera la instalación limpia a partir de las migraciones existentes,\n * sin modificar los archivos originales que usa CARI.\n */", "/** Genera la instalación limpia a partir de las migraciones. */"],
      ["sin semillas de CARI", "sin semillas"],
      must(/export const CARI_DATA_PATTERN[\s\S]*?\n\$scan\$;\n`;\n}\n/, "/** La base neutra no contiene datos de un negocio anterior que buscar. */\nexport function cariScanSql() {\n  return \"select 1;\";\n}\n"),
    ],
    "scripts/install-business.mjs": [
      ["sin datos de CARI.", "en modo clean."],
      ["las semillas históricas de CARI", "las semillas retiradas (normalmente ninguna)"],
      ["Semillas históricas exclusivas de CARI.", "Semillas retiradas de las migraciones."],
      ["No se detectaron datos de CARI.", "Instalación verificada."],
      ["Se creará el esquema sin semillas de CARI.", "Se creará el esquema sin datos iniciales."],
    ],
    "scripts/test-clean-install.mjs": [["sin datos de CARI", "sin datos iniciales"]],

    // Documentación
    "docs/INSTALACION_LIMPIA.md": [
      [" El negocio original conserva su comportamiento cuando no se define otra configuración.", ""],
      [/^\| `PUBLIC_CARI_INSTALLATION=clean` \|.*$/m, "| `PUBLIC_CARI_INSTALLATION` | No es necesaria: esta base funciona siempre en modo `clean`. |"],
      [/^La tabla `public\.instalacion` también identifica el modo\..*$/m, "La tabla `public.instalacion` registra el modo y el estado de publicación. Hasta ejecutar el instalador, el sitio permanece cerrado."],
      [/El instalador genera una copia de las migraciones sin las semillas de CARI y la ejecuta en una sola transacción\. Los archivos históricos de `supabase\/migrations\/` no cambian\./, "El instalador ejecuta las migraciones de `supabase/migrations/` en una sola transacción."],
      ["instalarse sobre CARI ni sobre otro cliente existente", "instalarse sobre otro cliente existente"],
      [" `--export-seeds <archivo>` exporta por separado las semillas históricas de CARI.", ""],
    ],
    "docs/ONBOARDING_CLIENTE.md": [
      [/ Instalar el esquema sin datos de CARI con el instalador de (\[[^\]]+\]\([^)]+\))\..*$/m, " Instalar el esquema con el instalador de $1. No aplicar las migraciones manualmente: el instalador registra el negocio y lo deja sin publicar."],
    ],
    "docs/ENTORNOS.md": [
      ["cari-staging", "negocio-staging"],
      ["2. Aplicar las migraciones de `supabase/migrations/` a ese proyecto.", "2. Instalar el esquema en ese proyecto con `npm run install:business`."],
      ["Las migraciones iniciales también contienen el catálogo inicial de CARI; el entorno", "El entorno"],
    ],
    "docs/RESPALDOS.md": [["cari-respaldos", "negocio-respaldos"]],

    // Pruebas
    "src/lib/orders.test.ts": [
      ['import { buildWhatsAppMessage, buildWhatsAppUrl } from "./whatsapp";', 'import { buildWhatsAppMessage, buildWhatsAppUrl } from "./whatsapp";\nimport { resolveBrand } from "./brand";\nimport { setInstallationBrand } from "./installation";'],
      [
        '    const url = buildWhatsAppUrl(lines);\n    expect(url.startsWith("https://wa.me/584260478368?text=")).toBe(true);',
        '    expect(buildWhatsAppUrl(lines)).toBe("");\n    setInstallationBrand(resolveBrand({ "brand.whatsapp": "0412-5551234" }));\n    const url = buildWhatsAppUrl(lines);\n    expect(url.startsWith("https://wa.me/584125551234?text=")).toBe(true);',
      ],
      ["/^CARI-", "/^PED-"],
      ["CARI-XXXX", "PED-XXXX"],
    ],
    "src/lib/portalPrivacy.test.ts": [["/^CARI-", "/^PED-"], ["accepts CARI format", "accepts PED format"]],
    "src/lib/brand.test.ts": [['toBe("CARI")', 'toBe("PED")'], ['"Cari Salty Food"', `"${NAME}"`]],
    "src/lib/cupones.test.ts": [['"  cari 10 "', '"  demo 10 "']],
    "supabase/tests/operaciones.sql": [[
      "insert into public.items(id, categoria, titulo, precio, stock)\nvalues ('e2e-sql-item', 'burgers',",
      "insert into public.categorias(id, nombre, orden) values ('e2e-sql-categoria', 'Categoría SQL', 1);\n" +
        "insert into public.items(id, categoria, titulo, precio, stock)\nvalues ('e2e-sql-item', 'e2e-sql-categoria',",
    ]],
    "supabase/tests/suscripciones.sql": [[
      "insert into public.items(id, categoria, titulo, precio, disponible, disponible_manual, stock)\n",
      "insert into public.categorias(id, nombre, orden) values ('saas-categoria', 'Categoría SQL', 1);\n" +
        "insert into public.items(id, categoria, titulo, precio, disponible, disponible_manual, stock)\n",
    ]],
  };
}

/** Reemplazos globales sobre el código de la aplicación y los scripts. */
function common(text) {
  return text
    .replace(/Cari Salty Food|cari salty food/g, NAME)
    .replace(/"bakery & salty"/g, '""')
    .replace(/Ej: Inversiones Cari, C\.A\./g, "Ej: Inversiones Ejemplo, C.A.")
    .replace(/carisaltyfood\.com/g, "ejemplo.com")
    .replace(/cari-five\.vercel\.app/g, "negocio.vercel.app")
    .replace(/@cari\.saltyfood/g, "@negocio")
    .replace(/584260478368/g, "584120000000")
    .replace(/0426(-?)0478368/g, "0412$10000000")
    .replace(/"CARI"/g, '"PED"')
    .replace(/\bCARI-(?=[A-Z0-9$])/g, "PED-")
    .replace(/businessName\("(?:cari|Cari)"\)/g, `businessName("${NAME}")`)
    .replace(/(\?[^:\n]+: )"cari"/g, `$1"${NAME}"`)
    .replace(/Gracias por elegir Cari\./g, "Gracias por elegirnos.")
    .replace(/Inversiones Cari|INVERSIONES CARI/g, (m) => (m === m.toUpperCase() ? "INVERSIONES DEMO" : "Inversiones Demo"))
    .replace(/Cari(?= (?:contrast|orange))/g, "brand");
}

function fixtures(text) {
  // "Taco"/"DEMO" tienen el mismo largo que el original para no alterar pruebas de longitud.
  // Desplazar un grado el par de coordenadas conserva distancias y redondeos.
  const shifted = /-67\.4\d/.test(text) ? text.replace(/\b7\.88(\d*)/g, "8.88$1").replace(/-67\.4(\d*)/g, "-66.4$1") : text;
  return shifted
    .replace(/Cari Salty Food/g, "Demo Resto Casa")
    .replace(/carisaltyfood/gi, "demoalimentos")
    .replace(/(426-?)0478368/g, "$15558368")
    .replace(/cari-papas-/g, "taco-papas-")
    .replace(/(?<![A-Za-z_])cari-(?=[a-z0-9]{4}(?![\w-]))/g, (m) => (/^cari-(cart|live)$/.test(m) ? m : "demo-"))
    .replace(/(?:(?<=\\n)|(?<![A-Za-z_]))(CARI|Cari|cari)(?![A-Za-z_]|[-:][a-z])/g, (m) =>
      m === "CARI" ? "DEMO" : m === "Cari" ? "Taco" : "taco");
}

function applyRules(file, text, rules) {
  let out = text;
  for (const rule of rules) {
    const { find, replace, required, apply } = Array.isArray(rule) ? { find: rule[0], replace: rule[1] } : rule;
    let next;
    if (apply) next = apply(out);
    else if (typeof find === "string") next = out.split(find).join(replace);
    else next = out.replace(find, replace);
    if (required && (next === out || (typeof find === "string" && !apply && !out.includes(find)))) {
      throw new Error(`No se pudo transformar ${file}: no se encontró «${String(find)}». Actualizá scripts/lib/base-neutra-reglas.mjs.`);
    }
    out = next;
  }
  return out;
}

const SQL_COMMENT_NOISE = /\bcari\b|salty|instagram|\/media\/|@\w/i;

/** Migración para la copia: sin semillas y conservando sus transacciones propias. */
export function neutralizeMigration(name, sql) {
  const kept = splitSql(sql).map((statement) => {
    const body = stripComments(statement).trim();
    if (/^(begin|start\s+transaction|commit)\s*;$/i.test(body)) return statement;
    return cleanMigration({ name, sql: statement }).sql;
  });
  let out = kept
    .join("")
    .split("\n")
    .filter((line) => !(/^\s*--/.test(line) && !/compatibilidad:/i.test(line) && SQL_COMMENT_NOISE.test(line)))
    .join("\n")
    .replace(/'CARI-'/g, "'PED-'");
  if (!stripComments(out).trim()) {
    out = "select 1; -- Versión conservada para mantener el historial de migraciones.\n";
  }
  return out.replace(/^\n+/, "");
}

function cleanDocLinks(text) {
  return text.replace(/\[([^\]]+)\]\((?:\.\/)?([A-Z0-9_-]+\.md)(?:#[^)]*)?\)/g, (m, label, target) =>
    KEPT_DOCS.has(`docs/${target}`) ? m : label,
  );
}

export function createTransformer(options) {
  const rules = perFile(options);
  return function transform(file, original) {
    const crlf = original.includes("\r\n");
    let text = original.replace(/\r\n/g, "\n");
    const before = text;

    if (file.startsWith("supabase/migrations/")) {
      text = neutralizeMigration(path.posix.basename(file), text.replace(/^\uFEFF/, ""));
    } else if (file.startsWith("supabase/tests/")) {
      if (rules[file]) text = applyRules(file, text, rules[file]);
      text = text.replace(/organización CARI/g, "organización predeterminada").replace(/\bde CARI\b/g, "de la organización inicial").replace(/\bCARI-/g, "PED-");
    } else if (file !== "package-lock.json" && file !== "package.json") {
      if (rules[file]) text = applyRules(file, text, rules[file]);
      if (file.startsWith("src/")) text = text.split("legado/cari/").join("legado/neutro/");
      if (file.endsWith(".test.ts")) {
        text = fixtures(text.replace(/cari-five\.vercel\.app/g, "negocio.vercel.app").replace(/`CARI-/g, "`DEMO-"));
      } else {
        text = common(text);
        if (file.startsWith("src/")) {
          text = text.replace(/(["'`])\/media\/[\w-]+\.(?:avif|jpe?g|png|webp)\1/g, `$1${IMG}$1`);
        }
        if (file.endsWith(".md")) text = cleanDocLinks(text);
      }
    }
    if (text === before) return original;
    return crlf ? text.replace(/\n/g, "\r\n") : text;
  };
}
