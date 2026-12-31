/** Diagnóstico en el clúster desechable: cuánto cuestan las operaciones aisladas y por qué. */
import { performance } from "node:perf_hooks";
import { lit } from "./load-cluster.mjs";
import { READS, TASA, addItem, advancePayload, asService, asUser, createPayload, identity, op, orderRow } from "./load-data.mjs";
import { Recorder, percentiles, runClosedLoop } from "./load-metrics.mjs";

async function time(db, sql, times = 5) {
  const samples = [];
  for (let i = 0; i < times; i++) {
    const start = performance.now();
    await db.discard(sql);
    samples.push(performance.now() - start);
    if (samples.at(-1) > 500) break;
  }
  return percentiles(samples).p50;
}

/** Filas recorridas secuencialmente por una sentencia. */
async function seqRows(db, sql) {
  const snapshot = async () => {
    await db.query("select pg_stat_force_next_flush(); ");
    await db.query("select pg_stat_clear_snapshot()");
    return new Map(
      (await db.query("select relname, seq_tup_read from pg_stat_user_tables where schemaname = 'public'")).map(([t, n]) => [t, Number(n)]),
    );
  };
  const before = await snapshot();
  await db.discard(sql);
  const after = await snapshot();
  return Object.fromEntries([...after].map(([t, n]) => [t, n - (before.get(t) ?? 0)]).filter(([, n]) => n >= 1000));
}

export async function diagnoseReads(db, ctx) {
  const users = { cocina: ctx.cooks[0], caja: ctx.cashiers[0], salon: ctx.waiters[0], gm: ctx.gm };
  const reads = {};
  const safeTime = (sql) => time(db, sql).catch((e) => (e.code === "57014" ? null : Promise.reject(e)));
  for (const [name, sql] of Object.entries(READS)) {
    const plan = (await db.query(asUser(users[name], `explain (costs off) ${sql}`))).map((r) => r[0]);
    reads[name] = {
      conRlsMs: await safeTime(asUser(users[name], `select count(*) from (${sql}) t`)),
      sinRlsMs: await time(db, asService(`select count(*) from (${sql}) t`)),
      recorridoSecuencial: plan.some((l) => l.includes("Seq Scan")),
      plan: plan.slice(0, 8).map((l) => l.trim()),
    };
  }

  // Experimento revertido: evaluar las funciones de rol una vez por consulta y no por fila.
  const policies = await db.query(
    `select policyname, qual from pg_policies where schemaname = 'public' and tablename = 'pedidos'
      and cmd = 'SELECT' and qual ~ '(is_staff|staff_role)\\(\\)' and qual !~* 'select'`,
  );
  if (policies.length) {
    try {
      for (const [name, sql] of Object.entries(READS)) {
        await db.query("begin");
        for (const [policy, qual] of policies) {
          const wrapped = qual.replace(/\b(is_staff|staff_role)\(\)/g, "(select public.$1())");
          await db.query(`alter policy "${policy}" on public.pedidos using (${wrapped})`);
        }
        reads[name].rlsUnaVezMs = await safeTime(`${identity(users[name])}select count(*) from (${sql}) t`);
        await db.query("rollback");
      }
    } catch (error) {
      await db.query("rollback");
      if (error.fatal) throw error;
      console.log(`  (se omitió el experimento de RLS: ${error.message})`);
    }
  }
  return reads;
}

export async function diagnoseReports(db, ctx, queries) {
  const long = `${lit(ctx.halfYear)}, ${lit(ctx.today)}`;
  const all = {
    ...queries,
    auditoria: `select public.reporte_detalle('auditoria', null, null, null, 100)`,
    ventas_180d: `select public.reporte_ventas(${long})`,
    detalle_pedidos_180d: `select public.reporte_detalle('pedidos', ${long}, null, 500)`,
    detalle_pagos_180d: `select public.reporte_detalle('pagos', ${long}, null, 500)`,
  };
  const out = {};
  for (const [name, sql] of Object.entries(all)) {
    const recorder = new Recorder();
    const r = await recorder.measure(name, () => db.discard(asService(sql)));
    out[name] = { ms: Math.round(recorder.samples[0]), error: r.ok ? null : r.error.message };
  }
  out.arqueoFilasSecuenciales = await seqRows(db, asService(`select public.ops_arqueo(${lit(ctx.shift)}, ${TASA})`));
  return out;
}

