import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt as scryptCb } from "node:crypto";
import { spawn } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const scrypt = promisify(scryptCb);
const MAGIC = Buffer.from("CARIBK01");
const HEADER = MAGIC.length + 16 + 12;
const TAG = 16;

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

export function required(name, env = process.env) {
  const value = env[name];
  if (!value) throw new Error(`Falta la variable ${name}.`);
  return value;
}

export function passphrase(env = process.env) {
  const value = required("BACKUP_PASSPHRASE", env);
  if (value.length < 16) throw new Error("BACKUP_PASSPHRASE debe tener al menos 16 caracteres.");
  return value;
}

const OBJECT_MAGIC = Buffer.from("CARIOB01");

async function derive(secret, salt) {
  if (Buffer.isBuffer(secret)) {
    if (secret.length !== 32) throw new Error("Clave de cifrado inválida.");
    return Buffer.from(secret);
  }
  return scrypt(secret, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
}

export async function encryptFile(input, output, secret) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await derive(secret, salt);
  const header = Buffer.concat([Buffer.isBuffer(secret) ? OBJECT_MAGIC : MAGIC, salt, iv]);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(header);
  try {
    await fsp.writeFile(output, header, { flag: "wx", mode: 0o600 });
    await pipeline(fs.createReadStream(input), cipher, fs.createWriteStream(output, { flags: "a", mode: 0o600 }));
    await fsp.appendFile(output, cipher.getAuthTag());
  } catch (error) {
    await fsp.rm(output, { force: true });
    throw error;
  } finally {
    key.fill(0);
  }
}

export async function decryptFile(input, output, secret) {
  const handle = await fsp.open(input, "r");
  let header;
  let tag;
  let size;
  try {
    size = (await handle.stat()).size;
    if (size < HEADER + TAG) throw new Error("Archivo de respaldo inválido o truncado.");
    header = Buffer.alloc(HEADER);
    tag = Buffer.alloc(TAG);
    await handle.read(header, 0, HEADER, 0);
    await handle.read(tag, 0, TAG, size - TAG);
  } finally {
    await handle.close();
  }
  const expectedMagic = Buffer.isBuffer(secret) ? OBJECT_MAGIC : MAGIC;
  if (!header.subarray(0, MAGIC.length).equals(expectedMagic)) throw new Error("Formato de respaldo desconocido.");

  const salt = header.subarray(MAGIC.length, MAGIC.length + 16);
  const iv = header.subarray(MAGIC.length + 16, HEADER);
  const key = await derive(secret, salt);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(header);
  decipher.setAuthTag(tag);
  try {
    if (size === HEADER + TAG) {
      const empty = Buffer.concat([decipher.update(Buffer.alloc(0)), decipher.final()]);
      await fsp.writeFile(output, empty, { flag: "wx", mode: 0o600 });
    } else {
      await pipeline(
        fs.createReadStream(input, { start: HEADER, end: size - TAG - 1 }),
        decipher,
        fs.createWriteStream(output, { flags: "wx", mode: 0o600 }),
      );
    }
  } catch {
    if (output) await fsp.rm(output, { force: true });
    throw new Error("No se pudo descifrar el respaldo: contraseña incorrecta o archivo alterado.");
  } finally {
    key.fill(0);
  }
}

export async function withTemp(fn) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "cari-backup-"));
  try {
    await fsp.chmod(dir, 0o700).catch(() => {});
    return await fn(dir);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

export async function writeEncryptedJson(file, data, secret) {
  await withTemp(async (tmp) => {
    const plain = path.join(tmp, "data.json");
    await fsp.writeFile(plain, JSON.stringify(data), { mode: 0o600 });
    await encryptFile(plain, file, secret);
  });
}

export async function readEncryptedJson(file, secret) {
  return withTemp(async (tmp) => {
    const plain = path.join(tmp, "data.json");
    await decryptFile(file, plain, secret);
    return JSON.parse(await fsp.readFile(plain, "utf8"));
  });
}

export async function sha256File(file) {
  const hash = createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

export function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

export function pgBin(name, env = process.env) {
  const exe = process.platform === "win32" ? `${name}.exe` : name;
  if (env.PG_BIN) return path.join(env.PG_BIN, exe);
  const windows = "C:\\Program Files\\PostgreSQL\\16\\bin";
  if (process.platform === "win32" && fs.existsSync(path.join(windows, exe))) {
    return path.join(windows, exe);
  }
  return name;
}

/** Convierte una URL PostgreSQL en variables libpq para no exponer la contraseña en argv. */
export function pgEnv(connection, base = process.env) {
  let url;
  try {
    url = new URL(connection);
  } catch {
    throw new Error("La URL de conexión a PostgreSQL es inválida.");
  }
  if (!["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error("La conexión debe usar postgres:// o postgresql://.");
  }
  const env = { ...base };
  for (const k of Object.keys(env)) {
    if (k.startsWith("PG") && k !== "PG_BIN") delete env[k];
  }
  env.PGHOST = url.hostname.replace(/^\[|\]$/g, "");
  env.PGPORT = url.port || "5432";
  env.PGUSER = decodeURIComponent(url.username || "postgres");
  env.PGPASSWORD = decodeURIComponent(url.password || "");
  env.PGDATABASE = decodeURIComponent(url.pathname.replace(/^\//, "") || "postgres");
  env.PGCONNECT_TIMEOUT = "15";
  env.PGCLIENTENCODING = "UTF8";

  const allowed = {
    sslmode: "PGSSLMODE",
    sslrootcert: "PGSSLROOTCERT",
    sslcert: "PGSSLCERT",
    sslkey: "PGSSLKEY",
  };
  for (const [k, v] of url.searchParams) {
    if (!allowed[k]) throw new Error(`Parámetro de conexión PostgreSQL no admitido: ${k}`);
    env[allowed[k]] = v;
  }
  if (!isLocalHost(env.PGHOST) && !env.PGSSLMODE) env.PGSSLMODE = "require";
  return env;
}

export function isLocalHost(host) {
  return ["localhost", "127.0.0.1", "::1", "[::1]"].includes(String(host).toLowerCase());
}

export function run(command, args, { env = process.env, input, allowFailure = false, cwd } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env,
      cwd,
      windowsHide: true,
      stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
    });
    const out = [];
    const err = [];
    child.stdout.on("data", (d) => out.push(d));
    child.stderr.on("data", (d) => err.push(d));
    child.on("error", reject);
    child.on("close", (code) => {
      const result = {
        code,
        stdout: Buffer.concat(out).toString("utf8"),
        stderr: Buffer.concat(err).toString("utf8"),
      };
      if (code !== 0 && !allowFailure) {
        const error = new Error(`${path.basename(command)} terminó con código ${code}: ${result.stderr.trim()}`);
        Object.assign(error, result);
        reject(error);
      } else {
        resolve(result);
      }
    });
    if (input !== undefined) {
      child.stdin.on("error", () => {});
      child.stdin.end(input);
    }
  });
}

function canonical(p) {
  let current = path.resolve(p);
  const rest = [];
  while (!fs.existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) break;
    rest.unshift(path.basename(current));
    current = parent;
  }
  const real = fs.existsSync(current) ? fs.realpathSync(current) : current;
  return path.join(real, ...rest);
}

