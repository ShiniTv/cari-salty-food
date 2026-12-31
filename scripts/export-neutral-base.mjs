/**
 * Genera una copia autónoma del proyecto sin la marca ni el contenido del negocio original.
 *   npm run base:neutra -- --destino <carpeta> [--nombre <slug>] [--dominio <https url>]
 * El repositorio de origen no se modifica.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { ROOT, isInside, isMain } from "./lib/backup-common.mjs";
import { NEUTRAL_MANIFEST } from "./lib/clean-build.mjs";
import { LEGACY_DIR, NEUTRAL_DIR, createTransformer, findLeaks, shouldCopy } from "./lib/base-neutra-reglas.mjs";
import { NEUTRAL_TEST, neutralCi, neutralGitignore, neutralReadme, sanitizeEnvExample } from "./lib/base-neutra-plantillas.mjs";

const HELP = `Exporta una base neutra del proyecto.

Uso: npm run base:neutra -- --destino <carpeta> [--nombre <slug>] [--dominio <https url>]

  --destino  carpeta nueva o vacía, fuera de este repositorio
  --nombre   identificador del proyecto (predeterminado: base-pedidos)
  --dominio  origen https público, por ejemplo https://pedidos.negocio.com
`;

const REQUIRED = ["package.json", "astro.config.mjs", "src/lib/installation.ts", "scripts/clean-build.mjs", "public/neutral-icon.svg"];

export function parseArgs(args) {
  const opts = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
      continue;
    }
    const m = arg.match(/^--(destino|nombre|dominio)(?:=(.*))?$/s);
    if (!m) throw new Error(`Argumento desconocido: ${arg}\n\n${HELP}`);
    const value = m[2] ?? args[++i];
    if (!value || value.startsWith("--")) throw new Error(`Falta el valor de --${m[1]}.`);
    opts[m[1]] = value;
  }
  return opts;
}

/** @typedef {{ root?: string, destino?: string, nombre?: string, dominio?: string | null, files?: string[] }} NeutralOptions */

/** @param {NeutralOptions} [options] */
export function validateOptions({ destino, nombre = "base-pedidos", dominio } = {}, root = ROOT) {
  if (!destino || !String(destino).trim()) throw new Error(`Indicá --destino.\n\n${HELP}`);
  const target = path.resolve(String(destino));
  if (isInside(root, target)) throw new Error("El destino debe estar fuera de este repositorio.");
  if (isInside(target, root)) throw new Error("El destino no puede contener este repositorio.");
  if (fs.existsSync(target) || isLink(target)) {
    const stat = fs.lstatSync(target);
    if (!stat.isDirectory()) throw new Error(`El destino no es una carpeta común: ${target}`);
    if (fs.readdirSync(target).length) throw new Error(`La carpeta de destino no está vacía: ${target}`);
  }

  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(nombre) || nombre.length > 40) {
    throw new Error("--nombre debe ser un slug de hasta 40 caracteres: minúsculas, números y guiones.");
  }

  let origin = null;
  if (dominio !== undefined && dominio !== null) {
    let url;
    try {
      url = new URL(dominio);
    } catch {
      throw new Error("--dominio debe ser una URL https válida.");
    }
    if (url.protocol !== "https:") throw new Error("--dominio debe usar https.");
    if (url.username || url.password || url.pathname !== "/" || url.search || url.hash || /["'`\\<>\s]/.test(dominio)) {
      throw new Error("--dominio debe contener solo el origen, por ejemplo https://pedidos.negocio.com.");
    }
    origin = url.origin;
  }

  if (findLeaks([["opciones.txt", `${nombre}\n${origin ?? ""}\n${nombre.replaceAll("-", " ")}`]]).length) {
    throw new Error("--nombre y --dominio no pueden usar datos del negocio original.");
  }
  return { target, nombre, dominio: origin };
}

function isLink(file) {
  try {
    return fs.lstatSync(file).isSymbolicLink();
  } catch {
    return false;
  }
}

export function listSourceFiles(root = ROOT) {
  const out = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
  return [...new Set(out.split("\0").filter(Boolean))].sort();
}

function readSource(root, file) {
  const full = path.join(root, file);
  let stat;
  try {
    stat = fs.lstatSync(full);
  } catch {
    return null; // Versionado pero eliminado del árbol de trabajo.
  }
  if (!stat.isFile() || !isInside(root, full)) return null;
  return fs.readFileSync(full, "utf8");
}

const DROPPED_SCRIPTS = new Set(["base:neutra", "preview", "test:e2e", "lhci", "test:coverage"]);

function referencesExist(command, files) {
  for (const m of command.matchAll(/(?:^|[\s=])((?:scripts|tests|src)\/[\w./-]+\.(?:mjs|js|ts))\b/g)) {
    if (!files.has(m[1])) return false;
  }
  return true;
}

