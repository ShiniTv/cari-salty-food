/**
 * Prueba de carga de la base de datos sobre un clúster PostgreSQL local desechable.
 * No acepta URLs de conexión, no lee .env.local y no usa servicios remotos.
 * Uso: node scripts/test-load.mjs [--rapido] [--segundos=8] [--historial=30000] [--estricto] [--json=archivo]
 */
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { isInside, ROOT } from "./lib/backup-common.mjs";
import { applyMigrations, connect, createCluster, lit, removeCluster, startCluster } from "./lib/load-cluster.mjs";
import { runContention } from "./lib/load-contention.mjs";
import { READ_MIX, READS, appIntervals, asService, asUser, gmRead, portalRead, posCycle, reportQueries, seed, staffRead } from "./lib/load-data.mjs";
import { classifyFailures } from "./lib/load-failures.mjs";
import { diagnoseReads, diagnoseReports, diagnoseWrites } from "./lib/load-diagnostics.mjs";
import { Recorder, passes, runClosedLoop, table } from "./lib/load-metrics.mjs";

const MAX_ERROR_RATE = 0.01;
const LIMITS = {
  pedidos: { p95: 500, errorRate: MAX_ERROR_RATE },
  lecturas: { p95: 300, errorRate: MAX_ERROR_RATE },
  gm: { p95: 1000, errorRate: MAX_ERROR_RATE },
  portal: { p95: 300, errorRate: MAX_ERROR_RATE },
  reportes: { p95: 2000, errorRate: MAX_ERROR_RATE },
  contencion: { p95: 1000, errorRate: MAX_ERROR_RATE },
  mixto: { p95: 800, errorRate: MAX_ERROR_RATE },
};
const UTILIZATION = 0.7;
const ASSUMED = { orderEverySeconds: 60, busyRefreshSeconds: 2, reportEverySeconds: 60 };
const STATEMENT_TIMEOUT = "10s";
const BUDGET_SECONDS = 420;

const HELP = `Prueba de carga local (docs/PRUEBA_CARGA.md)
  --rapido         Corrida reducida para comprobar el script
  --segundos=N     Duración de cada escalón (2-20, por defecto 8)
  --historial=N    Pedidos históricos (1000-200000, por defecto 30000)
  --estricto       Falla si algún escenario no aprueba ni su primer escalón
  --json=RUTA      Guarda los resultados fuera del repositorio`;

