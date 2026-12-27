/**
 * Instala un negocio nuevo en una base local desechable y prueba su circuito completo.
 * Uso: TEST_DATABASE_URL=postgresql://... node scripts/test-clean-install.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { ROOT, isLocalHost, pgBin, pgEnv, required, run } from "./lib/backup-common.mjs";
import { buildCleanInstallSql, cariScanSql, readMigrations, validateBusiness } from "./lib/clean-install.mjs";
import { main as install, releaseInfo, targetId } from "./install-business.mjs";

function assert(condition, message) {
  if (!condition) throw new Error(`Prueba fallida: ${message}`);
}

async function expectFailure(fn, pattern, message) {
  try {
    await fn();
  } catch (error) {
    if (pattern.test(String(error?.message ?? error))) return;
    throw error;
  }
  throw new Error(`Prueba fallida: ${message}`);
}

async function main() {
  const connection = required("TEST_DATABASE_URL");
  const baseEnv = pgEnv(connection);
  if (!isLocalHost(baseEnv.PGHOST)) {
    throw new Error("Las pruebas de instalación limpia solo se ejecutan contra localhost.");
  }
  const name = `clean_install_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const url = new URL(connection);
  url.pathname = `/${name}`;
  const target = url.toString();
  const dbEnv = pgEnv(target);
  const exec = (env, input, args = []) =>
    run(pgBin("psql"), ["-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", ...args], { env, input });
  const admin = async (input) => (await exec(baseEnv, input)).stdout.trim();
  const sql = async (input) => (await exec(dbEnv, `set client_min_messages = warning;\n${input}`)).stdout.trim();

  const business = validateBusiness({ nombre: "Pizza Norte", slug: "pizza-norte", prefijo: "PIZZ" });
  const release = releaseInfo();
  const migrations = readMigrations();
  const installerEnv = { ...process.env, INSTALL_DATABASE_URL: target };

  let created = false;
  try {
    await admin(`create database ${name};`);
    created = true;
    await exec(dbEnv, fs.readFileSync(path.join(ROOT, "scripts", "lib", "local-supabase.sql"), "utf8"));

    await install(["--nombre", business.nombre, "--slug", business.slug], installerEnv);
    assert((await sql("select count(*) from pg_tables where schemaname = 'public';")) === "0", "la ejecución de prueba no crea tablas");

    // Instala hasta la migración 41 y actualiza para comprobar ambos caminos.
    const initial = migrations.filter((m) => m.name.slice(0, 14) <= "20261227000041");
    const pending = migrations.filter((m) => m.name.slice(0, 14) > "20261227000041");
    await sql(buildCleanInstallSql({ business, ...release, migrations: initial }));
    await sql(cariScanSql());
    console.log("✓ Instalación limpia sin datos de CARI");

    await install(["--upgrade", "--slug", business.slug, "--yes", "--confirm", targetId(target)], installerEnv);
    assert(
      (await sql("select version_migracion from public.instalacion;")) === migrations.at(-1).name.slice(0, 14),
      `la actualización registra la última migración (${pending.length} pendientes)`,
    );
    await install(["--nombre", business.nombre, "--slug", business.slug, "--yes", "--confirm", targetId(target)], installerEnv);
    await expectFailure(
      () => install(["--nombre", "Otro", "--slug", "otro", "--yes", "--confirm", targetId(target)], installerEnv),
      /otro negocio/,
      "no se instala otro negocio sobre uno existente",
    );
    console.log("✓ Actualización, registro de versiones y repetición de la instalación");

    await exec(dbEnv, undefined, ["-f", path.join(ROOT, "supabase", "tests", "instalacion_limpia.sql")]);
    await sql(cariScanSql());
    console.log("✓ Importación, pedido, cocina, cobro, cierre de caja, publicación y limpieza selectiva");

    const existing = { ...process.env, INSTALL_DATABASE_URL: connection };
    const before = await admin("select (select count(*) from public.items) || '|' || (select count(*) from public.pedidos) || '|' || (select count(*) from public.site_content);");
    await expectFailure(
      () => install(["--nombre", business.nombre, "--slug", business.slug, "--yes", "--confirm", targetId(connection)], existing),
      /Instalación bloqueada/,
      "no se instala sobre una base existente",
    );
    await expectFailure(
      () => exec(baseEnv, buildCleanInstallSql({ business, ...release, migrations })),
      /Instalación bloqueada/,
      "el SQL generado tampoco modifica una base existente",
    );
    const after = await admin("select (select count(*) from public.items) || '|' || (select count(*) from public.pedidos) || '|' || (select count(*) from public.site_content);");
    assert(before === after, "los datos existentes se conservan");
    console.log("✓ Protección de bases existentes");
  } finally {
    if (created) await admin(`drop database if exists ${name} with (force);`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
