/** Datos ficticios y operaciones reales que usa la prueba de carga. */
import { randomUUID } from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";
import { ROOT } from "./backup-common.mjs";
import { lit } from "./load-cluster.mjs";

export const TASA = 50;
export const HISTORY_DAYS = 180;
const METHODS = ["efectivo_usd", "pago_movil", "tarjeta", "efectivo_usd", "efectivo_ves", "zelle"];
let sequence = 0;

export const nextCode = (prefix) => `LT${prefix}-${(++sequence).toString(36).toUpperCase()}`;
const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** Ejecuta como lo haría PostgREST: rol y claims fijados dentro de la misma transacción. */
export function identity(user) {
  if (!user) {
    return `set local role service_role; select set_config('request.jwt.claims', '{"role":"service_role"}', true); `;
  }
  const claims = { sub: user.id, role: "authenticated", aal: user.role === "gm" ? "aal2" : "aal1" };
  return `set local role authenticated; select set_config('request.jwt.claims', ${lit(claims)}, true); `;
}
const SERVICE = identity(null);

export function op(operacion, datos, actor = null, clave = randomUUID(), hash = `hash-${clave}`) {
  return (
    `${SERVICE}select public.ops_ejecutar(${lit(operacion)}, ${lit(datos)}::jsonb, ` +
    `${lit(actor)}::uuid, ${lit(clave)}, ${lit(hash)});`
  );
}
export const asService = (sql) => `${SERVICE}${sql}`;
export const asUser = (user, sql) => `${identity(user)}${sql}`;
/** PostgREST serializa el resultado como JSON en la base. */
export const jsonRows = (sql) => `select coalesce(json_agg(t), '[]')::text from (${sql}) t`;

export function orderRow(items, extra = {}) {
  const total = Math.round(items.reduce((s, i) => s + i.price * i.qty * 100, 0)) / 100;
  return {
    codigo: nextCode("P"),
    items_json: items,
    total_estimado: total,
    subtotal: total,
    descuento: 0,
    descuento_pct: 0,
    costo_envio: 0,
    zona_id: null,
    total_bs: Math.round(total * TASA * 100) / 100,
    tasa_usd_ves: TASA,
    nombre_cliente: "Cliente ficticio",
    telefono: null,
    notas: null,
    tipo: "local",
    direccion: null,
    retiro_tercero: false,
    reparto_modo: null,
    mesa: null,
    mesa_id: null,
    canal: "pos",
    metodo_pago: null,
    atendido_por: null,
    estado: "en_preparacion",
    preparacion_at: new Date().toISOString(),
    pagado_at: null,
    ...extra,
  };
}

export function createPayload(row) {
  return {
    row,
    telefono_cliente: row.telefono,
    nombre_cliente: row.nombre_cliente,
    respuesta: { estado: row.estado, subtotal: row.subtotal, total: row.total_estimado, total_bs: row.total_bs, tasa_usd_ves: TASA },
  };
}

export function chargePayload(id, row, estado, metodo, split = false) {
  const payload = {
    pedidos: [
      {
        id,
        esperado: { estado, total_estimado: row.total_estimado, canal: row.canal, mesa_id: row.mesa_id },
        patch: { metodo_pago: metodo, pagado_at: new Date().toISOString(), ...(estado === "esperando_pago" ? { estado: "pagado" } : {}) },
      },
    ],
    metodo_pago: metodo,
    referencia: null,
  };
  if (split) {
    const cents = Math.round(row.total_estimado * 100);
    const half = Math.floor(cents / 2);
    payload.partes = [
      { metodo_pago: "efectivo_usd", monto_usd: half / 100 },
      { metodo_pago: "pago_movil", monto_usd: (cents - half) / 100 },
    ];
  }
  return payload;
}

export const advancePayload = (id, from, to, pagadoAt = null) => ({
  id,
  patch: { estado: to },
  esperado: { estado: from, pagado_at: pagadoAt },
  devolver: false,
});