function options() {
  const { values } = parseArgs({
    options: {
      rapido: { type: "boolean", default: false },
      segundos: { type: "string" },
      historial: { type: "string" },
      estricto: { type: "boolean", default: false },
      json: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  const int = (name, fallback, min, max) => {
    const n = values[name] === undefined ? fallback : Number(values[name]);
    if (!Number.isInteger(n) || n < min || n > max) throw new Error(`--${name} debe ser un entero entre ${min} y ${max}.`);
    return n;
  };
  const quick = values.rapido;
  if (values.json && isInside(ROOT, values.json)) throw new Error("--json debe apuntar fuera del repositorio.");
  return {
    ...values,
    seconds: int("segundos", quick ? 2 : 8, 2, 20),
    history: int("historial", quick ? 3000 : 30000, 1000, 200000),
    active: quick ? 20 : 60,
    rounds: quick ? 2 : 8,
    steps: quick
      ? { pedidos: [2, 8], lecturas: [2, 8], gm: [1, 2], portal: [4], reportes: [1, 2], contencion: [10, 20], mixto: [4, 8] }
      : {
          pedidos: [1, 4, 8, 16, 32, 64],
          lecturas: [1, 4, 8, 16, 32, 64],
          gm: [1, 2, 4, 8],
          portal: [4, 16, 32],
          reportes: [1, 2, 4, 8],
          contencion: [20, 50, 100],
          mixto: [8, 16, 32],
        },
  };
}

const fmt = (n) => n.toLocaleString("es-VE");
const pct = (r) => `${(r.tasaError * 100).toFixed(2)}%`;

function printSteps(steps, extra) {
  console.log(table([
    ["conex.", "ops/s", ...(extra ? [extra[0]] : []), "ops", "p50 ms", "p95 ms", "p99 ms", "errores", "resultado"],
    ...steps.map((s) => [s.conexiones, s.operacionesPorSegundo, ...(extra ? [extra[1](s)] : []), s.operaciones,
      s.p50, s.p95, s.p99, pct(s), s.aprobado ? "OK" : "FALLA"]),
  ]));
  for (const s of steps) {
    for (const [message, n] of Object.entries(s.detalleErrores).slice(0, 3)) console.log(`  ! [${s.conexiones}] ${n}× ${message}`);
  }
  const last = steps.at(-1);
  console.log(`  Detalle con ${last.conexiones} conex. (p50/p95 ms): ` +
    Object.entries(last.porOperacion).map(([k, v]) => `${k} ${v.p50}/${v.p95}`).join(" · "));
  if (Object.keys(last.esperas ?? {}).length) {
    console.log("  Actividad: " + Object.entries(last.esperas).map(([k, v]) => `${k} ${v}%`).join(" · "));
  }
}

function hardware(version) {
  const cpus = os.cpus();
  return {
    cpu: cpus[0]?.model.trim(),
    hilos: cpus.length,
    ramGb: Math.round(os.totalmem() / 2 ** 30),
    sistema: `${os.type()} ${os.release()}`,
    node: process.version,
    postgres: version,
  };
}

async function main() {
  const opts = options();
  if (opts.help) return console.log(HELP);
  const started = Date.now();
  const elapsed = () => (Date.now() - started) / 1000;
  const intervals = await appIntervals();
  const report = { fecha: new Date().toISOString(), umbrales: LIMITS, escenarios: {}, verificaciones: { total: 0, fallidas: [] } };
  const check = (name, ok, detail = "") => {
    report.verificaciones.total++;
    if (!ok) {
      report.verificaciones.fallidas.push(`${name} ${detail}`.trim());
      console.log(`  ✗ ${name} ${detail}`);
    }
  };

  const cluster = await createCluster();
  const pool = [];
  const open = async (name, timeout = STATEMENT_TIMEOUT) => {
    const c = await connect(cluster, name);
    pool.push(c);
    if (timeout) await c.query(`set statement_timeout = '${timeout}'; set client_min_messages = error;`);
    return c;
  };
  const workers = [];
  let monitor;
  const take = async (n) => {
    while (workers.length < n) {
      const batch = Math.min(n - workers.length, 16);
      workers.push(...(await Promise.all(Array.from({ length: batch }, () => open("carga")))));
    }
    return workers.slice(0, n);
  };
  const cleanup = async () => {
    for (const c of pool) c.close();
    await removeCluster(cluster);
  };
  const onSignal = () => {
    console.error("Interrumpido; eliminando el clúster...");
    cleanup().catch(() => console.error(`No se pudo limpiar ${cluster.root}`)).finally(() => process.exit(130));
  };
  const signals = ["SIGINT", "SIGTERM", "SIGBREAK"];
  for (const s of signals) process.once(s, onSignal);

  const ramp = async (key, title, iteration, { seconds = opts.seconds, minSamples = 0, extra, column = "operacionesPorSegundo" } = {}) => {
    const limits = LIMITS[key];
    console.log(`\n${title} (p95 ≤ ${limits.p95} ms por tipo de operación, errores < 1 %)`);
    await runClosedLoop(await take(opts.steps[key][0]), { seconds: 1 }, iteration); // calentamiento
    const steps = [];
    for (const n of opts.steps[key]) {
      if (elapsed() > BUDGET_SECONDS) {
        console.log("  Tiempo máximo alcanzado; se omiten los escalones restantes.");
        break;
      }
      const fresh = workers.length;
      const connections = await take(n);
      // Una operación previa en las conexiones nuevas descarta el costo de arranque.
      const warmup = new Recorder();
      await Promise.all(connections.slice(fresh).map((c, i) => iteration(c, warmup, fresh + i, 0)));
      const r = await runClosedLoop(connections, { seconds, minSamples, maxSeconds: seconds * 1.75, monitor }, iteration);
      steps.push({ conexiones: n, ...r, aprobado: passes(r, limits) });
      if (!steps.at(-1).aprobado) break;
    }
    const result = { umbral: limits, escalones: steps, ...best(steps, opts.steps[key], column) };
    report.escenarios[key] = result;
    if (steps.length) printSteps(steps, extra);
    printBest(result);
    return result;
  };

  try {
    console.log("Creando clúster PostgreSQL local desechable...");
    await startCluster(cluster);
    const migrations = await applyMigrations(cluster);
    const db = await open("admin", null);
    monitor = await open("monitor");
    report.hardware = hardware(await db.value("show server_version"));
    report.migraciones = { cantidad: migrations.length, ultima: migrations.at(-1) };
    const hw = report.hardware;
    console.log(`${hw.cpu} · ${hw.hilos} hilos · ${hw.ramGb} GB · ${hw.sistema} · PostgreSQL ${hw.postgres} · Node ${hw.node}`);
    console.log(`✓ ${migrations.length} migraciones aplicadas en 127.0.0.1:${cluster.port}`);

    const ctx = await seed(db, opts);
    const [payments, audits, size] = (await db.query(
      "select (select count(*) from public.pagos), (select count(*) from public.auditoria), pg_size_pretty(pg_database_size(current_database()))",
    ))[0];
    report.datos = { historial: opts.history, activos: opts.active, pagos: Number(payments), auditoria: Number(audits), productos: ctx.items.length, tamano: size };
    console.log(`✓ Datos ficticios: ${fmt(opts.history)} pedidos históricos, ${opts.active} activos, ${fmt(Number(payments))} pagos, ${fmt(Number(audits))} filas de auditoría (${size})`);

    // Confirmar que las lecturas pasan de verdad por RLS.
    const visible = async (user, sql) => Number(await db.value(asUser(user, `select count(*) from (${sql}) t`)));
    check("RLS oculta pedidos a una cuenta sin rol", (await visible(ctx.viewer, READS.gm)) === 0);
    check("cocina ve pedidos activos", (await visible(ctx.cooks[0], READS.cocina)) > 0);
    check("caja ve pedidos recientes", (await visible(ctx.cashiers[0], READS.caja)) > 0);
    check("mesero solo ve pedidos del local", (await visible(ctx.waiters[0], "select 1 from public.pedidos where tipo <> 'local'")) === 0
      && (await visible(ctx.waiters[0], READS.salon)) > 0);
    const probe = await open("sonda", "15s");
    const denied = await probe.query(asUser(ctx.cashiers[0], "select public.ops_ejecutar('cobrar', '{}')")).then(() => false, (e) => e.code === "42501");
    check("authenticated no ejecuta ops_ejecutar", denied);
    check("cocina no lee pagos", (await visible(ctx.cooks[0], "select 1 from public.pagos")) === 0);
    check("mesero no lee pagos", (await visible(ctx.waiters[0], "select 1 from public.pagos")) === 0);
    check("una cuenta sin rol no lee clientes", (await visible(ctx.viewer, "select 1 from public.clientes")) === 0);
    check("una cuenta sin rol no lee auditoría", (await visible(ctx.viewer, "select 1 from public.auditoria")) === 0);
    const wrapped = Number(await db.value(
      "select count(*) from pg_policies where schemaname = 'public' and tablename = 'pedidos' and policyname = 'pedidos_staff_read' and qual ~* 'select'",
    ));
    check("la lectura de pedidos evalúa el rol una vez por consulta", wrapped === 1);

    // Lecturas y reportes primero, sobre un volumen estable y realista.
    await ramp("lecturas", "Lecturas de cocina, caja y salón con RLS", (c, r, w, n) => staffRead(c, r, ctx, w, n), { minSamples: 30 });
    await ramp("gm", "Lista de pedidos del panel GM con RLS", (c, r) => gmRead(c, r, ctx), { seconds: Math.max(2, opts.seconds / 2), minSamples: 5 });
    await ramp("portal", "Lecturas del portal del cliente", (c, r) => portalRead(c, r, ctx), { seconds: Math.max(2, opts.seconds / 2) });
    const queries = reportQueries(ctx);
    const kinds = Object.keys(queries);
    await ramp("reportes", "Reportes de ventas, contabilidad y arqueo", async (c, r, w, n) => {
      const kind = kinds[(w * 3 + n) % kinds.length];
      return (await r.measure(kind, () => c.discard(asService(queries[kind])))).ok;
    }, { seconds: Math.ceil(opts.seconds * 1.25), minSamples: kinds.length * 2 });

    console.log("\nMidiendo lecturas y reportes aislados...");
    report.diagnostico = { lecturas: await diagnoseReads(probe, ctx), reportes: await diagnoseReports(probe, ctx, queries) };

    console.log(`\nContención en ráfagas (p95 ≤ ${LIMITS.contencion.p95} ms, errores < 1 %, sin sobreventa ni duplicados)`);
    const contention = [];
    for (const n of opts.steps.contencion) {
      const cases = await runContention(db, ctx, await take(n), opts.rounds, check);
      const ops = cases.reduce((s, x) => s + x.operaciones, 0);
      const secs = cases.reduce((s, x) => s + x.segundos, 0);
      const errors = cases.reduce((s, x) => s + x.errores, 0);
      const worst = cases.reduce((a, b) => (b.p95 > a.p95 ? b : a));
      const detail = {};
      for (const x of cases) for (const [k, v] of Object.entries(x.detalleErrores)) detail[k] = (detail[k] ?? 0) + v;
      // Para no ocultar un caso lento, el escalón adopta los percentiles del peor caso.
      contention.push({
        conexiones: n,
        operaciones: ops,
        operacionesPorSegundo: Number(((ops - errors) / secs).toFixed(1)),
        p50: worst.p50,
        p95: worst.p95,
        p99: Math.max(...cases.map((x) => x.p99)),
        errores: errors,
        tasaError: errors / ops,
        detalleErrores: detail,
        sobreventa: cases.reduce((s, x) => s + x.sobreventa, 0),
        duplicados: cases.reduce((s, x) => s + x.duplicados, 0),
        porOperacion: Object.fromEntries(cases.map((x) => [x.nombre, { n: x.operaciones, p50: x.p50, p95: x.p95, p99: x.p99 }])),
        casos: cases,
        aprobado: cases.every((x) => passes(x, LIMITS.contencion) && !x.sobreventa && !x.duplicados),
      });
    }
    printSteps(contention, ["sobreventa/duplicados", (s) => `${s.sobreventa}/${s.duplicados}`]);
    const firstFailure = contention.findIndex((s) => !s.aprobado);
    const contiguous = firstFailure < 0 ? contention : contention.slice(0, firstFailure + 1);
    report.escenarios.contencion = { umbral: LIMITS.contencion, escalones: contention, ...best(contiguous, opts.steps.contencion), pico: null };
    printBest(report.escenarios.contencion);
    // Cerrar los pedidos de contención para que no alteren la medición de escrituras.
    await db.query("update public.pedidos set estado = 'cancelado' where codigo ~ '^LT[PWC]-' and estado <> 'cancelado'");

    await ramp("pedidos", "Pedidos POS: crear, avanzar y cobrar con ops_ejecutar", (c, r, w, n) => posCycle(c, r, ctx, w, n),
      { extra: ["pedidos/s", (s) => s.ciclosPorSegundo], column: "ciclosPorSegundo" });

    await ramp("mixto", "Carga mixta: lecturas de personal y pedidos al mismo tiempo", async (c, r, w, n) => {
      if (w % 2 === 0) return staffRead(c, r, ctx, w, n);
      return posCycle(c, r, ctx, w, n);
    }, { minSamples: 20 });

    report.diagnostico.escrituras = await diagnoseWrites(db, ctx, await take(opts.rapido ? 8 : 32), opts.rapido ? 1 : 4);
    await verifyIntegrity(db, ctx, check);
    report.fallos = classifyFailures(report);

    report.estimaciones = estimate(report.escenarios, intervals);
    printDiagnostics(report.diagnostico);
    printEstimates(report.estimaciones);
    const fallos = Object.entries(report.fallos ?? {});
    console.log("\nFallos bajo estrés");
    if (!fallos.length) console.log("  Ningún error inesperado en los escalones medidos.");
    else for (const [kind, n] of fallos) console.log(`  ${kind}: ${n}`);
    console.log("  Esta corrida mide la base local. No sustituye una revisión de la aplicación, la interfaz ni el servicio publicado.");
    const v = report.verificaciones;
    console.log(`\nIntegridad: ${v.total - v.fallidas.length}/${v.total} verificaciones correctas.`);
    if (v.fallidas.length) process.exitCode = 1;
    if (opts.estricto && Object.values(report.escenarios).some((s) => !s.mayorAprobado)) process.exitCode = 1;
  } finally {
    try {
      await cleanup();
      console.log(`Clúster y archivos temporales eliminados. Duración total: ${elapsed().toFixed(0)} s.`);
    } catch (error) {
      console.error(`No se pudo limpiar ${cluster.root}: ${error.message}`);
      process.exitCode = 1;
    }
    for (const s of signals) process.removeListener(s, onSignal);
  }
  report.duracionSegundos = Math.round(elapsed());
  if (opts.json) {
    await fsp.writeFile(path.resolve(opts.json), JSON.stringify(report, null, 2));
    console.log(`Resultados guardados en ${path.resolve(opts.json)}`);
  }
}

function best(steps, planned, column = "operacionesPorSegundo") {
  const ok = steps.filter((s) => s.aprobado);
  const top = ok.at(-1);
  const peak = ok.length ? ok.reduce((a, b) => (b[column] > a[column] ? b : a)) : null;
  return {
    mayorAprobado: top?.conexiones ?? null,
    limiteAlcanzado: !top || top.conexiones !== planned.at(-1),
    pico: peak ? { conexiones: peak.conexiones, valor: peak[column], p95: peak.p95 } : null,
  };
}

function printBest(result) {
  if (!result.mayorAprobado) console.log("  → Ningún escalón cumplió los umbrales.");
  else console.log(`  → Mayor escalón aprobado: ${result.mayorAprobado} conexiones simultáneas${result.limiteAlcanzado ? "" : " (el máximo probado; el límite real puede ser mayor)"}`);
}

async function verifyIntegrity(db, ctx, check) {
  const count = async (sql) => Number(await db.value(`select count(*) from (${sql}) q`));
  check("cada pedido cobrado tiene pagos por su total", (await count(`
    select p.id from public.pedidos p left join public.pagos g on g.pedido_id = p.id
     where p.pagado_at is not null group by p.id having coalesce(sum(g.monto_usd), 0) <> p.total_estimado`)) === 0);
  check("sin cobros duplicados", (await count(`
    select pedido_id from public.pagos where tipo = 'cobro' group by pedido_id, metodo_pago having count(*) > 1`)) === 0);
  check("las existencias coinciden con sus movimientos", (await count(`
    select i.id from public.items i join public.stock_movimientos m on m.item_id = i.id
     where i.stock is not null group by i.id having i.stock < 0 or i.stock <> sum(m.delta)`)) === 0);
  const r = await db.json(asService(`select public.reporte_ventas(${lit(ctx.today)}, ${lit(ctx.today)})`)).catch(() => null);
  if (r) check("conciliación del día sin diferencias", Number(r.conciliacion.no_explicada_usd) === 0 && r.conciliacion.pedidos_con_diferencia === 0, JSON.stringify(r.conciliacion));
}

function estimate(s, ms) {
  const users = (perSecond, everySeconds) => Math.floor(perSecond * UTILIZATION * everySeconds);
  const rate = READ_MIX.reduce((sum, k) => sum + 1000 / ms[k], 0) / READ_MIX.length;
  const out = { utilizacion: UTILIZATION, intervalosMs: ms, supuestos: ASSUMED };
  if (s.pedidos?.pico) {
    out.pedidosPorHora = Math.floor(s.pedidos.pico.valor * UTILIZATION * 3600);
    out.cajas = users(s.pedidos.pico.valor, ASSUMED.orderEverySeconds);
  }
  if (s.lecturas?.pico) {
    out.pantallasEnReposo = users(s.lecturas.pico.valor, 1 / rate);
    out.pantallasConActividad = users(s.lecturas.pico.valor, ASSUMED.busyRefreshSeconds);
    out.pantallasPeorCaso = users(s.lecturas.pico.valor, ms.realtimeDebounce / 1000);
  }
  if (s.gm?.pico) out.panelesGm = users(s.gm.pico.valor, ms.gm / 1000);
  if (s.portal?.pico) out.clientesPortal = users(s.portal.pico.valor, ms.portal / 1000);
  if (s.reportes?.pico) out.administradoresReportes = users(s.reportes.pico.valor, ASSUMED.reportEverySeconds);
  return out;
}

function printEstimates(e) {
  const i = e.intervalosMs;
  const line = (value, text) => value !== undefined && console.log(`  ${fmt(value).padStart(9)}  ${text}`);
  console.log(`\nESTIMACIÓN de capacidad (solo base de datos local, ${e.utilizacion * 100} % del pico aprobado; cada línea por separado)`);
  line(e.pedidosPorHora, "pedidos completos por hora");
  line(e.cajas, `cajas, con 1 pedido cada ${ASSUMED.orderEverySeconds} s por caja (supuesto)`);
  line(e.pantallasEnReposo, `pantallas en reposo, solo sondeo: cocina ${i.cocina / 1000} s, caja ${i.caja / 1000} s, salón ${i.salon / 1000} s`);
  line(e.pantallasConActividad, `pantallas con actividad, 1 recarga por Realtime cada ${ASSUMED.busyRefreshSeconds} s (supuesto)`);
  line(e.pantallasPeorCaso, `pantallas recargando cada ${i.realtimeDebounce} ms (espera de Realtime, peor caso)`);
  line(e.panelesGm, `paneles GM con la lista de pedidos, sondeo cada ${i.gm / 1000} s`);
  line(e.clientesPortal, `clientes con el portal abierto, sondeo cada ${i.portal / 1000} s`);
  line(e.administradoresReportes, `administradores, 1 reporte cada ${ASSUMED.reportEverySeconds} s (supuesto)`);
  console.log("  No incluye Vercel, límites del plan de Supabase, Realtime, red ni límites de Upstash.");
}

function printDiagnostics(d) {
  const seq = (o) => Object.entries(o).map(([k, v]) => `${k}: ${fmt(v)}`).join(", ") || "ninguna";
  console.log("\nDiagnóstico");
  const ms = (v) => (v === null ? "> tiempo límite" : `${v} ms`);
  for (const [k, v] of Object.entries(d.lecturas)) {
    console.log(`  lectura ${k}: ${ms(v.conRlsMs)} con RLS${v.recorridoSecuencial ? " (recorrido secuencial)" : ""}, ${ms(v.sinRlsMs)} sin RLS` +
      (v.rlsUnaVezMs === undefined ? "" : `, ${ms(v.rlsUnaVezMs)} evaluando el rol una vez por consulta`));
  }
  const { arqueoFilasSecuenciales, ...reports } = d.reportes;
  console.log("  reportes aislados: " + Object.entries(reports).map(([k, v]) => `${k} ${v.error ? `ERROR (${v.error})` : `${v.ms} ms`}`).join(" · "));
  console.log(`  filas recorridas en secuencia por un arqueo: ${seq(arqueoFilasSecuenciales)}`);
  const w = d.escrituras;
  console.log(`  actualizar_pedido: ${w.actualizarPedido.p50} ms (recorrido secuencial: ${seq(w.actualizarPedido.filasSecuenciales)}); UPDATE directo de cocina: ${w.updateDirectoCocinaMs} ms`);
  if (w.actualizarPedidoConIndice) console.log(`  actualizar_pedido con índice temporal sobre (id::text): ${w.actualizarPedidoConIndice.p50} ms`);
  console.log(`  ¿un alta bloquea la fila de un producto sin control de stock? ${w.bloqueaProductoSinStock ? "sí" : "no"}`);
  console.log(`  altas/s con productos distintos: ${w.altasProductoDistinto.altasPorSegundo}; con el mismo producto sin stock: ${w.altasMismoProductoSinStock.altasPorSegundo}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});