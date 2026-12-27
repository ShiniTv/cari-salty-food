/**
 * Verifica o restaura un respaldo cifrado en un entorno local o de pruebas.
 *
 *   node scripts/restore.mjs <directorio>
 *   node scripts/restore.mjs <directorio> --yes --confirm <identificador-destino>
 *
 * Opciones:
 *   --supabase   restaura la base en un proyecto Supabase nuevo (conserva sus esquemas administrados)
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { assertTestDataTarget, supabaseProjectId } from "../src/lib/environmentGuard.mjs";
import {
  decryptFile,
  isMain,
  passphrase,
  pgBin,
  pgEnv,
  readEncryptedJson,
  required,
  run,
  sha256,
  sha256File,
  withTemp,
} from "./lib/backup-common.mjs";
import { listStorageObjects } from "./backup.mjs";

function targetEnv(env) {
  return {
    CARI_ENV: env.CARI_ENV,
    VERCEL_ENV: env.VERCEL_ENV,
    VERCEL_TARGET_ENV: env.VERCEL_TARGET_ENV,
    CARI_PRODUCTION_SUPABASE_REFS: env.CARI_PRODUCTION_SUPABASE_REFS,
    CARI_TEST_SUPABASE_REFS: env.CARI_TEST_SUPABASE_REFS,
  };
}

function confirmTarget(target, options) {
  if (options.confirm !== target) {
    throw new Error(`Confirmación incorrecta. Para restaurar usá --yes --confirm ${target}`);
  }
}

/**
 * Analiza una línea de pg_restore --list.
 * Formato: <id>; <oid> <oid> <DESCRIPCIÓN> <esquema> <nombre> <propietario>
 */
const DESCRIPTIONS = [
  "TABLE DATA",
  "SEQUENCE SET",
  "SEQUENCE OWNED BY",
  "FK CONSTRAINT",
  "DEFAULT ACL",
  "MATERIALIZED VIEW DATA",
  "MATERIALIZED VIEW",
  "CHECK CONSTRAINT",
  "CONSTRAINT",
  "TABLE ATTACH",
  "INDEX ATTACH",
  "TRIGGER",
  "POLICY",
  "ROW SECURITY",
  "TABLE",
  "SEQUENCE",
  "INDEX",
  "VIEW",
  "FUNCTION",
  "PROCEDURE",
  "AGGREGATE",
  "TYPE",
  "DOMAIN",
  "ACL",
  "COMMENT",
  "SCHEMA",
  "EXTENSION",
  "PUBLICATION TABLE",
  "PUBLICATION",
  "RULE",
].sort((a, b) => b.length - a.length);

export function parseTocLine(line) {
  if (!line.trim() || line.startsWith(";")) return null;
  const match = line.match(/^\d+;\s+\d+\s+\d+\s+(.*)$/);
  if (!match) throw new Error(`Entrada de respaldo no reconocida: ${line}`);
  const rest = match[1];
  const description = DESCRIPTIONS.find((d) => rest === d || rest.startsWith(`${d} `));
  if (!description) return { description: rest.split(" ")[0], schema: null, rest };
  const tail = rest.slice(description.length).trim();
  return { description, schema: tail.split(/\s+/)[0], rest: tail };
}

export function selectSupabaseToc(toc) {
  const selected = [];
  for (const line of toc.split(/\r?\n/)) {
    const entry = parseTocLine(line);
    if (!entry) continue;
    const { description, schema, rest } = entry;

    if (description === "SCHEMA") {
      if (schema === "supabase_migrations") selected.push(line);
      continue;
    }
    if (description === "COMMENT" && /^(SCHEMA|EXTENSION)\s/.test(rest)) continue;
    if (description === "EXTENSION") continue;

    if (schema === "public" || schema === "supabase_migrations") {
      selected.push(line);
      continue;
    }

    if (schema === "auth") {
      // Conserva usuarios e identidades; las sesiones y tokens no son necesarios para recuperar.
      if (
        ["TABLE DATA", "SEQUENCE SET"].includes(description) &&
        /^auth\s+(users|identities|mfa_factors|mfa_amr_claims)\b/.test(rest)
      ) {
        if (description === "TABLE DATA" && /^auth\s+mfa_amr_claims\b/.test(rest)) continue;
        selected.push(line);
      } else if (["TRIGGER", "POLICY"].includes(description)) {
        selected.push(line);
      }
      continue;
    }

    if (schema === "storage") {
      // Los buckets y archivos se restauran mediante la API de Storage.
      if (["TRIGGER", "POLICY"].includes(description)) selected.push(line);
    }
  }
  return selected.join("\n") + "\n";
}