/** Ciclo completo de un pedido del POS exclusivamente con ops_ejecutar. */
export async function posCycle(connection, recorder, ctx, worker, n) {
  const cashier = ctx.cashiers[worker % ctx.cashiers.length].id;
  const first = Math.floor(Math.random() * ctx.items.length);
  const items = [
    { ...ctx.items[first], qty: 1 + (n % 2) },
    { ...ctx.items[(first + 7) % ctx.items.length], qty: 1 },
  ];
  const local = (worker + n) % 3 !== 0;
  const mesa = ctx.tables[(worker + n) % ctx.tables.length];
  const row = orderRow(items, {
    atendido_por: cashier,
    ...(local
      ? { mesa: `Mesa ${mesa.numero}`, mesa_id: mesa.id }
      : {
          tipo: "pickup",
          estado: "esperando_pago",
          preparacion_at: null,
          telefono: `58412${String(Math.floor(Math.random() * 5000)).padStart(7, "0")}`,
        }),
  });
  const created = await recorder.measure("crear_pedido_pos", () =>
    connection.json(op("crear_pedido_pos", createPayload(row), cashier)),
  );
  if (!created.ok) return false;
  const id = created.value.id;
  let estado = row.estado;
  let paid = null;
  const charge = async () => {
    const r = await recorder.measure("cobrar", () =>
      connection.json(op("cobrar", chargePayload(id, row, estado, pick(METHODS), n % 10 === 0), cashier)),
    );
    if (!r.ok) return false;
    ({ estado, pagado_at: paid } = r.value.cobrados[0]);
    return true;
  };
  const advance = async (to) => {
    const r = await recorder.measure("actualizar_pedido", () =>
      connection.discard(op("actualizar_pedido", advancePayload(id, estado, to, paid), cashier)),
    );
    if (r.ok) estado = to;
    return r.ok;
  };
  if (local) return (await advance("listo")) && (await advance("entregado")) && (await charge());
  return (await charge()) && (await advance("en_preparacion")) && (await advance("listo")) && (await advance("entregado"));
}

async function addUsers(db, role, count) {
  const users = Array.from({ length: count }, () => ({ id: randomUUID(), role }));
  const values = users.map((u, i) => `(${lit(u.id)}::uuid, ${lit(`${role}${i}`)})`).join(",");
  await db.query(`
    insert into auth.users (id, email) select id, name || '@example.com' from (values ${values}) v(id, name);
    insert into public.profiles (user_id, role, display_name) select id, ${lit(role)}, 'Ficticio ' || name from (values ${values}) v(id, name)
      on conflict (user_id) do update set role = excluded.role, display_name = excluded.display_name;`);
  return users;
}

export async function addItem(db, ctx, id, stock) {
  await db.query(
    `insert into public.items (id, categoria, titulo, precio, stock, disponible)
     values (${lit(id)}, ${lit(ctx.category)}, ${lit(`Producto ${id}`)}, 10, ${stock ?? "null"}, true)`,
  );
  return { id, title: `Producto ${id}`, price: 10, qty: 1 };
}

/**
 * Prepara personal, catálogo e historial. El historial se inserta en bloque sin
 * triggers (solo durante la carga inicial) y sus pagos llevan la fecha original.
 */
