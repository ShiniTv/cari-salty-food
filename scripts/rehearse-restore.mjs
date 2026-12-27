/**
 * Ensayo local completo: crea clústeres PostgreSQL desechables, aplica migraciones,
 * prueba RLS y concurrencia, respalda, restaura y elimina todo.
 * No usa Docker ni servicios remotos.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import fsp from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { ROOT, pgBin, pgEnv, run, sha256 } from "./lib/backup-common.mjs";
import { createBackup } from "./backup.mjs";
import { restoreBackup } from "./restore.mjs";
import { runDatabaseTests } from "./test-db.mjs";

const ORG_MIGRATION = "20261227000033_organizaciones.sql";

async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function cleanEnv() {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (/^(PG|SUPABASE|PUBLIC_SUPABASE|BACKUP_|RESTORE_|CARI_|VERCEL)/.test(key) && key !== "PG_BIN") continue;
    env[key] = value;
  }
  return env;
}

const baseEnv = cleanEnv();

// pg_ctl en Windows puede dejar abiertos los pipes heredados; no capturar su salida.
function detachedRun(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env: baseEnv, windowsHide: true, stdio: "ignore" });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${path.basename(command)} terminó con código ${code}`))));
  });
}

async function startCluster(root, name) {
  const dir = path.join(root, name);
  const data = path.join(dir, "data");
  await fsp.mkdir(dir, { recursive: true });
  const port = await freePort();
  await run(pgBin("initdb", baseEnv), ["-D", data, "-U", "postgres", "-A", "trust", "-E", "UTF8", "--locale=C"], {
    env: baseEnv,
  });
  const cluster = { name, data, port, started: false };
  cluster.url = (db = "postgres") => `postgresql://postgres@127.0.0.1:${port}/${db}`;
  try {
    await detachedRun(pgBin("pg_ctl", baseEnv), [
      "-D", data,
      "-l", path.join(dir, "postgres.log"),
      "-o", `-h 127.0.0.1 -p ${port}${process.platform === "win32" ? "" : " -c unix_socket_directories=''"}`,
      "-w", "start",
    ]);
    cluster.started = true;
  } catch (error) {
    const log = await fsp.readFile(path.join(dir, "postgres.log"), "utf8").catch(() => "");
    throw new Error(`${error.message}\n${log}`);
  }
  return cluster;
}

async function stopCluster(cluster) {
  if (!cluster) return;
  // Intentar detener incluso si el arranque falló parcialmente.
  const exists = await fsp.stat(path.join(cluster.data, "postmaster.pid")).then(() => true, () => false);
  if (exists || cluster.started) {
    await detachedRun(pgBin("pg_ctl", baseEnv), ["-D", cluster.data, "-m", "immediate", "-w", "stop"]);
    cluster.started = false;
  }
}

async function sql(connection, input) {
  const result = await run(pgBin("psql", baseEnv), ["-X", "-q", "-At", "-v", "ON_ERROR_STOP=1"], {
    env: pgEnv(connection, baseEnv),
    input,
  });
  return result.stdout.trim();
}

async function sqlFile(connection, file) {
  return run(pgBin("psql", baseEnv), ["-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-f", file], {
    env: pgEnv(connection, baseEnv),
  });
}

/** API mínima compatible con las operaciones de Storage que usan los scripts. */
async function startStorage() {
  const buckets = new Map();
  const objects = new Map();

  const send = (res, status, body) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };

  const server = http.createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = Buffer.concat(chunks);
      const url = new URL(req.url, "http://127.0.0.1");
      const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
      if (parts[0] !== "storage" || parts[1] !== "v1") return send(res, 404, { message: "not found" });

      if (parts[2] === "bucket" && req.method === "GET") return send(res, 200, [...buckets.values()]);
      if (parts[2] === "bucket" && req.method === "POST") {
        const b = JSON.parse(body.toString());
        buckets.set(b.id, {
          id: b.id,
          name: b.name,
          public: Boolean(b.public),
          file_size_limit: b.file_size_limit ?? null,
          allowed_mime_types: b.allowed_mime_types ?? null,
        });
        return send(res, 200, { name: b.id });
      }

      if (parts[2] === "object" && parts[3] === "list" && req.method === "POST") {
        const bucket = parts[4];
        const options = JSON.parse(body.toString());
        const prefix = options.prefix ? `${options.prefix.replace(/\/$/, "")}/` : "";
        const entries = new Map();
        for (const object of objects.values()) {
          if (object.bucket !== bucket || !object.path.startsWith(prefix)) continue;
          const rest = object.path.slice(prefix.length);
          const slash = rest.indexOf("/");
          if (slash >= 0) {
            const folder = rest.slice(0, slash);
            entries.set(folder, { name: folder, id: null });
          } else {
            entries.set(rest, {
              name: rest,
              id: `${bucket}/${object.path}`,
              updated_at: "2026-01-01T00:00:00Z",
              metadata: { mimetype: object.contentType, size: object.bytes.length, cacheControl: "3600" },
            });
          }
        }
        const sorted = [...entries.values()].sort((a, b) => a.name.localeCompare(b.name));
        const offset = options.offset || 0;
        return send(res, 200, sorted.slice(offset, offset + (options.limit || 100)));
      }

      if (parts[2] === "object" && parts.length >= 5) {
        const bucket = parts[3];
        const objectPath = parts.slice(4).join("/");
        const key = `${bucket}\0${objectPath}`;
        if (req.method === "GET") {
          const object = objects.get(key);
          if (!object) return send(res, 404, { message: "not found" });
          res.writeHead(200, { "content-type": object.contentType });
          return res.end(object.bytes);
        }
        if (req.method === "POST") {
          if (!buckets.has(bucket)) return send(res, 404, { message: "bucket not found" });
          if (objects.has(key)) return send(res, 409, { message: "duplicate" });
          objects.set(key, {
            bucket,
            path: objectPath,
            bytes: body,
            contentType: req.headers["content-type"] || "application/octet-stream",
          });
          return send(res, 200, { Id: key, Key: `${bucket}/${objectPath}` });
        }
      }
      return send(res, 404, { message: `unsupported ${req.method} ${url.pathname}` });
    } catch (error) {
      send(res, 500, { message: error.message });
    }
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    buckets,
    objects,
    url: `http://127.0.0.1:${server.address().port}`,
    add(bucket, objectPath, bytes, contentType = "image/png") {
      objects.set(`${bucket}\0${objectPath}`, { bucket, path: objectPath, bytes, contentType });
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function snapshot(connection) {
  const tables = (
    await sql(
      connection,
      "select schemaname || '.' || tablename from pg_tables where schemaname in ('public','auth','storage') order by 1",
    )
  )
    .split(/\r?\n/)
    .filter(Boolean);
  const result = {};
  for (const table of tables) {
    const [schema, name] = table.split(".");
    const quote = (s) => `"${s.replaceAll('"', '""')}"`;
    result[table] = await sql(
      connection,
      `select count(*)::text || ':' || md5(coalesce(string_agg(t, E'\\n' order by t), ''))
       from (select row_to_json(x)::text as t from ${quote(schema)}.${quote(name)} x) s`,
    );
  }
  result.policies = await sql(
    connection,
    `select coalesce(md5(string_agg(schemaname || '.' || tablename || '.' || policyname, ',' order by schemaname, tablename, policyname)), '')
     from pg_policies where schemaname in ('public','storage','auth')`,
  );
  return result;
}

async function expectFailure(fn, pattern, label) {
  let failed = false;
  try {
    await fn();
  } catch (error) {
    failed = true;
    if (!pattern.test(String(error.message))) throw new Error(`${label}: error inesperado: ${error.message}`);
  }
  assert(failed, `${label}: se esperaba un error`);
  console.log(`✓ ${label}`);
}

async function main() {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "cari-restore-rehearsal-"));
  let source;
  let destination;
  let sourceStorage;
  let destinationStorage;
  const started = Date.now();

  const onSignal = async () => {
    await Promise.allSettled([stopCluster(source), stopCluster(destination)]);
    process.exit(1);
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);

  try {
    console.log("Creando clústeres PostgreSQL locales desechables...");
    source = await startCluster(root, "source");
    destination = await startCluster(root, "destination");
    const src = source.url();
    const dst = destination.url();
    const bootstrap = path.join(ROOT, "scripts", "lib", "local-supabase.sql");
    await sqlFile(src, bootstrap);

    const migrationsDir = path.join(ROOT, "supabase", "migrations");
    const migrations = (await fsp.readdir(migrationsDir)).filter((f) => f.endsWith(".sql")).sort();

    for (const migration of migrations) {
      if (migration === ORG_MIGRATION) {
        await sql(
          src,
          `insert into auth.users (id, email, raw_app_meta_data) values
           ('40000000-0000-4000-8000-000000000001', 'previo-gm@example.com', '{"role":"gm"}'),
           ('40000000-0000-4000-8000-000000000002', 'previo-cocina@example.com', '{"role":"cocina"}'),
           ('40000000-0000-4000-8000-000000000003', 'previo-viewer@example.com', '{}');`,
        );
      }
      try {
        await sqlFile(src, path.join(migrationsDir, migration));
      } catch (error) {
        throw new Error(`Falló la migración ${migration}: ${error.message}`);
      }
      if (migration === ORG_MIGRATION) {
        const backfill = await sql(
          src,
          `select string_agg(rol, ',' order by user_id) from public.membresias
           where user_id::text like '40000000-%'`,
        );
        assert.equal(backfill, "propietario,cocina,viewer");
        console.log("✓ Backfill de perfiles existentes");
      }
    }
    console.log(`✓ ${migrations.length} migraciones aplicadas`);

    await runDatabaseTests(src, baseEnv);

    sourceStorage = await startStorage();
    destinationStorage = await startStorage();
    sourceStorage.buckets.set("payment-proofs", {
      id: "payment-proofs", name: "payment-proofs", public: false,
      file_size_limit: 5242880, allowed_mime_types: ["image/png"],
    });
    sourceStorage.buckets.set("menu-media", {
      id: "menu-media", name: "menu-media", public: true,
      file_size_limit: null, allowed_mime_types: null,
    });
    sourceStorage.add("payment-proofs", "2026/12/comprobante ficticio.png", randomBytes(2048));
    sourceStorage.add("payment-proofs", "vacio.png", Buffer.alloc(0));
    for (let i = 0; i < 105; i++) {
      sourceStorage.add("menu-media", `producto-${String(i).padStart(3, "0")}.png`, Buffer.from(`imagen ficticia ${i}`));
    }

    const env = {
      ...baseEnv,
      CARI_ENV: "local",
      BACKUP_PASSPHRASE: randomBytes(24).toString("hex"),
      BACKUP_DIR: path.join(root, "backups"),
      BACKUP_COPY_DIR: path.join(root, "external-copy"),
      BACKUP_DATABASE_URL: src,
      BACKUP_SUPABASE_URL: sourceStorage.url,
      BACKUP_SUPABASE_SERVICE_ROLE_KEY: "clave-ficticia-local",
      RESTORE_DATABASE_URL: dst,
      RESTORE_SUPABASE_URL: destinationStorage.url,
      RESTORE_SUPABASE_SERVICE_ROLE_KEY: "clave-ficticia-local",
    };

    const before = await snapshot(src);
    const db = await createBackup("database", env);
    const storage = await createBackup("storage", env);
    assert.equal(storage.manifest.objects.length, 107);
    const encrypted = await fsp.readFile(path.join(db.copies[0], "database.dump.enc"));
    assert.equal(encrypted.subarray(0, 8).toString(), "CARIBK01");
    assert(!encrypted.includes(Buffer.from("previo-gm@example.com")));
    console.log("✓ Respaldos cifrados separados y segunda copia verificada");

    // Restaurar desde la segunda copia para comprobar que también sirve.
    // Los roles pertenecen al clúster y no se incluyen en pg_dump.
    await sql(
      dst,
      "create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;",
    );

    const recoveryStarted = Date.now();
    await restoreBackup(db.copies[1], {}, env);
    await restoreBackup(storage.copies[1], {}, env);

    await expectFailure(
      () => restoreBackup(db.copies[1], { apply: true, confirm: `local:${destination.port}` }, { ...env, CARI_ENV: "production" }),
      /bloqueada/i,
      "restauración bloqueada en producción",
    );
    await expectFailure(
      () => restoreBackup(db.copies[1], {}, { ...env, BACKUP_PASSPHRASE: "otra-contraseña-incorrecta" }),
      /descifrar/i,
      "contraseña incorrecta rechazada",
    );

    await restoreBackup(db.copies[1], { apply: true, confirm: `local:${destination.port}` }, env);
    const storagePort = new URL(destinationStorage.url).port;
    await restoreBackup(storage.copies[1], { apply: true, confirm: `local:${storagePort}` }, env);
    const recoverySeconds = ((Date.now() - recoveryStarted) / 1000).toFixed(1);

    const after = await snapshot(dst);
    assert.deepEqual(after, before);
    console.log(`✓ Base restaurada: ${Object.keys(before).length - 1} tablas y políticas coinciden`);

    assert.equal(destinationStorage.objects.size, sourceStorage.objects.size);
    for (const [key, object] of sourceStorage.objects) {
      const restored = destinationStorage.objects.get(key);
      assert(restored, "falta un archivo restaurado");
      assert.equal(sha256(restored.bytes), sha256(object.bytes));
      assert.equal(restored.contentType, object.contentType);
    }
    assert.equal(destinationStorage.buckets.get("payment-proofs").public, false);
    console.log("✓ Storage restaurado: 107 archivos y privacidad de buckets coinciden");

    await expectFailure(
      () => restoreBackup(db.copies[1], { apply: true, confirm: `local:${destination.port}` }, env),
      /no está vacío/i,
      "restauración sobre una base con datos bloqueada",
    );

    // Ensayo adicional del modo Supabase: el destino ya contiene auth y storage.
    await sql(dst, "create database supabase_destino template template0");
    const managed = destination.url("supabase_destino");
    await sqlFile(managed, bootstrap);
    const managedBackup = await createBackup("database", { ...env, BACKUP_DB_MODE: "supabase" });
    await restoreBackup(
      managedBackup.copies[1],
      { apply: true, supabase: true, confirm: `local:${destination.port}` },
      { ...env, RESTORE_DATABASE_URL: managed },
    );
    const managedAfter = await snapshot(managed);
    for (const [table, value] of Object.entries(before)) {
      if (table.startsWith("public.") || table === "auth.users") {
        assert.equal(managedAfter[table], value, `modo supabase: difiere ${table}`);
      }
    }
    assert.equal(managedAfter.policies, before.policies);
    console.log("✓ Restauración en modo Supabase sobre esquemas administrados existentes");

    await runDatabaseTests(dst, baseEnv);
    console.log("✓ RLS y concurrencia verificadas en la base restaurada");
    console.log(`Restauración y verificación inicial: ${recoverySeconds} s`);
    console.log(`Ensayo completo: ${((Date.now() - started) / 1000).toFixed(1)} s`);
  } finally {
    await Promise.allSettled([sourceStorage?.close(), destinationStorage?.close()]);
    const stopped = await Promise.allSettled([stopCluster(source), stopCluster(destination)]);
    const errors = stopped.filter((r) => r.status === "rejected");
    if (errors.length) {
      console.error(`No se pudo detener un clúster; se conserva ${root}`);
      process.exitCode = 1;
    } else {
      await fsp.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
      console.log("Clústeres y archivos temporales eliminados.");
    }
    process.removeListener("SIGINT", onSignal);
    process.removeListener("SIGTERM", onSignal);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  process.exitCode = 1;
});
