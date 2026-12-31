/**
 * Pruebas de RLS y concurrencia contra una base local desechable.
 * Uso: TEST_DATABASE_URL=postgresql://... node scripts/test-db.mjs
 */
import path from "node:path";
import { randomUUID } from "node:crypto";
import { ROOT, isLocalHost, isMain, pgBin, pgEnv, required, run } from "./lib/backup-common.mjs";

function assert(condition, message) {
  if (!condition) throw new Error(`Prueba fallida: ${message}`);
}

export async function runDatabaseTests(connection, env = process.env) {
  const dbEnv = pgEnv(connection, env);
  if (!isLocalHost(dbEnv.PGHOST)) {
    throw new Error("Las pruebas de base de datos solo se ejecutan contra localhost.");
  }

  const psql = (args, input, allowFailure = false) =>
    run(pgBin("psql", env), ["-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", ...args], {
      env: dbEnv,
      input,
      allowFailure,
    });

  await psql(["-f", path.join(ROOT, "supabase", "tests", "organizaciones.sql")]);
  console.log("✓ RLS, sincronización y restricciones de organizaciones");

  await psql(["-f", path.join(ROOT, "supabase", "tests", "seguridad_mfa_portal.sql")]);
  console.log("✓ MFA de administradores y tokens del portal");

  await psql(["-f", path.join(ROOT, "supabase", "tests", "operaciones.sql")]);
  console.log("✓ Pagos, auditoría, inventario e idempotencia");

  await psql(["-f", path.join(ROOT, "supabase", "tests", "rendimiento_rls.sql")]);
  console.log("✓ RLS evaluado una vez, parches por clave y arqueo");

  // Dos envíos simultáneos del mismo pedido y del mismo cobro.
  const clave = `concurrencia-${randomUUID()}`;
  const codigo = `E2E-${randomUUID().slice(0, 8).toUpperCase()}`;
  const servicio = `set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role"}', true);`;
  try {
    const crear = (sufijo) =>
      psql(
        [],
        `begin;
         ${servicio}
         select public.ops_ejecutar('crear_pedido_web',
           '{"row":{"codigo":"${codigo}${sufijo}","items_json":[],"total_estimado":10,"estado":"nuevo","canal":"web"}}',
           null, '${clave}', 'crear');
         select pg_sleep(0.3);
         commit;`,
      );
    await Promise.all([crear("A"), crear("B")]);
    const pedidos = await psql([], `select id from public.pedidos where codigo in ('${codigo}A','${codigo}B');`);
    const ids = pedidos.stdout.trim().split(/\s+/).filter(Boolean);
    assert(ids.length === 1, "dos envíos simultáneos deben crear un solo pedido");

    const cobrar = () =>
      psql(
        [],
        `begin;
         ${servicio}
         select public.ops_ejecutar('cobrar',
           '{"metodo_pago":"efectivo_usd","pedidos":[{"id":"${ids[0]}","patch":{}}]}',
           null, '${clave}-cobro', 'cobrar');
         select pg_sleep(0.3);
         commit;`,
      );
    await Promise.all([cobrar(), cobrar()]);
    const pagos = await psql([], `select count(*), coalesce(sum(monto_usd),0) from public.pagos where pedido_id = '${ids[0]}';`);
    assert(pagos.stdout.trim() === "1|10.00", `dos cobros simultáneos deben registrar un solo pago: ${pagos.stdout}`);
    console.log("✓ Pedidos y cobros concurrentes idempotentes");
  } finally {
    await psql(
      [],
      `begin;
       select set_config('app.limpieza_pruebas', '1', true);
       create temporary table e2e_borrar on commit drop as
         select id from public.pedidos where codigo in ('${codigo}A','${codigo}B');
       delete from public.pagos_turno_diferido where pago_id in
         (select id from public.pagos where pedido_id in (select id from e2e_borrar));
       delete from public.auditoria where registro_id in (select id::text from e2e_borrar)
         or registro_id in (select id::text from public.pagos where pedido_id in (select id from e2e_borrar));
       delete from public.pagos where pedido_id in (select id from e2e_borrar);
       delete from public.pedidos where id in (select id from e2e_borrar);
       delete from public.auditoria where tabla = 'pedidos' and registro_id in (select id::text from e2e_borrar);
       delete from public.operaciones_idempotentes where clave in ('${clave}', '${clave}-cobro');
       commit;`,
    );
  }

  await psql(["-f", path.join(ROOT, "supabase", "tests", "reportes.sql")]);
  console.log("✓ Reportes SQL de ventas, contabilidad, conciliación y paginación");

  await psql(["-f", path.join(ROOT, "supabase", "tests", "suscripciones.sql")]);
  console.log("✓ Suscripciones, exportación, soporte temporal y costos");

  const org = randomUUID();
  const slug = `concurrencia-${org.slice(0, 8)}`;
  const turnoA = randomUUID();
  const turnoB = randomUUID();

  const cleanup = async () => {
    await psql(
      [],
      `begin;
       delete from public.cajas where organizacion_id = '${org}';
       delete from public.sucursales where organizacion_id = '${org}';
       delete from public.organizaciones where id = '${org}';
       commit;`,
    );
  };

  try {
    // Dos transacciones crean simultáneamente la misma organización.
    const create = (delay) =>
      psql(
        [],
        `begin;
         insert into public.organizaciones (id, nombre, slug) values ('${org}', 'Concurrencia ficticia', '${slug}');
         select pg_sleep(${delay});
         commit;`,
        true,
      );
    const created = await Promise.all([create(0.5), create(0.5)]);
    assert(created.filter((r) => r.code === 0).length === 1, "solo una creación concurrente de la organización debe completarse");

    const counts = await psql(
      [],
      `select
         (select count(*) from public.sucursales where organizacion_id = '${org}'),
         (select count(*) from public.cajas where organizacion_id = '${org}');`,
    );
    assert(counts.stdout.trim() === "1|1", "la organización debe tener una sucursal y una caja");
    console.log("✓ Creación concurrente de organización");

    const open = await psql([], "select count(*) from public.caja_turnos where estado = 'abierto';");
    assert(open.stdout.trim() === "0", "la base de pruebas no debe tener turnos abiertos antes de la prueba");

    const shift = (id) =>
      psql(
        [],
        `begin;
         insert into public.caja_turnos (id, estado) values ('${id}', 'abierto');
         select pg_sleep(0.5);
         commit;`,
        true,
      );
    const shifts = await Promise.all([shift(turnoA), shift(turnoB)]);
    assert(shifts.filter((r) => r.code === 0).length === 1, "solo un turno concurrente debe quedar abierto");
    const loser = shifts.find((r) => r.code !== 0);
    assert(/duplicate key|unique/i.test(loser.stderr), `el segundo turno debe fallar por unicidad: ${loser.stderr}`);
    console.log("✓ Apertura concurrente de turnos de caja");

    // Cambios concurrentes del mismo perfil: la membresía final debe coincidir con profiles.
    const user = randomUUID();
    try {
      await psql([], `insert into auth.users (id, email) values ('${user}', 'concurrencia-${user}@example.com');`);
      const updates = await Promise.all(
        ["cocina", "recepcion", "mesero", "gm"].map((role) =>
          psql([], `begin; update public.profiles set role = '${role}' where user_id = '${user}'; select pg_sleep(0.1); commit;`, true),
        ),
      );
      assert(updates.every((r) => r.code === 0), "las actualizaciones concurrentes de perfil deben completarse");
      const synced = await psql(
        [],
        `select count(*) from public.profiles p join public.membresias m on m.user_id = p.user_id
         where p.user_id = '${user}' and m.sincronizada_perfil
           and m.rol = case when p.role = 'gm' then 'propietario' else p.role end;`,
      );
      assert(synced.stdout.trim() === "1", "la membresía final debe coincidir con el perfil");
      console.log("✓ Sincronización concurrente de perfiles");
    } finally {
      await psql([], `delete from auth.users where id = '${user}';`);
    }
  } finally {
    await psql([], `delete from public.caja_turnos where id in ('${turnoA}', '${turnoB}');`);
    await cleanup();
  }
}

if (isMain(import.meta.url)) {
  runDatabaseTests(required("TEST_DATABASE_URL")).catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