async function sql(dbEnv, query, env) {
  const result = await run(pgBin("psql", env), ["-X", "-At", "-v", "ON_ERROR_STOP=1", "-c", query], { env: dbEnv });
  return result.stdout.trim();
}

async function restoreDatabase(dir, manifest, tmp, secret, options, env) {
  const dump = path.join(tmp, "database.dump");
  await decryptFile(path.join(dir, "database.dump.enc"), dump, secret);
  if ((await sha256File(dump)) !== manifest.sha256) throw new Error("La suma de verificación de la base no coincide.");
  const { stdout: toc } = await run(pgBin("pg_restore", env), ["--list", dump], { env });

  if (!options.apply) {
    const target = env.RESTORE_DATABASE_URL ? supabaseProjectId(env.RESTORE_DATABASE_URL) : null;
    return { verified: true, kind: "database", target };
  }

  const connection = required("RESTORE_DATABASE_URL", env);
  const target = assertTestDataTarget(targetEnv(env), connection, undefined);
  confirmTarget(target, options);
  const dbEnv = pgEnv(connection, env);

  const count = await sql(
    dbEnv,
    `select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r','p','v','m','S','f')`,
    env,
  );
  if (count !== "0") throw new Error("Restauración bloqueada: el esquema public del destino no está vacío.");

  const sqlFile = path.join(tmp, "restore.sql");
  const restoreArgs = ["--no-owner", "--exit-on-error", `--file=${sqlFile}`];

  let prefix = "";
  if (options.supabase) {
    const users = await sql(dbEnv, "select count(*) from auth.users", env);
    if (users !== "0") throw new Error("Restauración bloqueada: el proyecto Supabase de destino ya tiene usuarios.");

    const listFile = path.join(tmp, "restore.list");
    await fsp.writeFile(listFile, selectSupabaseToc(toc));
    restoreArgs.push(`--use-list=${listFile}`);

    // Evita que los privilegios predeterminados del destino amplíen los permisos restaurados.
    prefix = `
CREATE EXTENSION IF NOT EXISTS pgcrypto;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
`;
  } else {
    if (manifest.mode === "supabase") {
      throw new Error(
        "Este respaldo es de tipo supabase. Usá --supabase para restaurarlo en un Supabase nuevo.",
      );
    }
    const others = await sql(
      dbEnv,
      `select count(*) from pg_namespace
       where nspname not in ('public','pg_catalog','information_schema')
         and nspname not like 'pg_toast%' and nspname not like 'pg_temp%'`,
      env,
    );
    if (others !== "0") throw new Error("Restauración bloqueada: la base de destino contiene otros esquemas.");
    // PostgreSQL ya crea el esquema public; el volcado completo no siempre lo recrea.
    prefix = "";
  }

  await run(pgBin("pg_restore", env), [...restoreArgs, dump], { env });

  const combined = path.join(tmp, "combined.sql");
  await fsp.writeFile(combined, prefix, { mode: 0o600 });
  await fsp.appendFile(combined, await fsp.readFile(sqlFile));

  if (options.supabase) {
    // Los datos de auth deben cargarse antes de crear claves foráneas; pg_restore ordena
    // pre-data, data y post-data. Desactivar triggers evita duplicar perfiles al insertar usuarios.
    await fsp.writeFile(
      combined,
      `${prefix}\nSET session_replication_role = replica;\n${await fsp.readFile(sqlFile, "utf8")}\nSET session_replication_role = origin;\n`,
      { mode: 0o600 },
    );
  }

  await run(
    pgBin("psql", env),
    ["-X", "-q", "-v", "ON_ERROR_STOP=1", "--single-transaction", "-f", combined],
    { env: dbEnv },
  );
  return { restored: true, kind: "database", target };
}

