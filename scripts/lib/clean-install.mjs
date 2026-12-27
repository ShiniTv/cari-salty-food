/**
 * Genera la instalación limpia a partir de las migraciones existentes,
 * sin modificar los archivos originales que usa CARI.
 */
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./backup-common.mjs";

export const LAST_SEEDED_MIGRATION = "20261227000039";

/** Divide SQL en sentencias respetando cadenas, comentarios y bloques $$. */
export function splitSql(sql) {
  const parts = [];
  let start = 0;
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];
    if (ch === "-" && next === "-") {
      const end = sql.indexOf("\n", i + 2);
      i = end === -1 ? sql.length : end + 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      let depth = 1;
      i += 2;
      while (i < sql.length && depth > 0) {
        if (sql[i] === "/" && sql[i + 1] === "*") {
          depth++;
          i += 2;
        } else if (sql[i] === "*" && sql[i + 1] === "/") {
          depth--;
          i += 2;
        } else i++;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      const quote = ch;
      const escaped =
        quote === "'" &&
        i > 0 &&
        /[eE]/.test(sql[i - 1]) &&
        (i < 2 || !/[A-Za-z0-9_]/.test(sql[i - 2]));
      i++;
      while (i < sql.length) {
        if (escaped && sql[i] === "\\") {
          i += 2;
          continue;
        }
        if (sql[i] === quote) {
          if (sql[i + 1] === quote) {
            i += 2;
            continue;
          }
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === "$" && (i === 0 || !/[A-Za-z0-9_]/.test(sql[i - 1]))) {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i, i + 80));
      if (m) {
        const tag = m[0];
        const end = sql.indexOf(tag, i + tag.length);
        if (end === -1) throw new Error("Bloque SQL sin cerrar.");
        i = end + tag.length;
        continue;
      }
    }
    if (ch === ";") {
      parts.push(sql.slice(start, i + 1));
      start = i + 1;
    }
    i++;
  }
  if (start < sql.length) parts.push(sql.slice(start));
  return parts;
}

function leadingBody(statement) {
  let s = statement;
  for (;;) {
    const trimmed = s.trimStart();
    if (trimmed.startsWith("--")) {
      const end = trimmed.indexOf("\n");
      s = end === -1 ? "" : trimmed.slice(end + 1);
    } else if (trimmed.startsWith("/*")) {
      const end = trimmed.indexOf("*/");
      s = end === -1 ? "" : trimmed.slice(end + 2);
    } else {
      return trimmed;
    }
  }
}

const SEED_INSERT =
  /^insert\s+into\s+public\.(categorias|items|site_content|resenas|delivery_zonas|mesas|exchange_rates)\b/i;
const SEED_UPDATE = /^update\s+public\.(items|resenas)\b/i;

export function isCariSeed(file, statement) {
  if (file.slice(0, 14) > LAST_SEEDED_MIGRATION) return false;
  const body = leadingBody(statement);
  return SEED_INSERT.test(body) || SEED_UPDATE.test(body);
}

export function sqlLiteral(value) {
  if (value === null || value === undefined) return "null";
  return `'${String(value).replaceAll("'", "''")}'`;
}

export function readMigrations(root = ROOT) {
  const dir = path.join(root, "supabase", "migrations");
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((name) => ({ name, sql: fs.readFileSync(path.join(dir, name), "utf8").replace(/^\uFEFF/, "") }));
}

/** Devuelve la migración sin semillas de CARI y sin transacciones propias. */
export function cleanMigration(migration) {
  const kept = [];
  const seeds = [];
  for (const statement of splitSql(migration.sql)) {
    const body = leadingBody(statement);
    if (/^(begin|start\s+transaction|commit)\s*;\s*$/i.test(body)) {
      kept.push("\n");
      continue;
    }
    if (/^(rollback|abort)\b/i.test(body)) {
      throw new Error(`Transacción no admitida en ${migration.name}.`);
    }
    if (isCariSeed(migration.name, statement)) {
      seeds.push(body + "\n");
      kept.push("\n");
      continue;
    }
    if (
      migration.name === "20261227000033_organizaciones.sql" &&
      /^insert\s+into\s+public\.organizaciones\b/i.test(body)
    ) {
      seeds.push(body + "\n");
      kept.push(
        "\ninsert into public.organizaciones (id, nombre, slug)\n" +
          "values ('00000000-0000-4000-8000-000000000001', 'Nuevo negocio', 'nuevo-negocio');\n",
      );
      continue;
    }
    kept.push(statement);
  }
  return { sql: kept.join(""), seeds };
}

export function migrationRecord(migration) {
  const version = migration.name.slice(0, 14);
  const name = migration.name.slice(15).replace(/\.sql$/, "");
  return `insert into supabase_migrations.schema_migrations(version, name) values (${sqlLiteral(version)}, ${sqlLiteral(name)}) on conflict (version) do nothing;`;
}

export const MIGRATION_TABLE_SQL = `
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (
  version text primary key,
  statements text[],
  name text
);
`;

export const CARI_DATA_PATTERN =
  "cari salty|carisalty|cari\\.saltyfood|cari-five|cariburgers|san fernando de apure|0426-?0478368|584260478368|calle mu[ñn]oz|anareina44|marionnyg|aqu[ií] ser[aá]s un poco feliz|creadores de las burgers";

