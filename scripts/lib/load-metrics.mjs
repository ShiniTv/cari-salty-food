/** Métricas y ejecución de escalones de la prueba de carga. */
import { monitorEventLoopDelay, performance } from "node:perf_hooks";

const round = (n, digits = 1) => Number(n.toFixed(digits));

export class Recorder {
  constructor(classify = () => false) {
    this.samples = [];
    this.byOp = new Map();
    this.errors = 0;
    this.rejected = 0;
    this.errorMessages = new Map();
    this.classify = classify;
  }

  record(op, ms, error, accepted) {
    this.samples.push(ms);
    let list = this.byOp.get(op);
    if (!list) this.byOp.set(op, (list = { samples: [], errors: 0 }));
    list.samples.push(ms);
    if (!error) return;
    if (accepted) {
      this.rejected++;
      return;
    }
    this.errors++;
    list.errors++;
    const key = `${op}: ${error.code ? `[${error.code}] ` : ""}${error.message}`
      .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, "<id>")
      .replace(/LT[A-Z0-9-]+/g, "<codigo>");
    this.errorMessages.set(key, (this.errorMessages.get(key) ?? 0) + 1);
  }

  /**
   * Mide una operación. Los rechazos de negocio esperados (sin stock, por ejemplo)
   * se cuentan aparte y no como errores. Devuelve { ok, value, error }.
   */
  async measure(op, fn, expected = this.classify) {
    const start = performance.now();
    try {
      const value = await fn();
      this.record(op, performance.now() - start, null, false);
      return { ok: true, value };
    } catch (error) {
      if (error.fatal) throw error;
      const accepted = Boolean(expected(error));
      this.record(op, performance.now() - start, error, accepted);
      // Evita que un error inmediato genere una cantidad desmedida de muestras.
      if (!accepted) await new Promise((r) => setTimeout(r, 50));
      return { ok: false, accepted, error };
    }
  }

  summary(seconds) {
    const count = this.samples.length;
    return {
      operaciones: count,
      segundos: round(seconds, 2),
      operacionesPorSegundo: round((count - this.errors) / seconds),
      ...percentiles(this.samples),
      errores: this.errors,
      tasaError: count ? round(this.errors / count, 4) : 1,
      rechazosEsperados: this.rejected,
      detalleErrores: Object.fromEntries(this.errorMessages),
      porOperacion: Object.fromEntries(
        [...this.byOp].map(([op, v]) => [op, { n: v.samples.length, errores: v.errors, ...percentiles(v.samples) }]),
      ),
    };
  }
}

export function percentile(sorted, p) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];
}

export function percentiles(samples) {
  const sorted = Float64Array.from(samples).sort();
  return {
    p50: round(percentile(sorted, 50)),
    p95: round(percentile(sorted, 95)),
    p99: round(percentile(sorted, 99)),
  };
}

/** Cada tipo de operación debe cumplir el p95, para que una operación lenta no quede oculta en la mezcla. */
export function passes(result, limits) {
  return (
    result.operaciones > 0 &&
    result.p95 <= limits.p95 &&
    Object.values(result.porOperacion).every((o) => o.p95 <= limits.p95) &&
    result.errores / result.operaciones < limits.errorRate
  );
}

/** Muestrea qué esperan las conexiones mientras corre un escalón. */
function sampleWaits(monitor) {
  const waits = new Map();
  let total = 0;
  let active = Boolean(monitor);
  const loop = (async () => {
    while (active) {
      await new Promise((r) => setTimeout(r, 200));
      if (!active) break;
      const rows = await monitor.query(
        `select coalesce(wait_event_type || ':' || wait_event, 'CPU'), count(*)
           from pg_stat_activity where application_name = 'carga' and state = 'active' group by 1`,
      );
      for (const [kind, n] of rows) {
        waits.set(kind, (waits.get(kind) ?? 0) + Number(n));
        total += Number(n);
      }
    }
  })();
  return async () => {
    active = false;
    await loop;
    return Object.fromEntries(
      [...waits].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => [k, round((100 * v) / total)]),
    );
  };
}

/** Lazo cerrado: cada trabajador envía la siguiente operación apenas termina la anterior. */
export async function runClosedLoop(connections, { seconds, minSamples = 0, maxSeconds, monitor }, iteration) {
  const recorder = new Recorder();
  const delay = monitorEventLoopDelay({ resolution: 10 });
  delay.enable();
  const stopWaits = sampleWaits(monitor);
  const start = performance.now();
  let cycles = 0;
  let aborted = false;
  const keepGoing = () => {
    const elapsed = (performance.now() - start) / 1000;
    return !aborted && (elapsed < seconds || (recorder.samples.length < minSamples && elapsed < (maxSeconds ?? seconds)));
  };
  const outcomes = await Promise.allSettled(
    connections.map(async (connection, index) => {
      let n = 0;
      try {
        do {
          if ((await iteration(connection, recorder, index, n++)) !== false) cycles++;
        } while (keepGoing());
      } catch (error) {
        aborted = true;
        throw error;
      }
    }),
  );
  const elapsed = (performance.now() - start) / 1000;
  delay.disable();
  const waits = await stopWaits();
  const failed = outcomes.find((o) => o.status === "rejected");
  if (failed) throw failed.reason;
  return {
    ...recorder.summary(elapsed),
    ciclos: cycles,
    ciclosPorSegundo: round(cycles / elapsed),
    retrasoGeneradorP99: round(delay.percentile(99) / 1e6),
    esperas: waits,
  };
}

/** Ráfagas: todos los trabajadores salen a la vez contra un mismo recurso. */
export async function runBursts(connections, rounds, prepare, finish) {
  const recorder = new Recorder();
  let elapsed = 0;
  for (let r = 0; r < rounds; r++) {
    const tasks = await prepare(r, connections.length);
    const start = performance.now();
    const results = await Promise.all(connections.map((c, i) => tasks(c, recorder, i)));
    elapsed += (performance.now() - start) / 1000;
    await finish(r, results);
  }
  return recorder.summary(elapsed);
}

export function table(rows) {
  const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => String(r[i]).length)));
  return rows
    .map((r) => "  " + r.map((v, i) => (i === r.length - 1 ? String(v) : String(v).padEnd(widths[i]))).join("  "))
    .join("\n");
}