async function restoreStorage(dir, manifest, tmp, secret, options, env) {
  if (!Array.isArray(manifest.buckets) || !Array.isArray(manifest.objects)) {
    throw new Error("Manifiesto de Storage inválido.");
  }

  // Verificar todos los archivos antes de escribir en el destino.
  const objectKey = manifest.object_key ? Buffer.from(manifest.object_key, "base64") : secret;
  for (const [index, object] of manifest.objects.entries()) {
    if (!/^objects\/\d{8}\.enc$/.test(object.file)) throw new Error("Ruta inválida en el manifiesto de Storage.");
    const plain = path.join(tmp, `object-${index}`);
    await decryptFile(path.join(dir, object.file), plain, objectKey);
    const bytes = await fsp.readFile(plain);
    if (bytes.length !== object.size || sha256(bytes) !== object.sha256) {
      throw new Error("La suma de verificación de un archivo de Storage no coincide.");
    }
  }

  const url = env.RESTORE_SUPABASE_URL;
  const key = env.RESTORE_SUPABASE_SERVICE_ROLE_KEY;
  if (!options.apply) {
    return {
      verified: true,
      kind: "storage",
      files: manifest.objects.length,
      target: url ? supabaseProjectId(url) : null,
    };
  }

  required("RESTORE_SUPABASE_URL", env);
  required("RESTORE_SUPABASE_SERVICE_ROLE_KEY", env);
  const target = assertTestDataTarget(targetEnv(env), url, key);
  confirmTarget(target, options);
  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const existing = await listStorageObjects(sb);
  const existingBuckets = new Map(existing.buckets.map((b) => [b.id, b]));
  const existingObjects = new Set(existing.objects.map((o) => `${o.bucket}\0${o.path}`));

  // Comprobación previa: no sobrescribir archivos distintos ni cambiar la privacidad de buckets.
  const skip = new Set();
  for (const bucket of manifest.buckets) {
    const current = existingBuckets.get(bucket.id);
    if (current && current.public !== bucket.public) {
      throw new Error(`Restauración bloqueada: el bucket ${bucket.id} tiene una visibilidad distinta en el destino.`);
    }
  }
  for (const object of manifest.objects) {
    const id = `${object.bucket}\0${object.path}`;
    if (!existingObjects.has(id)) continue;
    const { data, error } = await sb.storage.from(object.bucket).download(object.path);
    if (error || !data) throw new Error("No se pudo comprobar un archivo existente en el destino.");
    const bytes = Buffer.from(await data.arrayBuffer());
    if (sha256(bytes) !== object.sha256) {
      throw new Error(`Restauración bloqueada: existe un archivo distinto en el bucket ${object.bucket}.`);
    }
    skip.add(id);
  }

  for (const bucket of manifest.buckets) {
    if (existingBuckets.has(bucket.id)) continue;
    const opts = { public: bucket.public };
    if (bucket.file_size_limit != null) opts.fileSizeLimit = bucket.file_size_limit;
    if (bucket.allowed_mime_types != null) opts.allowedMimeTypes = bucket.allowed_mime_types;
    const { error } = await sb.storage.createBucket(bucket.id, opts);
    if (error) throw new Error(`No se pudo crear el bucket ${bucket.id}: ${error.message}`);
  }

  let uploaded = 0;
  for (const [index, object] of manifest.objects.entries()) {
    if (skip.has(`${object.bucket}\0${object.path}`)) continue;
    const bytes = await fsp.readFile(path.join(tmp, `object-${index}`));
    const cache = String(object.cacheControl || "3600").match(/\d+/)?.[0] || "3600";
    const { error } = await sb.storage.from(object.bucket).upload(object.path, bytes, {
      contentType: object.contentType,
      cacheControl: cache,
      upsert: false,
    });
    if (error) throw new Error(`No se pudo restaurar un archivo en ${object.bucket}: ${error.message}`);
    uploaded++;
  }
  return { restored: true, kind: "storage", target, uploaded, unchanged: skip.size };
}

export async function restoreBackup(directory, options = {}, env = process.env) {
  if (!directory) throw new Error("Indicá el directorio del respaldo.");
  const dir = path.resolve(directory);
  if (!fs.existsSync(path.join(dir, "manifest.enc"))) throw new Error("No existe manifest.enc en el directorio indicado.");
  const secret = passphrase(env);
  const manifest = await readEncryptedJson(path.join(dir, "manifest.enc"), secret);
  if (manifest.format !== 1) throw new Error("Versión de respaldo no admitida.");
  return withTemp(async (tmp) => {
    if (manifest.kind === "database") return restoreDatabase(dir, manifest, tmp, secret, options, env);
    if (manifest.kind === "storage") return restoreStorage(dir, manifest, tmp, secret, options, env);
    throw new Error("Tipo de respaldo desconocido.");
  });
}

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2);
  const confirmIndex = args.indexOf("--confirm");
  const unknown = args.filter((a, i) => {
    if (i === 0 && !a.startsWith("--")) return false;
    if (["--yes", "--supabase", "--confirm"].includes(a)) return false;
    if (confirmIndex >= 0 && i === confirmIndex + 1) return false;
    return true;
  });
  const promise = unknown.length
    ? Promise.reject(new Error(`Argumentos desconocidos: ${unknown.join(" ")}`))
    : restoreBackup(args[0], {
        apply: args.includes("--yes"),
        supabase: args.includes("--supabase"),
        confirm: confirmIndex >= 0 ? args[confirmIndex + 1] : undefined,
      });
  promise
    .then((result) => {
      console.log(JSON.stringify(result, null, 2));
      if (!result.restored) console.log("Verificación correcta. No se restauró nada; agregá --yes y --confirm para restaurar.");
    })
    .catch((error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    });
}