export async function seed(db, { history, active }) {
  await db.query(`select set_config('request.jwt.claims', '{"role":"service_role"}', false)`);
  const category = (await db.value("select categoria from public.items order by categoria limit 1")) ?? "general";
  const ctx = { category, items: [], history, active };
  [ctx.gm] = await addUsers(db, "gm", 1);
  [ctx.viewer] = await addUsers(db, "viewer", 1);
  ctx.cashiers = await addUsers(db, "recepcion", 8);
  ctx.cooks = await addUsers(db, "cocina", 4);
  ctx.waiters = await addUsers(db, "mesero", 4);

  // Catálogo real de la semilla más productos ficticios. Uno de cada cinco controla stock.
  await db.query(`
    insert into public.items (id, categoria, titulo, precio, disponible)
      select 'lt-item-' || n, ${lit(category)}, 'Producto ficticio ' || n, 4 + (n % 12) + 0.5, true from generate_series(1, 20) n;
    insert into public.mesas (numero, capacidad, activa, sort_order)
      select n, 4, true, n from generate_series(1, 20) n on conflict (numero) do nothing;
    update public.items set stock = 10000000
     where id in (select id from (select id, row_number() over (order by id) r from public.items where disponible) x where r % 5 = 0);`);
  ctx.items = await db.json(
    `select json_agg(json_build_object('id', id, 'title', titulo, 'price', precio) order by id) from public.items where disponible and precio > 0`,
  );
  ctx.tables = await db.json(`select json_agg(json_build_object('id', id, 'numero', numero)) from public.mesas where activa`);
  const cashierIds = `array[${ctx.cashiers.map((u) => `${lit(u.id)}::uuid`).join(",")}]`;

  await db.query(`
    begin;
    set local session_replication_role = replica;
    create temp table lt_items on commit drop as
      select (row_number() over (order by id) - 1)::int k, id, titulo, round(precio, 2) precio
        from public.items where disponible and precio > 0;
    create temp table lt_mesas on commit drop as
      select (row_number() over (order by numero) - 1)::int k, id, 'Mesa ' || numero etiqueta from public.mesas where activa;

    insert into public.caja_turnos (id, estado, abierto_at, cerrado_at, fondo_usd, tasa_bcv, total_esperado_usd, total_contado_usd, diferencia_usd)
      select md5('turno' || d)::uuid, 'cerrado', now() - make_interval(days => d + 1), now() - make_interval(days => d),
             20, ${TASA}, 1000, 1000, 0
        from generate_series(1, ${HISTORY_DAYS}) d;
    insert into public.caja_turnos (id, estado, abierto_at, fondo_usd, tasa_bcv)
      values (md5('turno0')::uuid, 'abierto', now() - interval '1 day', 20, ${TASA});

    with base as (
      select n, (now() - interval '10 minutes') - (n::float8 / ${history}) * interval '${HISTORY_DAYS} days' ts,
             (array['local','local','pickup','delivery','local'])[1 + n % 5] tipo,
             (array['pos','salon','web','pos','web'])[1 + n % 5] canal,
             (array[${METHODS.map(lit).join(",")}])[1 + (n / 7) % ${METHODS.length}] metodo
        from generate_series(1, ${history}) n
    )
    insert into public.pedidos (id, codigo, items_json, total_estimado, subtotal, total_bs, tasa_usd_ves, nombre_cliente,
                                telefono, estado, created_at, preparacion_at, listo_at, entregado_at, pagado_at,
                                tipo, canal, metodo_pago, atendido_por, mesa, mesa_id, stock_reservado)
    select md5('pedido' || n)::uuid, 'LTH-' || n,
           jsonb_build_array(
             jsonb_build_object('id', a.id, 'title', a.titulo, 'price', a.precio, 'qty', 1 + n % 2),
             jsonb_build_object('id', b.id, 'title', b.titulo, 'price', b.precio, 'qty', 1)),
           a.precio * (1 + n % 2) + b.precio, a.precio * (1 + n % 2) + b.precio,
           (a.precio * (1 + n % 2) + b.precio) * ${TASA}, ${TASA}, 'Cliente ' || (n % 4000),
           '58414' || lpad((n % 4000)::text, 7, '0'),
           case when n % 50 = 0 then 'cancelado' else 'entregado' end,
           ts, ts + interval '2 minutes', ts + interval '8 minutes',
           case when n % 50 = 0 then null else ts + interval '9 minutes' end,
           case when n % 50 = 0 then null else ts + interval '5 minutes' end,
           tipo, canal, case when n % 50 = 0 then null else metodo end,
           (${cashierIds})[1 + n % ${ctx.cashiers.length}],
           case when tipo = 'local' then m.etiqueta end, case when tipo = 'local' then m.id end, n % 50 <> 0
      from base
      join lt_items a on a.k = (n * 7) % ${ctx.items.length}
      join lt_items b on b.k = (n * 13 + 3) % ${ctx.items.length}
      join lt_mesas m on m.k = n % ${ctx.tables.length};

    insert into public.pagos (pedido_id, pedido_codigo, tipo, metodo_pago, moneda, importe, tasa, monto_usd, usuario_id, turno_id, origen, created_at)
      select id, codigo, 'cobro', metodo_pago,
             case when metodo_pago in ('pago_movil','efectivo_ves') then 'VES' else 'USD' end,
             case when metodo_pago in ('pago_movil','efectivo_ves') then total_bs else total_estimado end,
             tasa_usd_ves, total_estimado, atendido_por,
             md5('turno' || least(${HISTORY_DAYS}, floor(extract(epoch from (now() - pagado_at)) / 86400)::int))::uuid,
             case when canal = 'web' then 'web' else 'caja' end, pagado_at
        from public.pedidos where pagado_at is not null and codigo like 'LTH-%';

    -- Cuatro cambios auditados por pedido, como en un ciclo típico.
    insert into public.auditoria (tabla, registro_id, accion, usuario_id, actor_tipo, cambios, created_at)
      select 'pedidos', id::text, case when k = 0 then 'insert' else 'update' end, atendido_por, 'staff',
             jsonb_build_object('estado', jsonb_build_object('antes', 'en_preparacion', 'despues', 'listo')),
             created_at + make_interval(mins => k)
        from public.pedidos, generate_series(0, 3) k where codigo like 'LTH-%' order by 7;

    insert into public.gastos (fecha, categoria_id, concepto, moneda, monto, monto_usd, metodo_pago)
      select current_date - (n % ${HISTORY_DAYS}), 'insumos', 'Gasto ficticio', 'USD', 25, 25, 'efectivo_usd'
        from generate_series(1, ${Math.max(100, Math.floor(history / 10))}) n;
    commit;`);
  ctx.shift = await db.value("select md5('turno0')::uuid");

  // Pedidos en curso creados con las operaciones reales.
  for (let i = 0; i < active; i++) {
    const items = [{ ...ctx.items[i % ctx.items.length], qty: 1 }, { ...ctx.items[(i + 5) % ctx.items.length], qty: 2 }];
    const mesa = ctx.tables[i % ctx.tables.length];
    const kind = i % 4;
    if (kind === 3) {
      const row = orderRow(items, { codigo: nextCode("A"), tipo: "pickup", canal: "web", estado: "nuevo" });
      delete row.preparacion_at;
      delete row.pagado_at;
      await db.query(op("crear_pedido_web", createPayload(row)));
    } else if (kind === 2) {
      const row = orderRow(items, {
        codigo: nextCode("A"), tipo: "pickup", estado: "pagado", preparacion_at: null,
        pagado_at: new Date().toISOString(), metodo_pago: "tarjeta", atendido_por: ctx.cashiers[0].id,
      });
      await db.query(op("crear_pedido_pos", createPayload(row), ctx.cashiers[0].id));
    } else {
      const row = orderRow(items, { codigo: nextCode("A"), mesa: `Mesa ${mesa.numero}`, mesa_id: mesa.id, atendido_por: ctx.cashiers[0].id });
      const { id } = await db.json(op("crear_pedido_pos", createPayload(row), ctx.cashiers[0].id));
      if (i % 8 === 1) await db.query(op("actualizar_pedido", advancePayload(id, "en_preparacion", "listo"), ctx.cashiers[0].id));
    }
  }
  ctx.tokens = (await db.query("select token from public.pedido_portal_tokens")).map((r) => r[0]);
  [ctx.today, ctx.week, ctx.month, ctx.halfYear] = (
    await db.query(`select d, d - 6, d - 29, d - ${HISTORY_DAYS} from (select (now() at time zone 'America/Caracas')::date d) x`)
  )[0];
  await db.query("vacuum analyze");
  return ctx;
}

