/**
 * Clúster PostgreSQL desechable para la prueba de carga y cliente mínimo del
 * protocolo de PostgreSQL. El repositorio no incluye el paquete `pg`; este
 * cliente mantiene una conexión persistente por trabajador y solo admite el
 * clúster que este mismo módulo creó.
 */
import { spawn } from "node:child_process";
import fsp from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { ROOT, pgBin, pgEnv, run } from "./backup-common.mjs";

const HOST = "127.0.0.1";
const ownClusters = new WeakSet();

function cleanEnv() {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (/^(PG|SUPABASE|PUBLIC_SUPABASE|DATABASE_URL|TEST_DATABASE_URL|CARI_|VERCEL)/i.test(key) && key !== "PG_BIN") continue;
    env[key] = value;
  }
  return env;
}

const baseEnv = cleanEnv();

async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on("error", reject);
    server.listen(0, HOST, () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

// pg_ctl en Windows puede dejar abiertos los pipes heredados; no capturar su salida.
function detachedRun(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env: baseEnv, windowsHide: true, stdio: "ignore" });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${path.basename(command)} terminó con código ${code}`))));
  });
}

export async function stopCluster(cluster) {
  if (!cluster) return;
  const exists = await fsp.stat(path.join(cluster.data, "postmaster.pid")).then(() => true, () => false);
  if (exists || cluster.started) {
    await detachedRun(pgBin("pg_ctl", baseEnv), ["-D", cluster.data, "-m", "immediate", "-w", "stop"]);
    cluster.started = false;
  }
}

export async function createCluster() {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "cari-load-test-"));
  const cluster = {
    root,
    data: path.join(root, "data"),
    log: path.join(root, "postgres.log"),
    port: await freePort(),
    started: false,
  };
  ownClusters.add(cluster);
  return cluster;
}

export async function startCluster(cluster, { maxConnections = 200 } = {}) {
  await run(pgBin("initdb", baseEnv), ["-D", cluster.data, "-U", "postgres", "-A", "trust", "-E", "UTF8", "--locale=C"], {
    env: baseEnv,
  });
  // Durabilidad predeterminada (fsync y synchronous_commit activos).
  const options = [
    `-h ${HOST}`,
    `-p ${cluster.port}`,
    `-c max_connections=${maxConnections}`,
    "-c log_min_messages=panic",
    "-c log_min_error_statement=panic",
    process.platform === "win32" ? "" : "-c unix_socket_directories=''",
  ].filter(Boolean).join(" ");
  try {
    await detachedRun(pgBin("pg_ctl", baseEnv), ["-D", cluster.data, "-l", cluster.log, "-o", options, "-w", "start"]);
    cluster.started = true;
  } catch (error) {
    const log = await fsp.readFile(cluster.log, "utf8").catch(() => "");
    throw new Error(`${error.message}\n${log}`);
  }
}

export async function removeCluster(cluster) {
  await stopCluster(cluster);
  await fsp.rm(cluster.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}

export async function applyMigrations(cluster) {
  const env = pgEnv(`postgresql://postgres@${HOST}:${cluster.port}/postgres`, baseEnv);
  env.PGOPTIONS = "-c client_min_messages=warning";
  const apply = async (files) =>
    run(
      pgBin("psql", baseEnv),
      ["-X", "-q", "-At", "-o", os.devNull, "-v", "ON_ERROR_STOP=1", ...files.flatMap((f) => ["-f", f])],
      { env },
    );
  const dir = path.join(ROOT, "supabase", "migrations");
  const migrations = (await fsp.readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  try {
    await apply([path.join(ROOT, "scripts", "lib", "local-supabase.sql"), ...migrations.map((f) => path.join(dir, f))]);
  } catch (error) {
    throw new Error(`Fallaron las migraciones: ${error.message}`);
  }
  return migrations;
}

/* ---- Cliente mínimo del protocolo v3 (solo consultas simples) ---- */

function frame(type, payload) {
  const buffer = Buffer.allocUnsafe(5 + payload.length);
  buffer.write(type, 0, "latin1");
  buffer.writeInt32BE(payload.length + 4, 1);
  payload.copy(buffer, 5);
  return buffer;
}