export function isInside(parent, child) {
  let a = canonical(parent);
  let b = canonical(child);
  if (process.platform === "win32") {
    a = a.toLowerCase();
    b = b.toLowerCase();
  }
  const rel = path.relative(a, b);
  return rel === "" || (!rel.startsWith(`..${path.sep}`) && rel !== ".." && !path.isAbsolute(rel));
}

export function backupDestinations(env = process.env) {
  const primary = path.resolve(required("BACKUP_DIR", env));
  const secondary = path.resolve(required("BACKUP_COPY_DIR", env));
  for (const [name, dir] of [
    ["BACKUP_DIR", primary],
    ["BACKUP_COPY_DIR", secondary],
  ]) {
    if (isInside(ROOT, dir)) {
      throw new Error(`${name} debe estar fuera del repositorio.`);
    }
  }
  if (isInside(primary, secondary) || isInside(secondary, primary)) {
    throw new Error("BACKUP_DIR y BACKUP_COPY_DIR deben ser directorios separados.");
  }
  return { primary, secondary };
}

export function backupName(kind) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  return `${kind}-${stamp}-${randomBytes(4).toString("hex")}`;
}

export async function fileHashes(dir) {
  const result = {};
  async function walk(current) {
    const entries = await fsp.readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile()) {
        result[path.relative(dir, full).split(path.sep).join("/")] = await sha256File(full);
      } else {
        throw new Error("El respaldo contiene un tipo de archivo no admitido.");
      }
    }
  }
  await walk(dir);
  return result;
}

/** Publica un respaldo terminado y crea una segunda copia verificada. */
export async function publishBackup(staging, name, destinations, env = process.env) {
  const copies = [];
  try {
    const expected = JSON.stringify(await fileHashes(staging));
    for (const base of [destinations.primary, destinations.secondary]) {
      await fsp.mkdir(base, { recursive: true, mode: 0o700 });
      const final = path.join(base, name);
      const partial = `${final}.partial`;
      if (fs.existsSync(final)) throw new Error("Ya existe un respaldo con ese nombre.");
      try {
        await fsp.cp(staging, partial, { recursive: true, errorOnExist: true, force: false });
        if (JSON.stringify(await fileHashes(partial)) !== expected) {
          throw new Error("La copia del respaldo no coincide con el original.");
        }
        await fsp.rename(partial, final);
      } catch (error) {
        await fsp.rm(partial, { recursive: true, force: true });
        throw error;
      }
      copies.push(final);
    }

    if (env.BACKUP_RCLONE_REMOTE) {
      // Destino adicional fuera del proveedor principal, por ejemplo otro bucket.
      await run("rclone", ["copy", copies[0], `${env.BACKUP_RCLONE_REMOTE.replace(/\/$/, "")}/${name}`, "--immutable"], {
        env,
      });
      await run("rclone", ["check", copies[0], `${env.BACKUP_RCLONE_REMOTE.replace(/\/$/, "")}/${name}`, "--one-way"], {
        env,
      });
    }
    return copies;
  } catch (error) {
    if (copies.length) {
      console.error("Respaldo incompleto: alguna copia no se pudo crear. Copias conservadas:");
      for (const c of copies) console.error(`  ${c}`);
    }
    throw error;
  }
}

export function isMain(metaUrl) {
  if (!process.argv[1]) return false;
  const a = path.resolve(fileURLToPath(metaUrl));
  const b = path.resolve(process.argv[1]);
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
}
