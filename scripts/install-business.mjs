/**
 * Instala o actualiza un negocio dedicado sin datos de CARI.
 *
 *   node scripts/install-business.mjs --nombre "Pizza Norte" --slug pizza-norte
 *   node scripts/install-business.mjs --nombre "Pizza Norte" --slug pizza-norte --yes --confirm <destino>
 *
 * La conexión se lee de INSTALL_DATABASE_URL. Sin --yes solo muestra el plan.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { ROOT, isInside, isLocalHost, isMain, pgBin, pgEnv, run } from "./lib/backup-common.mjs";
import {
  buildCleanInstallSql,
  buildUpgradeSql,
  cariScanSql,
  cleanMigration,
  readMigrations,
  sqlLiteral,
  validateBusiness,
} from "./lib/clean-install.mjs";
import { projectList, supabaseProjectId } from "../src/lib/environmentGuard.mjs";

const HELP = `
Instalación limpia de un negocio dedicado

  INSTALL_DATABASE_URL   conexión PostgreSQL del proyecto Supabase del cliente

  node scripts/install-business.mjs --nombre "Pizza Norte" --slug pizza-norte [opciones]

Opciones:
  --prefijo PIZZ          prefijo de pedidos (2 a 6 caracteres)
  --dominio URL           dominio público, por ejemplo https://pedidos.pizzanorte.com
  --control cliente       propietario de Supabase y Vercel: cliente (predeterminado) o proveedor
  --owner-email EMAIL     asignar rol gm a una cuenta ya creada en Authentication
  --upgrade               aplicar migraciones pendientes a un negocio instalado
  --status                mostrar versión y estado del negocio
  --output ARCHIVO        guardar la instalación SQL para revisarla o ejecutarla manualmente
  --export-seeds ARCHIVO  exportar por separado las semillas históricas de CARI
  --yes --confirm DESTINO ejecutar; el destino aparece en la ejecución de prueba

Sin --yes no se modifica la base de datos.
`;

export function parseArgs(args) {
  const values = new Set([
    "nombre", "slug", "prefijo", "dominio", "control", "owner-email",
    "output", "export-seeds", "confirm",
  ]);
  const flags = new Set(["yes", "upgrade", "status", "help"]);
  const result = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith("--")) throw new Error(`Argumento desconocido: ${arg}`);
    const eq = arg.indexOf("=");
    const key = arg.slice(2, eq === -1 ? undefined : eq);
    if (flags.has(key) && eq === -1) {
      result[key] = true;
    } else if (values.has(key)) {
      const value = eq === -1 ? args[++i] : arg.slice(eq + 1);
      if (value === undefined || value.startsWith("--")) throw new Error(`Falta el valor de --${key}.`);
      result[key] = value;
    } else {
      throw new Error(`Opción desconocida: --${key}`);
    }
  }
  return result;
}

export function releaseInfo(env = process.env, root = ROOT) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  let commit = env.VERCEL_GIT_COMMIT_SHA || env.GITHUB_SHA || null;
  if (!commit) {
    try {
      commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    } catch {
      commit = null;
    }
  }
  if (commit && !/^[0-9a-f]{7,40}$/i.test(commit)) commit = null;
  return { version: String(pkg.version), commit: commit ? commit.toLowerCase() : null };
}

function writeOutside(file, content) {
  const target = path.resolve(file);
  if (isInside(ROOT, target)) {
    throw new Error("Guardá el archivo generado fuera del repositorio.");
  }
  fs.writeFileSync(target, content, { encoding: "utf8", flag: "wx" });
  console.log(`Archivo generado: ${target}`);
}

export function targetId(connection) {
  return supabaseProjectId(connection);
}

function ownerSql(email, slug) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("--owner-email no es un correo válido.");
  return `
begin;
do $owner$
declare
  v_user uuid;
  v_count integer;
begin
  select count(*) into v_count from auth.users where lower(email) = lower(${sqlLiteral(email)});
  if v_count <> 1 then
    raise exception 'No existe una única cuenta con ese correo. Creala primero en Supabase Authentication.';
  end if;
  select id into v_user from auth.users where lower(email) = lower(${sqlLiteral(email)});
  if not exists (
    select 1 from public.instalacion i join public.organizaciones o on o.id = i.organizacion_id
    where i.id and i.modo = 'clean' and o.slug = ${sqlLiteral(slug)}
  ) then
    raise exception 'La base no corresponde al negocio indicado.';
  end if;
  insert into public.profiles(user_id, role, display_name)
  values (v_user, 'gm', 'Dueño')
  on conflict (user_id) do update set role = 'gm';
end
$owner$;
commit;
`;
}

export async function main(args = process.argv.slice(2), env = process.env) {
  const opts = parseArgs(args);
  if (opts.help) {
    console.log(HELP);
    return;
  }
  const migrations = readMigrations();
  const release = releaseInfo(env);

  if (opts["export-seeds"]) {
    const seeds = migrations.flatMap((m) => {
      const extracted = cleanMigration(m).seeds;
      return extracted.length ? [`-- ${m.name}`, ...extracted] : [];
    });
    writeOutside(opts["export-seeds"], "-- Semillas históricas exclusivas de CARI.\n" + seeds.join("\n"));
    return;
  }

  const slug = opts.slug;
  let business = null;
  if (!opts.upgrade && !opts.status) business = validateBusiness(opts);
  if (opts.upgrade && !slug) throw new Error("Indicá --slug del negocio que querés actualizar.");
  if (opts["owner-email"]) {
    if (!slug) throw new Error("Indicá --slug para asignar el dueño.");
    ownerSql(opts["owner-email"], slug);
  }

  if (opts.output) {
    if (!business) throw new Error("--output solo genera una instalación nueva.");
    writeOutside(opts.output, buildCleanInstallSql({ business, ...release, migrations }));
    return;
  }

  const connection = env.INSTALL_DATABASE_URL;
  if (!connection) throw new Error("Falta INSTALL_DATABASE_URL. Usá --help para ver las opciones.");
  const dbEnv = pgEnv(connection, env);
  const target = targetId(connection);
  const sql = async (input) =>
    (
      await run(pgBin("psql", env), ["-X", "-q", "-At", "-v", "ON_ERROR_STOP=1"], {
        env: dbEnv,
        input: `set client_min_messages = warning;\n${input}`,
      })
    ).stdout.trim();

  const state = JSON.parse(
    await sql(`
      select json_build_object(
        'tablas', (select count(*) from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
                   where n.nspname='public' and c.relkind in ('r','p')),
        'instalacion', to_regclass('public.instalacion') is not null,
        'historial', to_regclass('supabase_migrations.schema_migrations') is not null
      );
    `),
  );

  let current = null;
  if (state.instalacion) {
    const raw = await sql(`
      select coalesce((
        select row_to_json(x)::text from (
          select i.modo, o.nombre, o.slug, i.publicado_at is not null as publicado,
                 i.version_app, i.commit_git, i.version_migracion, i.dominio, i.titularidad
            from public.instalacion i
            join public.organizaciones o on o.id = i.organizacion_id
           where i.id
        ) x
      ), 'null');
    `);
    current = JSON.parse(raw);
  }

  if (opts.status) {
    console.log(JSON.stringify({ destino: target, instalacion: current }, null, 2));
    if (current?.modo === "clean") {
      await sql(cariScanSql());
      console.log("No se detectaron datos de CARI.");
    }
    return;
  }

  console.log(`Destino: ${target}`);
  let script = "";
  let action = "";

  if (opts.upgrade) {
    if (!current || current.modo !== "clean" || current.slug !== slug) {
      throw new Error("Actualización bloqueada: la base no corresponde a la instalación limpia indicada.");
    }
    if (!state.historial) throw new Error("No existe el historial de migraciones.");
    const applied = new Set(
      (await sql("select version from supabase_migrations.schema_migrations order by version;"))
        .split(/\r?\n/)
        .filter(Boolean),
    );
    const known = new Set(migrations.map((m) => m.name.slice(0, 14)));
    const unknown = [...applied].filter((v) => !known.has(v));
    if (unknown.length) {
      throw new Error(`La base tiene migraciones más recientes que este código: ${unknown.join(", ")}.`);
    }
    const pending = migrations.filter((m) => !applied.has(m.name.slice(0, 14)));
    const latestApplied = [...applied].sort().at(-1) || "";
    const outOfOrder = pending.filter((m) => m.name.slice(0, 14) < latestApplied);
    if (outOfOrder.length) {
      throw new Error(`Hay migraciones pendientes anteriores a la última aplicada: ${outOfOrder.map((m) => m.name).join(", ")}.`);
    }
    action = "actualizar";
    console.log(`Negocio: ${current.nombre}. Migraciones pendientes: ${pending.length}.`);
    for (const m of pending) console.log(`  ${m.name}`);
    script = buildUpgradeSql({
      pending,
      ...release,
      slug,
      latest: migrations.at(-1).name.slice(0, 14),
    });
  } else if (current?.modo === "clean") {
    if (current.slug !== business.slug) {
      throw new Error("Instalación bloqueada: la base pertenece a otro negocio.");
    }
    action = "conservar";
    console.log(`El negocio ${current.nombre} ya está instalado. Se conservan todos sus datos.`);
    console.log("Para aplicar una versión nueva usá --upgrade.");
  } else {
    if (state.tablas > 0) {
      throw new Error("Instalación bloqueada: la base de destino ya contiene tablas. No se modificó ningún dato.");
    }
    action = "instalar";
    console.log(`Negocio nuevo: ${business.nombre} (${business.slug}). Migraciones: ${migrations.length}.`);
    console.log("Se creará el esquema sin semillas de CARI. El sitio quedará sin publicar.");
    script = buildCleanInstallSql({ business, ...release, migrations });
  }

  // La instalación inicial nunca puede apuntar a una base de producción ya registrada.
  // Un cliente nuevo puede tener su propia producción; se registra después de instalarlo.
  const production = projectList(env.CARI_PRODUCTION_SUPABASE_REFS);
  if (action === "instalar" && production.includes(target)) {
    throw new Error("Instalación bloqueada: el destino está registrado como producción existente.");
  }

  if (!opts.yes) {
    console.log(`Prueba sin cambios. Para ejecutar: --yes --confirm ${target}`);
    printDeployment(business, current);
    return;
  }
  if (opts.confirm !== target) {
    throw new Error(`Confirmá el destino con --confirm ${target}.`);
  }
  if (!isLocalHost(dbEnv.PGHOST) && env.INSTALL_ALLOW_REMOTE !== "1") {
    throw new Error("Para modificar una base remota definí INSTALL_ALLOW_REMOTE=1 explícitamente.");
  }

  if (script) await sql(script);
  if (opts["owner-email"]) {
    await sql(ownerSql(opts["owner-email"], slug));
    console.log("Cuenta del dueño asignada con rol gm.");
  }
  console.log(action === "actualizar" ? "Actualización completada." : action === "instalar" ? "Instalación completada." : "Instalación existente conservada.");
  printDeployment(business, current);
}

function printDeployment(business, current) {
  const domain = business?.dominio || current?.dominio;
  console.log("\nVariables del proyecto Vercel del cliente:");
  console.log("PUBLIC_CARI_INSTALLATION=clean");
  if (domain) console.log(`PUBLIC_SITE_URL=${domain}`);
  console.log("Completá las credenciales de Supabase siguiendo docs/ONBOARDING_CLIENTE.md.");
}

if (isMain(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