function parseError(body) {
  const fields = {};
  let offset = 0;
  while (offset < body.length && body[offset] !== 0) {
    const end = body.indexOf(0, offset + 1);
    fields[String.fromCharCode(body[offset])] = body.toString("utf8", offset + 1, end);
    offset = end + 1;
  }
  return Object.assign(new Error(fields.M || "Error de PostgreSQL"), { code: fields.C, detail: fields.D, fatal: false });
}

export function lit(value) {
  if (value === null || value === undefined) return "null";
  const text = typeof value === "object" ? JSON.stringify(value) : String(value);
  return `'${text.replaceAll("'", "''")}'`;
}

class Connection {
  constructor(socket) {
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.pending = null;
    this.closed = false;
    socket.on("data", (chunk) => this.onData(chunk));
    socket.on("error", (error) => this.fail(error));
    socket.on("close", () => this.fail(new Error("Conexión cerrada")));
  }

  fail(error) {
    this.closed = true;
    const pending = this.pending;
    this.pending = null;
    error.fatal = true;
    pending?.reject(error);
  }

  onData(chunk) {
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk;
    let offset = 0;
    while (this.buffer.length - offset >= 5) {
      const length = this.buffer.readInt32BE(offset + 1);
      if (this.buffer.length - offset < length + 1) break;
      const type = String.fromCharCode(this.buffer[offset]);
      const body = this.buffer.subarray(offset + 5, offset + 1 + length);
      offset += length + 1;
      this.onMessage(type, body);
    }
    this.buffer = offset === this.buffer.length ? Buffer.alloc(0) : this.buffer.subarray(offset);
  }

  onMessage(type, body) {
    const pending = this.pending;
    if (type === "R" && body.readInt32BE(0) !== 0) {
      this.fail(new Error("El clúster local pidió autenticación inesperada"));
      this.socket.destroy();
    } else if (type === "E") {
      const error = parseError(body);
      if (pending && !pending.startup) pending.error = error;
      else this.fail(error);
    } else if (type === "T" && pending) {
      pending.rows = [];
    } else if (type === "D" && pending) {
      const count = body.readInt16BE(0);
      const row = new Array(count);
      let offset = 2;
      for (let i = 0; i < count; i++) {
        const size = body.readInt32BE(offset);
        offset += 4;
        if (size < 0) row[i] = null;
        else {
          row[i] = pending.keep ? body.toString("utf8", offset, offset + size) : "";
          offset += size;
        }
      }
      pending.rows.push(row);
    } else if (type === "Z" && pending) {
      this.pending = null;
      if (pending.error) pending.reject(pending.error);
      else pending.resolve(pending.rows);
    }
  }

  wait(startup = false, keep = true) {
    return new Promise((resolve, reject) => {
      this.pending = { resolve, reject, rows: [], error: null, startup, keep };
    });
  }

  /** Varias sentencias en un mensaje se ejecutan en una sola transacción implícita. */
  query(sql, keep = true) {
    if (this.closed) return Promise.reject(Object.assign(new Error("Conexión cerrada"), { fatal: true }));
    if (this.pending) return Promise.reject(new Error("Consulta simultánea en la misma conexión"));
    const result = this.wait(false, keep);
    this.socket.write(frame("Q", Buffer.from(`${sql}\0`, "utf8")));
    return result;
  }

  /** Ejecuta sin decodificar el resultado, para no sesgar la medición. */
  discard(sql) {
    return this.query(sql, false);
  }

  async value(sql) {
    return (await this.query(sql))[0]?.[0] ?? null;
  }

  async json(sql) {
    return JSON.parse(await this.value(sql));
  }

  close() {
    if (!this.closed) {
      this.closed = true;
      this.socket.end(frame("X", Buffer.alloc(0)));
    }
  }
}

export async function connect(cluster, name = "carga") {
  if (!ownClusters.has(cluster) || !cluster.started) {
    throw new Error("La prueba de carga solo se conecta al clúster desechable que ella misma creó.");
  }
  const socket = net.connect({ host: HOST, port: cluster.port });
  socket.setNoDelay(true);
  const connection = new Connection(socket);
  const ready = connection.wait(true);
  const params = Buffer.from(
    `user\0postgres\0database\0postgres\0client_encoding\0UTF8\0application_name\0${name}\0\0`,
    "utf8",
  );
  const header = Buffer.alloc(8);
  header.writeInt32BE(8 + params.length, 0);
  header.writeInt32BE(196608, 4);
  socket.write(Buffer.concat([header, params]));
  await ready;
  return connection;
}
