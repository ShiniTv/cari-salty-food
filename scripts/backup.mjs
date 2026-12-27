/**
 * Respaldo cifrado e independiente de la base de datos o de Supabase Storage.
 *   node scripts/backup.mjs database
 *   node scripts/backup.mjs storage
 */
import { randomBytes } from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { supabaseProjectId } from "../src/lib/environmentGuard.mjs";
import {
  backupDestinations,
  backupName,
  encryptFile,
  isLocalHost,
  passphrase,
  pgBin,
  pgEnv,
  publishBackup,
  required,
  run,
  sha256,
  sha256File,
  withTemp,
  writeEncryptedJson,
} from "./lib/backup-common.mjs";

export async function listStorageObjects(sb) {
  const { data: buckets, error } = await sb.storage.listBuckets({ limit: 1000, offset: 0 });
  if (error) throw new Error(`No se pudieron listar los buckets: ${error.message}`);
  if (!buckets) throw new Error("Storage no devolvió la lista de buckets.");
  if (buckets.length >= 1000) throw new Error("Demasiados buckets para garantizar un respaldo completo.");

  const objects = [];
  for (const bucket of buckets) {
    const folders = [""];
    while (folders.length) {
      const folder = folders.pop();
      for (let offset = 0; ; ) {
        const limit = 100;
        const { data, error: listError } = await sb.storage.from(bucket.id).list(folder, {
          limit,
          offset,
          sortBy: { column: "name", order: "asc" },
        });
        if (listError) throw new Error(`No se pudo listar el bucket ${bucket.id}: ${listError.message}`);
        if (!data) throw new Error(`Storage no devolvió objetos del bucket ${bucket.id}.`);
        for (const item of data) {
          const full = folder ? `${folder}/${item.name}` : item.name;
          if (item.id == null) folders.push(full);
          else {
            objects.push({
              bucket: bucket.id,
              path: full,
              updated_at: item.updated_at ?? null,
              metadata: item.metadata ?? null,
            });
          }
        }
        if (data.length < limit) break;
        offset += data.length;
      }
    }
  }
  objects.sort((a, b) => `${a.bucket}\0${a.path}`.localeCompare(`${b.bucket}\0${b.path}`));
  return {
    buckets: buckets.map((b) => ({
      id: b.id,
      name: b.name,
      public: Boolean(b.public),
      file_size_limit: b.file_size_limit ?? null,
      allowed_mime_types: b.allowed_mime_types ?? null,
    })),
    objects,
  };
}

async function backupDatabase(staging, tmp, secret, env) {
  const connection = required("BACKUP_DATABASE_URL", env);
  const dbEnv = pgEnv(connection, env);
  const mode = env.BACKUP_DB_MODE || (isLocalHost(dbEnv.PGHOST) ? "full" : "supabase");
  if (!["full", "supabase"].includes(mode)) throw new Error("BACKUP_DB_MODE debe ser full o supabase.");

  const dump = path.join(tmp, "database.dump");
  const args = ["--format=custom", "--no-password", `--file=${dump}`];
  if (mode === "supabase") {
    // Un solo volcado mantiene una instantánea consistente de datos, usuarios y metadatos.
    args.push("--schema=public", "--schema=auth", "--schema=storage");
    const { stdout } = await run(
      pgBin("psql", env),
      ["-X", "-At", "-v", "ON_ERROR_STOP=1", "-c", "select exists(select 1 from pg_namespace where nspname='supabase_migrations')"],
      { env: dbEnv },
    );
    if (stdout.trim() === "t") args.push("--schema=supabase_migrations");
  }
  await run(pgBin("pg_dump", env), args, { env: dbEnv });
  await run(pgBin("pg_restore", env), ["--list", dump], { env });

  const manifest = {
    format: 1,
    kind: "database",
    mode,
    created_at: new Date().toISOString(),
    source: supabaseProjectId(connection),
    database: dbEnv.PGDATABASE,
    sha256: await sha256File(dump),
  };
  await encryptFile(dump, path.join(staging, "database.dump.enc"), secret);
  await writeEncryptedJson(path.join(staging, "manifest.enc"), manifest, secret);
  return manifest;
}

async function backupStorage(staging, tmp, secret, env) {
  const url = env.BACKUP_SUPABASE_URL || required("PUBLIC_SUPABASE_URL", env);
  const key = env.BACKUP_SUPABASE_SERVICE_ROLE_KEY || required("SUPABASE_SERVICE_ROLE_KEY", env);
  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const before = await listStorageObjects(sb);
  await fsp.mkdir(path.join(staging, "objects"), { mode: 0o700 });
  const objects = [];
  // Clave aleatoria por respaldo; se guarda dentro del manifiesto cifrado.
  const objectKey = randomBytes(32);
  for (const [index, object] of before.objects.entries()) {
    const { data, error } = await sb.storage.from(object.bucket).download(object.path);
    if (error || !data) {
      throw new Error(`No se pudo descargar un archivo del bucket ${object.bucket}: ${error?.message ?? "sin datos"}`);
    }
    const bytes = Buffer.from(await data.arrayBuffer());
    const file = `objects/${String(index).padStart(8, "0")}.enc`;
    const plain = path.join(tmp, "object.bin");
    await fsp.writeFile(plain, bytes, { mode: 0o600 });
    await encryptFile(plain, path.join(staging, file), objectKey);
    await fsp.rm(plain);
    objects.push({
      bucket: object.bucket,
      path: object.path,
      file,
      size: bytes.length,
      sha256: sha256(bytes),
      contentType: object.metadata?.mimetype || data.type || "application/octet-stream",
      cacheControl: object.metadata?.cacheControl || "3600",
    });
  }

  const after = await listStorageObjects(sb);
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    throw new Error("Storage cambió durante el respaldo. Repetí el respaldo en un período sin escrituras.");
  }

  const manifest = {
    format: 1,
    kind: "storage",
    created_at: new Date().toISOString(),
    source: supabaseProjectId(url),
    buckets: before.buckets,
    objects,
  };
  await writeEncryptedJson(
    path.join(staging, "manifest.enc"),
    { ...manifest, object_key: objectKey.toString("base64") },
    secret,
  );
  objectKey.fill(0);
  return manifest;
}

export async function createBackup(kind, env = process.env) {
  if (!["database", "storage"].includes(kind)) {
    throw new Error("Uso: node scripts/backup.mjs database|storage");
  }
  const secret = passphrase(env);
  const destinations = backupDestinations(env);
  return withTemp(async (tmp) => {
    const staging = path.join(tmp, "staging");
    await fsp.mkdir(staging, { mode: 0o700 });
    const manifest =
      kind === "database"
        ? await backupDatabase(staging, tmp, secret, env)
        : await backupStorage(staging, tmp, secret, env);
    const name = backupName(kind);
    const copies = await publishBackup(staging, name, destinations, env);
    return { copies, manifest };
  });
}

import { isMain } from "./lib/backup-common.mjs";

if (isMain(import.meta.url)) {
  createBackup(process.argv[2])
    .then(({ copies, manifest }) => {
      console.log(`Respaldo cifrado de ${manifest.kind} creado.`);
      if (manifest.kind === "storage") console.log(`Archivos: ${manifest.objects.length}`);
      for (const copy of copies) console.log(`  ${copy}`);
    })
    .catch((error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    });
}