/* ---- Lecturas copiadas de la aplicación ---- */

const source = (file) => fsp.readFile(path.join(ROOT, "src", ...file.split("/")), "utf8");

function read(text, pattern, label) {
  const match = pattern.exec(text);
  if (!match) throw new Error(`No se encontró ${label} en el código de la aplicación; actualizá scripts/lib/load-data.mjs.`);
  return Number(match[1].replaceAll("_", ""));
}
const pollConst = /const POLL_MS\s*=\s*([\d_]+)/;
const debounce = /setTimeout\(\(\)\s*=>\s*void \w+\(\),\s*([\d_]+)\)/;

/** Intervalos leídos del código vigente. */
export async function appIntervals() {
  const [kitchen, pos, salon, desk, portal] = await Promise.all(
    ["kitchen/KitchenDisplay", "pos/PosApp", "salon/SalonApp", "gm/PedidosDesk", "pedido/PedidoPortal"].map((f) =>
      source(`components/${f}.tsx`),
    ),
  );
  return {
    cocina: read(kitchen, pollConst, "POLL_MS de cocina"),
    caja: read(pos, pollConst, "POLL_MS de caja"),
    salon: read(salon, pollConst, "POLL_MS de salón"),
    gm: read(desk, /fetchPedidos\(true\);\s*\},\s*([\d_]+)\)/, "intervalo de PedidosDesk"),
    portal: read(portal, /setInterval\(\(\)\s*=>\s*\{\s*if \(!document\.hidden\) void load\(\);\s*\},\s*([\d_]+)\)/, "intervalo del portal"),
    realtimeDebounce: read(kitchen, debounce, "espera de Realtime en cocina"),
  };
}