async function advanceCost(db, ctx, item, times = 15) {
  const cashier = ctx.cashiers[0].id;
  const ids = [];
  for (let i = 0; i < times + 1; i++) {
    ids.push((await db.json(op("crear_pedido_pos", createPayload(orderRow([item])), cashier))).id);
  }
  const probe = ids.pop();
  const rows = await seqRows(db, op("actualizar_pedido", advancePayload(probe, "en_preparacion", "listo"), cashier));
  const samples = [];
  for (const id of ids) {
    samples.push(await time(db, op("actualizar_pedido", advancePayload(id, "en_preparacion", "listo"), cashier), 1));
  }
  return { p50: percentiles(samples).p50, filasSecuenciales: rows };
}

export async function diagnoseWrites(db, ctx, connections, seconds) {
  const out = {};
  const free = await addItem(db, ctx, "lt-diag-libre", null);

  // Cambio de estado por ops_ejecutar frente al UPDATE directo que hace cocina.
  out.actualizarPedido = await advanceCost(db, ctx, free);
  const direct = [];
  for (let i = 0; i < 15; i++) {
    const { id } = await db.json(op("crear_pedido_pos", createPayload(orderRow([free])), ctx.cashiers[0].id));
    direct.push(await time(db, asUser(ctx.cooks[0], `update public.pedidos set estado = 'listo' where id = ${lit(id)}`), 1));
  }
  out.updateDirectoCocinaMs = percentiles(direct).p50;

  // Experimento reversible, solo en esta base: un índice de expresión para `id::text`.
  const definition = (await db.value(
    "select string_agg(prosrc, '') from pg_proc where proname = 'ops_aplicar_patch' and pronamespace = 'public'::regnamespace",
  )) ?? "";
  if (/id::text\s*=/.test(definition)) {
    await db.query(`create index lt_tmp_id_text on public.pedidos ((id::text)); analyze public.pedidos;`);
    out.actualizarPedidoConIndice = await advanceCost(db, ctx, free);
    await db.query("drop index lt_tmp_id_text");
  }

  // Altas simultáneas sobre el mismo producto sin control de stock frente a productos distintos.
  const own = [];
  for (let i = 0; i < connections.length; i++) own.push(await addItem(db, ctx, `lt-diag-${i}`, null));
  const burst = async (choose) => {
    const r = await runClosedLoop(connections, { seconds, monitor: db }, async (c, rec, w) =>
      (await rec.measure("crear", () => c.discard(op("crear_pedido_pos", createPayload(orderRow([choose(w)])), ctx.cashiers[0].id)))).ok);
    return { altasPorSegundo: r.operacionesPorSegundo, p95: r.p95, esperas: r.esperas };
  };
  out.altasProductoDistinto = await burst((w) => own[w]);
  out.altasMismoProductoSinStock = await burst(() => free);

  // ¿Una alta bloquea la fila del catálogo aunque el producto no controle existencias?
  const data = lit(createPayload(orderRow([free])));
  await db.query(`begin; ${identity(null)}select public.ops_ejecutar('crear_pedido_pos', ${data}::jsonb, ${lit(ctx.cashiers[0].id)});`);
  try {
    await connections[0].query(`select 1 from public.items where id = ${lit(free.id)} for update nowait`);
    out.bloqueaProductoSinStock = false;
  } catch (error) {
    if (error.code !== "55P03") throw error;
    out.bloqueaProductoSinStock = true;
  } finally {
    await db.query("rollback");
  }
  return out;
}