/** Busca datos identificables de CARI en todas las tablas públicas. */
export function cariScanSql() {
  return `
do $scan$
declare
  t record;
  n bigint;
  found_tables text[] := '{}';
begin
  for t in
    select c.relname
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace s on s.oid = c.relnamespace
     where s.nspname = 'public' and c.relkind in ('r', 'p')
  loop
    execute format('select count(*) from public.%I x where row_to_json(x)::text ~* %L', t.relname, ${sqlLiteral(CARI_DATA_PATTERN)})
      into n;
    if n > 0 then
      found_tables := found_tables || (t.relname || ' (' || n || ')');
    end if;
  end loop;
  if cardinality(found_tables) > 0 then
    raise exception 'Se detectaron datos de CARI en: %', array_to_string(found_tables, ', ');
  end if;
end
$scan$;
`;
}

export function validateBusiness(input) {
  const nombre = String(input.nombre ?? "").trim();
  const slug = String(input.slug ?? "").trim();
  const derived = slug
    .replace(/[^a-z0-9]/gi, "")
    .slice(0, 6)
    .toUpperCase();
  const prefijo = String(input.prefijo || (derived.length >= 2 ? derived : "PED")).trim().toUpperCase();

  if (!nombre || nombre.length > 120) throw new Error("Indicá --nombre con entre 1 y 120 caracteres.");
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 63) {
    throw new Error("Indicá --slug con letras minúsculas, números y guiones.");
  }
  if (!/^[A-Z0-9]{2,6}$/.test(prefijo)) throw new Error("--prefijo debe tener entre 2 y 6 letras o números.");

  let dominio = null;
  if (input.dominio) {
    const url = new URL(String(input.dominio));
    if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) {
      throw new Error("--dominio debe ser una URL https.");
    }
    if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
      throw new Error("--dominio debe contener solo el origen, por ejemplo https://pedidos.negocio.com.");
    }
    dominio = url.origin;
  }

  const control = input.control || "cliente";
  if (!["cliente", "proveedor"].includes(control)) {
    throw new Error("--control debe ser cliente o proveedor.");
  }
  const titularidad = {
    supabase: control,
    vercel: control,
    dominio: "cliente",
    datos: "cliente",
    codigo: "proveedor",
  };
  return { nombre, slug, prefijo, dominio, titularidad };
}

export const EMPTY_TARGET_SQL = `
do $empty$
begin
  perform pg_advisory_xact_lock(742004);
  if exists (
    select 1 from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r','p','v','m','S','f')
  ) then
    raise exception 'Instalación bloqueada: la base de destino ya contiene tablas. No se modificó ningún dato.';
  end if;
  if exists (
    select 1 from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
  ) then
    raise exception 'Instalación bloqueada: la base de destino ya contiene funciones.';
  end if;
  if to_regclass('auth.users') is null or to_regclass('storage.buckets') is null then
    raise exception 'El destino debe ser un proyecto Supabase nuevo.';
  end if;
  if exists (select 1 from auth.users) or exists (select 1 from storage.objects) then
    raise exception 'Instalación bloqueada: el proyecto ya contiene usuarios o archivos.';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is not null then
    if exists (select 1 from supabase_migrations.schema_migrations) then
      raise exception 'Instalación bloqueada: la base ya tiene migraciones registradas.';
    end if;
  end if;
end
$empty$;
`;

export function buildCleanInstallSql({ business, version, commit = null, migrations = readMigrations() }) {
  const b = validateBusiness(business);
  const last = migrations.at(-1)?.name.slice(0, 14) ?? null;
  const out = [
    "-- Instalación limpia de un negocio nuevo. Generado automáticamente.",
    "begin;",
    "set local standard_conforming_strings = on;",
    EMPTY_TARGET_SQL,
    MIGRATION_TABLE_SQL,
  ];
  for (const migration of migrations) {
    out.push(`-- Migración ${migration.name}`, cleanMigration(migration).sql, "\n", migrationRecord(migration));
  }
  out.push(
    "select set_config('app.instalacion_limpia', '1', true);",
    `select public.instalacion_inicializar(
      ${sqlLiteral(b.nombre)}, ${sqlLiteral(b.slug)}, ${sqlLiteral(b.prefijo)},
      ${sqlLiteral(version)}, ${sqlLiteral(commit)}, ${sqlLiteral(last)},
      ${sqlLiteral(b.dominio)}, ${sqlLiteral(JSON.stringify(b.titularidad))}::jsonb
    );`,
    "select set_config('app.instalacion_limpia', '', true);",
    cariScanSql(),
    "commit;",
    "",
  );
  return out.join("\n");
}

export function buildUpgradeSql({ pending, version, commit = null, slug = null, latest }) {
  const out = [
    "begin;",
    "set local standard_conforming_strings = on;",
    "select pg_advisory_xact_lock(742004);",
    `do $check$
begin
  if to_regclass('public.instalacion') is null then
    raise exception 'La base no tiene una instalación registrada por este instalador.';
  end if;
  ${
    slug
      ? `if not exists (
    select 1 from public.instalacion i join public.organizaciones o on o.id = i.organizacion_id
    where i.id and i.modo = 'clean' and o.slug = ${sqlLiteral(slug)}
  ) then
    raise exception 'La base no corresponde al negocio indicado.';
  end if;`
      : ""
  }
end
$check$;`,
    MIGRATION_TABLE_SQL,
  ];
  for (const migration of pending) {
    out.push(
      `-- Migración ${migration.name}`,
      cleanMigration(migration).sql,
      "\n",
      migrationRecord(migration),
    );
  }
  out.push(
    `select public.instalacion_registrar_version(${sqlLiteral(version)}, ${sqlLiteral(commit)}, ${sqlLiteral(latest)}, 'actualizacion', null);`,
    "commit;",
    "",
  );
  return out.join("\n");
}