const KITCHEN_COLS = "id, codigo, items_json, nombre_cliente, notas, tipo, retiro_tercero, reparto_modo, mesa, canal, estado, preparacion_at, listo_at, recall_at, repartidor_id, created_at";
const POS_COLS = "id, codigo, items_json, total_estimado, subtotal, descuento, costo_envio, total_bs, nombre_cliente, telefono, direccion, notas, tipo, mesa, mesa_id, canal, estado, metodo_pago, metodo_pago_id, tasa_usdt_ves, comprobante_url, pago_referencia, motivo, ajuste_json, repartidor_id, pagado_at, retiro_tercero, reparto_modo, created_at";
const SALON_COLS = "id, codigo, items_json, total_estimado, subtotal, descuento, costo_envio, total_bs, nombre_cliente, notas, tipo, mesa, mesa_id, canal, estado, pagado_at, created_at";

export const READS = {
  cocina: `select ${KITCHEN_COLS} from public.pedidos where estado in ('pagado','disponible','en_preparacion','listo') and created_at >= now() - interval '24 hours' order by created_at asc limit 1000`,
  caja: `select ${POS_COLS} from public.pedidos where created_at >= now() - interval '48 hours' order by created_at desc limit 1000`,
  salon: `select ${SALON_COLS} from public.pedidos where tipo = 'local' and created_at >= now() - interval '18 hours' order by created_at desc limit 200`,
  gm: `select * from public.pedidos order by created_at desc limit 250`,
};
/** Proporción de pantallas en la mezcla de lecturas. */
export const READ_MIX = ["cocina", "caja", "salon"];

export async function gmRead(connection, recorder, ctx) {
  return (await recorder.measure("gm", () => connection.discard(asUser(ctx.gm, jsonRows(READS.gm))))).ok;
}

export async function staffRead(connection, recorder, ctx, worker, n) {
  const kind = READ_MIX[(worker + n) % READ_MIX.length];
  await recorder.measure(kind, async () => {
    let user;
    if (kind === "cocina") user = pick(ctx.cooks);
    else if (kind === "caja") user = pick(ctx.cashiers);
    else {
      user = pick(ctx.waiters);
      await connection.discard(asUser(user, jsonRows("select * from public.mesas where activa order by sort_order, numero")));
    }
    const [row] = await connection.discard(asUser(user, jsonRows(READS[kind])));
    if (!row) throw new Error("Lectura sin respuesta");
  });
}

export async function portalRead(connection, recorder, ctx) {
  await recorder.measure("portal", async () => {
    const id = await connection.value(asService(`select pedido_id, token from public.pedido_portal_tokens where token = ${lit(pick(ctx.tokens))}`));
    const code = await connection.value(asService(`select codigo from public.pedidos where id = ${lit(id)}`));
    await connection.discard(asService(jsonRows(`select * from public.pedidos where codigo = ${lit(code)}`)));
  });
}

export function reportQueries(ctx) {
  const month = `${lit(ctx.month)}, ${lit(ctx.today)}`;
  return {
    ventas_7d: `select public.reporte_ventas(${lit(ctx.week)}, ${lit(ctx.today)})`,
    ventas_30d: `select public.reporte_ventas(${month})`,
    contabilidad_30d: `select public.reporte_contabilidad(${month})`,
    detalle_pedidos_30d: `select public.reporte_detalle('pedidos', ${month}, null, 500)`,
    detalle_pagos_30d: `select public.reporte_detalle('pagos', ${month}, null, 500)`,
    arqueo: `select public.ops_arqueo(${lit(ctx.shift)}, ${TASA})`,
  };
}