function neutralPackage(text, files, nombre) {
  const pkg = JSON.parse(text);
  pkg.name = nombre;
  for (const key of ["repository", "homepage", "author", "bugs", "description", "keywords"]) delete pkg[key];
  const scripts = {};
  for (const [key, command] of Object.entries(pkg.scripts ?? {})) {
    if (DROPPED_SCRIPTS.has(key) || !referencesExist(command, files)) continue;
    scripts[key] = command;
  }
  for (const [key, command] of Object.entries(scripts)) {
    for (const m of command.matchAll(/npm run ([\w:.-]+)/g)) if (!scripts[m[1]]) delete scripts[key];
  }
  pkg.scripts = scripts;
  return JSON.stringify(pkg, null, 2) + "\n";
}

function checkCi(ci, files) {
  const scripts = JSON.parse(files.get("package.json")).scripts;
  for (const m of ci.matchAll(/npm run ([\w:.-]+)/g)) {
    if (!scripts[m[1]]) throw new Error(`El CI copiado llama a «npm run ${m[1]}», que no existe en la copia.`);
  }
  if (!referencesExist(ci.replace(/"/g, " "), files)) throw new Error("El CI copiado llama a un script que no existe en la copia.");
}

/**
 * Arma la copia en memoria sin escribir nada.
 * @param {NeutralOptions} [options]
 */
export function buildNeutralBase({ root = ROOT, nombre = "base-pedidos", dominio = null, files: listed } = {}) {
  const source = listed ?? listSourceFiles(root);
  const transform = createTransformer({ nombre, dominio });
  const missing = source.filter((f) => f.startsWith(LEGACY_DIR) && !source.includes(NEUTRAL_DIR + f.slice(LEGACY_DIR.length)));
  if (missing.length) throw new Error(`Falta la contraparte neutra de: ${missing.join(", ")}`);

  const files = new Map();
  const excluded = [];
  for (const file of source) {
    const content = shouldCopy(file) ? readSource(root, file) : null;
    if (content === null) excluded.push(file);
    else files.set(file, transform(file, content));
  }
  for (const file of REQUIRED) if (!files.has(file)) throw new Error(`Falta el archivo obligatorio ${file}.`);

  files.set("package.json", neutralPackage(files.get("package.json"), files, nombre));
  if (files.has("package-lock.json")) {
    const lock = JSON.parse(files.get("package-lock.json"));
    lock.name = nombre;
    if (lock.packages?.[""]) lock.packages[""].name = nombre;
    files.set("package-lock.json", JSON.stringify(lock, null, 2) + "\n");
  }
  for (const [file, content] of files) {
    if (!file.startsWith(".github/workflows/")) continue;
    const ci = file.endsWith("/ci.yml")
      ? neutralCi(content)
      : content.replace(/docs\/DEPLOYMENT\.md/g, "README.md");
    checkCi(ci, files);
    files.set(file, ci);
  }
  files.set(".gitignore", neutralGitignore(files.get(".gitignore") ?? ""));
  files.set(".env.example", sanitizeEnvExample(readSource(root, ".env.example") ?? "", dominio));
  files.set("public/favicon.svg", files.get("public/neutral-icon.svg"));
  files.set("public/manifest.webmanifest", JSON.stringify(NEUTRAL_MANIFEST, null, 2) + "\n");
  files.set("src/lib/baseNeutraChecks.test.ts", NEUTRAL_TEST);
  const docs = [...files.keys()].filter((f) => f.startsWith("docs/")).sort();
  files.set("README.md", neutralReadme({ nombre, dominio, docs }));

  const leaks = findLeaks(files);
  if (leaks.length) {
    const shown = leaks.slice(0, 60).map((l) => `  ${l.file}:${l.line}  «${l.match}»`);
    throw new Error(
      `Exportación cancelada: se detectaron ${leaks.length} posible(s) fuga(s) de datos del negocio original o secretos.\n` +
        shown.join("\n") +
        (leaks.length > shown.length ? `\n  … y ${leaks.length - shown.length} más` : "") +
        "\nAgregá una regla de neutralización en scripts/lib/base-neutra-reglas.mjs.",
    );
  }
  return { files, excluded };
}

/** @param {NeutralOptions} [options] */
export function exportNeutralBase(options = {}) {
  const root = options.root ?? ROOT;
  const { target, nombre, dominio } = validateOptions(options, root);
  const { files, excluded } = buildNeutralBase({ root, nombre, dominio, files: options.files });
  fs.mkdirSync(target, { recursive: true });
  for (const [file, content] of files) {
    const full = path.join(target, ...file.split("/"));
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, { encoding: "utf8", flag: "wx" });
  }
  return { target, nombre, dominio, written: [...files.keys()], excluded };
}

if (isMain(import.meta.url)) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) console.log(HELP);
    else {
      const result = exportNeutralBase(opts);
      console.log(`Base neutra «${result.nombre}» creada en ${result.target}`);
      console.log(`Archivos escritos: ${result.written.length}. Excluidos del origen: ${result.excluded.length}.`);
      console.log("Sin datos identificables del negocio original.");
      console.log("Siguiente paso: npm ci dentro de esa carpeta. Ver README.md.");
    }
  } catch (error) {
    console.error(`Error: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
