/**
 * Comprueba que las migraciones nuevas sean compatibles con la versión anterior.
 *   node scripts/check-migrations.mjs --base origin/main
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { ROOT, isMain } from "./lib/backup-common.mjs";

const DIR = "supabase/migrations";

export function stripComments(sql) {
  let out = "";
  let i = 0;
  while (i < sql.length) {
    if (sql.startsWith("--", i)) {
      const end = sql.indexOf("\n", i);
      i = end < 0 ? sql.length : end;
    } else if (sql.startsWith("/*", i)) {
      const end = sql.indexOf("*/", i + 2);
      i = end < 0 ? sql.length : end + 2;
      out += " ";
    } else if (sql[i] === "'") {
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === "'" && sql[j + 1] === "'") j += 2;
        else if (sql[j] === "'") {
          j++;
          break;
        } else j++;
      }
      out += "''";
      i = j;
    } else {
      out += sql[i++];
    }
  }
  return out;
}

const RULES = [
  [/\bdrop\s+(table|schema|type|view|materialized\s+view|function|sequence)\b/i, "elimina un objeto existente"],
  [/\bdrop\s+column\b/i, "elimina una columna"],
  [/\balter\s+table\b[\s\S]*\bdrop\s+(?!constraint\b|policy\b|trigger\b|default\b|not\s+null\b|column\b)[a-z_"]/i, "elimina un elemento de una tabla"],
  [/\brename\s+(column\s+)?[\w"]+\s+to\b|\brename\s+to\b/i, "renombra un objeto existente"],
  [/\balter\s+(column\s+)?[\w"]+\s+(set\s+data\s+)?type\b/i, "cambia el tipo de una columna"],
  [/\bset\s+not\s+null\b/i, "convierte una columna en obligatoria"],
  [/\btruncate\b/i, "vacía una tabla"],
];

export function analyzeMigration(name, sql) {
  const errors = [];
  const warnings = [];
  const exception = sql.match(/^\s*--\s*compatibilidad:\s*excepcion\s*-\s*(.{10,})$/im);
  const clean = stripComments(sql);
  const statements = clean.split(";").map((s) => s.trim()).filter(Boolean);

  for (const statement of statements) {
    const normalized = statement.replace(/\s+/g, " ");
    const found = new Set();
    for (const [pattern, message] of RULES) {
      if (pattern.test(normalized)) found.add(message);
    }

    if (/\balter\s+table\b/i.test(normalized)) {
      const additions = normalized.matchAll(/\badd\s+(?:column\s+)?(?:if\s+not\s+exists\s+)?([\w"]+)\s+([^,]+)/gi);
      for (const add of additions) {
        const definition = add[2];
        if (/^(constraint|primary|unique|check|foreign)$/i.test(add[1])) continue;
        if (/\bnot\s+null\b/i.test(definition) && !/\b(default|generated)\b/i.test(definition)) {
          found.add(`agrega la columna obligatoria ${add[1]} sin valor predeterminado`);
        }
      }
    }

    for (const message of found) {
      const text = `${name}: ${message}: ${normalized.slice(0, 160)}`;
      if (exception) warnings.push(`${text} (excepción: ${exception[1].trim()})`);
      else errors.push(text);
    }
  }
  return { errors, warnings };
}

function git(args) {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

export function checkMigrations(base) {
  const errors = [];
  const warnings = [];
  const files = fs.readdirSync(path.join(ROOT, DIR)).filter((f) => f.endsWith(".sql")).sort();
  const versions = new Map();
  for (const file of files) {
    const match = file.match(/^(\d{14})_[a-z0-9_]+\.sql$/);
    if (!match) {
      errors.push(`${file}: nombre inválido; usar AAAAMMDDHHMMSS_descripcion.sql`);
      continue;
    }
    if (versions.has(match[1])) errors.push(`${file}: versión duplicada con ${versions.get(match[1])}`);
    versions.set(match[1], file);
  }

  let changed;
  if (base) {
    const output = git(["diff", "--name-status", "--no-renames", base, "--", DIR]);
    const untracked = git(["ls-files", "--others", "--exclude-standard", "--", DIR]);
    changed = [];
    for (const line of output.split(/\r?\n/).filter(Boolean)) {
      const [status, file] = line.split("\t");
      if (!file?.endsWith(".sql")) continue;
      if (status === "A") changed.push(path.posix.basename(file));
      else errors.push(`${file}: las migraciones ya existentes no se modifican ni se eliminan (estado ${status})`);
    }
    for (const file of untracked.split(/\r?\n/).filter(Boolean)) {
      if (file.endsWith(".sql")) changed.push(path.posix.basename(file));
    }

    const baseFiles = git(["ls-tree", "--name-only", base, "--", `${DIR}/`])
      .split(/\r?\n/)
      .filter((f) => f.endsWith(".sql"))
      .map((f) => path.posix.basename(f))
      .sort();
    const latest = baseFiles.at(-1);
    for (const file of changed) {
      if (latest && file.slice(0, 14) <= latest.slice(0, 14)) {
        errors.push(`${file}: la migración nueva debe ser posterior a ${latest}`);
      }
    }
  } else {
    // Sin base, revisar desde la fase 0; las migraciones históricas quedan intactas.
    changed = files.filter((f) => f >= "20261227000033");
  }

  for (const file of new Set(changed)) {
    const result = analyzeMigration(file, fs.readFileSync(path.join(ROOT, DIR, file), "utf8"));
    errors.push(...result.errors);
    warnings.push(...result.warnings);
  }
  return { errors, warnings, checked: [...new Set(changed)] };
}

if (isMain(import.meta.url)) {
  try {
    const index = process.argv.indexOf("--base");
    let base = index >= 0 ? process.argv[index + 1] : process.env.MIGRATION_BASE;
    if (index >= 0 && !base) throw new Error("--base requiere una referencia de Git.");
    if (base && /^0+$/.test(base)) base = undefined;
    const result = checkMigrations(base);
    for (const warning of result.warnings) console.warn(`Aviso: ${warning}`);
    for (const error of result.errors) console.error(`Error: ${error}`);
    if (result.errors.length) {
      console.error("Ver docs/MIGRACIONES.md.");
      process.exitCode = 1;
    } else {
      console.log(`Migraciones compatibles: ${result.checked.length} revisada(s).`);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
