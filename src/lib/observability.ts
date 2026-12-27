/**
 * Structured logging, error tracking, availability alerts and latency metrics.
 * Vercel captures console output; ALERT_WEBHOOK_URL receives redacted JSON alerts.
 */

export type LogContext = Record<string, unknown>;

const REDACTED = "[redactado]";
const MAX_ROUTES = 100;
const MAX_SAMPLES = 200;
const ALERT_COOLDOWN_MS = 5 * 60_000;

function env(name: string): string | undefined {
  if (typeof process !== "undefined" && process.env?.[name]) return process.env[name];
  const meta = import.meta.env as Record<string, unknown> | undefined;
  const value = meta?.[name];
  return typeof value === "string" && value ? value : undefined;
}

function positiveEnv(name: string, fallback: number): number {
  const value = Number(env(name));
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export function redactText(input: string): string {
  let text = input;
  try {
    // Decode encoded portal paths so they are recognized as well.
    text = text.replace(/%(?:2f|5f|70|74)/gi, (m) => decodeURIComponent(m));
  } catch {
    // Keep the original text.
  }
  return text
    .replace(/\bpt_[a-z0-9_-]+/gi, REDACTED)
    .replace(/(\/(?:api\/)?pedido(?:s)?\/)([^/?#\s"'<>]+)/gi, (match, prefix: string, segment: string, offset: number, whole: string) => {
      const before = whole.slice(0, offset);
      if (
        before.endsWith("/api/pos") &&
        ["enlace", "ajuste", "estado", "retiro"].includes(segment)
      ) return match;
      return `${prefix}${REDACTED}`;
    })
    .replace(/(\/(?:api\/)?mesas?\/)[^/?#\s"'<>]+/gi, `$1${REDACTED}`)
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, REDACTED)
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, `$1 ${REDACTED}`)
    .replace(/\b(?:sb_secret_|sb_publishable_)[A-Za-z0-9_-]+/g, REDACTED)
    .replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/gi, `$1${REDACTED}@`)
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, REDACTED)
    .replace(
      /([?&](?:token|access_token|refresh_token|key|apikey|secret|password|code)=)[^&#\s]+/gi,
      `$1${REDACTED}`,
    )
    .replace(
      /\b(password|passwd|secret|token|authorization|cookie|telefono|teléfono|phone|email|direccion|dirección)\s*["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;}&]+)/gi,
      `$1=${REDACTED}`,
    )
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, REDACTED)
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, REDACTED)
    .replace(/(?<![\w:])(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}(?![\w:])/gi, (match) => {
      // Preserve clock times such as 12:30:45.
      if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(match)) return match;
      return match.includes("::") || match.split(":").length >= 3 ? REDACTED : match;
    })
    .replace(/(?<![\w-])(?:\+?58[\s-]?)?\(?0?4(?:12|14|16|24|26)\)?[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2}(?![\w-])/g, REDACTED)
    .replace(/(?<![\w-])\+\d[\d\s().-]{7,}\d(?![\w-])/g, REDACTED)
    .replace(/(?<![\w-])\d{10,15}(?![\w-])/g, REDACTED)
    .replace(/\b[VEJPGvejpg]-\d{6,9}(?:-\d)?\b/g, REDACTED)
    .replace(/\b[a-f0-9]{32,}\b/gi, REDACTED);
}

function sensitiveKey(key: string): boolean {
  const k = key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase().replace(/[^a-z0-9]+/g, "_");
  if (
    /^(ip|ips|client_ip|remote_ip|x_forwarded_for|x_real_ip|forwarded|lat|lng|lon|latitude|longitude|pin|otp|totp|qr|qr_code|headers|body|cookie|cookies|set_cookie|authorization|auth|session|id|user|usuario|cliente|customer|name|nombre|notas|notes|referencia|path|url|uri|query|payload|request|response|details|detail|hint)$/.test(
      k,
    )
  ) {
    return true;
  }
  return /(^|_)(email|e_mail|correo|telefono|phone|celular|nombre|name|direccion|address|password|passwd|secret|secreto|token|jwt|apikey|api_key|authorization|cookie|cookies|cedula|rif|lat|lng|latitude|longitude|coordenadas|coordinates|ubicacion|location|user_id|userid|cliente_id|repartidor_id|comprobante|pago_movil|cuenta|card|tarjeta|private_key|service_role)(_|$)/.test(
    k,
  );
}

function sanitize(value: unknown, depth: number, seen: WeakSet<object>, limit = 1000): unknown {
  if (value == null || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
  if (typeof value === "string") return redactText(value).slice(0, limit);
  if (typeof value === "bigint") return value.toString();
  if (typeof value !== "object") return String(value);
  if (seen.has(value)) return "[circular]";
  if (depth >= 5) return "[truncado]";
  seen.add(value);
  try {
    if (value instanceof Error) {
      return {
        name: redactText(value.name).slice(0, 100),
        message: redactText(value.message).slice(0, 1000),
        ...(value.stack ? { stack: redactText(value.stack).slice(0, 4000) } : {}),
      };
    }
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
    if (Array.isArray(value)) {
      return value.slice(0, 30).map((item) => sanitize(item, depth + 1, seen));
    }
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value).slice(0, 50)) {
      if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
      out[redactText(key)] = sensitiveKey(key) ? REDACTED : sanitize(item, depth + 1, seen);
    }
    return out;
  } finally {
    seen.delete(value);
  }
}

export function redactContext(context: LogContext): LogContext {
  try {
    return sanitize(context, 0, new WeakSet()) as LogContext;
  } catch {
    return { context: "[no se pudo serializar]" };
  }
}

type SerializedError = { message: string; name?: string; stack?: string; code?: string };

function serializeError(err: unknown): SerializedError {
  try {
    if (err instanceof Error) {
      const code = (err as Error & { code?: unknown }).code;
      return {
        message: redactText(err.message).slice(0, 1000),
        name: redactText(err.name).slice(0, 100),
        ...(err.stack ? { stack: redactText(err.stack).slice(0, 4000) } : {}),
        ...(typeof code === "string" || typeof code === "number" ? { code: redactText(String(code)) } : {}),
      };
    }
    // Supabase returns plain error objects. `details` and `hint` may contain row data.
    if (err && typeof err === "object") {
      const rec = err as Record<string, unknown>;
      return {
        message: typeof rec.message === "string" ? redactText(rec.message).slice(0, 1000) : "Error desconocido",
        ...(typeof rec.name === "string" ? { name: redactText(rec.name).slice(0, 100) } : {}),
        ...(typeof rec.code === "string" ? { code: redactText(rec.code).slice(0, 100) } : {}),
      };
    }
    return { message: redactText(String(err)).slice(0, 1000) };
  } catch {
    return { message: "Error desconocido" };
  }
}

const pending = new Set<Promise<boolean>>();

/** Fire-and-forget webhook; never throws. */
function postAlert(payload: Record<string, unknown>, destination = "ALERT_WEBHOOK_URL"): Promise<boolean> {
  const url = env(destination) || env("ALERT_WEBHOOK_URL");
  if (!url) return Promise.resolve(false);
  const promise = (async () => {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(3000),
      });
      return res.ok;
    } catch {
      // Never fail the request path because of alerting.
      return false;
    }
  })();
  pending.add(promise);
  void promise.finally(() => pending.delete(promise));
  return promise;
}

/** Waits for outstanding alerts; used by health checks and cron jobs. */
export async function flushAlerts(): Promise<void> {
  while (pending.size) {
    await Promise.allSettled([...pending]);
  }
}

const lastAlerts = new Map<string, number>();

function canAlert(key: string, now = Date.now()): boolean {
  const previous = lastAlerts.get(key);
  if (previous !== undefined && now - previous < ALERT_COOLDOWN_MS) return false;
  if (lastAlerts.size >= 500) {
    for (const [k, at] of lastAlerts) {
      if (now - at >= ALERT_COOLDOWN_MS) lastAlerts.delete(k);
    }
    if (lastAlerts.size >= 500) {
      const first = lastAlerts.keys().next().value;
      if (first !== undefined) lastAlerts.delete(first);
    }
  }
  lastAlerts.set(key, now);
  return true;
}

function fingerprint(text: string): string {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

type ErrorGroup = {
  fingerprint: string;
  scope: string;
  name: string;
  count: number;
  firstSeen: string;
  lastSeen: string;
};
const errorGroups = new Map<string, ErrorGroup>();

export function getErrorSummary(): ErrorGroup[] {
  return [...errorGroups.values()].map((g) => ({ ...g }));
}

/**
 * Log an error with scope + context. Optionally POSTs to ALERT_WEBHOOK_URL.
 */
export function logError(scope: string, err: unknown, context: LogContext = {}): void {
  const error = serializeError(err);
  const safeScope = redactText(scope).slice(0, 150);
  const ts = new Date().toISOString();
  const fp = fingerprint(`${safeScope}|${error.name ?? ""}|${error.message.replace(/\d+/g, "#")}`);
  let group = errorGroups.get(fp);
  if (!group) {
    if (errorGroups.size >= 100) {
      const first = errorGroups.keys().next().value;
      if (first !== undefined) errorGroups.delete(first);
    }
    group = { fingerprint: fp, scope: safeScope, name: error.name ?? "Error", count: 0, firstSeen: ts, lastSeen: ts };
    errorGroups.set(fp, group);
  }
  group.count += 1;
  group.lastSeen = ts;

  const payload = {
    ...redactContext(context),
    level: "error",
    type: "error",
    scope: safeScope,
    ts,
    error,
    fingerprint: fp,
    occurrences: group.count,
  };
  console.error(JSON.stringify(payload));

  const errorUrl = env("ERROR_TRACKING_WEBHOOK_URL");
  if (errorUrl) {
    void postAlert(payload, "ERROR_TRACKING_WEBHOOK_URL");
    if (errorUrl !== env("ALERT_WEBHOOK_URL")) void postAlert(payload);
  } else {
    void postAlert(payload);
  }
}

/** Alias for capturing unexpected exceptions. */
export const captureError = logError;

/**
 * Log a warning (e.g. insert failed → stored:false path that became 502).
 * Also alerts when `alert` is true.
 */
export function logWarn(
  scope: string,
  message: string,
  context: LogContext = {},
  opts: { alert?: boolean } = {},
): void {
  const payload = {
    ...redactContext(context),
    level: "warn",
    scope: redactText(scope).slice(0, 150),
    message: redactText(message).slice(0, 1000),
    ts: new Date().toISOString(),
  };
  console.warn(JSON.stringify(payload));
  if (opts.alert) void postAlert(payload);
}

/** Operational alert, deduplicated per instance during a cooldown period. */
export async function sendAlert(
  scope: string,
  message: string,
  context: LogContext = {},
  opts: { key?: string; force?: boolean } = {},
): Promise<boolean> {
  const key = opts.key ?? scope;
  if (!opts.force && !canAlert(key)) return false;
  const payload = {
    ...redactContext(context),
    level: "warn",
    type: "alert",
    scope: redactText(scope),
    message: redactText(message),
    ts: new Date().toISOString(),
  };
  console.warn(JSON.stringify(payload));
  return postAlert(payload);
}

/* ---- latency metrics (per serverless instance) ---- */

type RouteMetrics = {
  count: number;
  errors: number;
  clientErrors: number;
  totalMs: number;
  maxMs: number;
  samples: number[];
};
const routes = new Map<string, RouteMetrics>();

export type LatencySummary = {
  route: string;
  count: number;
  errors: number;
  clientErrors: number;
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
};

/** Converts a URL into a low-cardinality route without credentials or personal data. */
export function normalizeRoute(path: string): string {
  let pathname = path.split(/[?#]/)[0] || "/";
  try {
    pathname = decodeURIComponent(pathname);
  } catch {
    return "/invalid";
  }
  if (/^\/api\/pedidos\/[^/]+/.test(pathname)) {
    const parts = pathname.split("/");
    const sub = parts[4];
    const known = ["comprobante", "cambio", "ajuste", "ubicacion"];
    return `/api/pedidos/[codigo]${sub ? `/${known.includes(sub) ? sub : "[otro]"}` : ""}`;
  }
  if (/^\/pedido\/[^/]+/.test(pathname)) return "/pedido/[codigo]";
  if (/^\/api\/mesas\/[^/]+/.test(pathname)) return "/api/mesas/[token]";
  if (/^\/mesa\/[^/]+/.test(pathname)) return "/mesa/[token]";
  if (pathname.startsWith("/_astro/")) return "/_astro/[asset]";
  return redactText(pathname).slice(0, 150);
}

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))];
}

const round = (n: number) => Math.round(n * 100) / 100;

export function recordLatency(path: string, durationMs: number, status: number, method = "GET"): void {
  let route = normalizeRoute(path);
  if (!routes.has(route) && routes.size >= MAX_ROUTES) route = "/[otra]";
  let m = routes.get(route);
  if (!m) {
    m = { count: 0, errors: 0, clientErrors: 0, totalMs: 0, maxMs: 0, samples: [] };
    routes.set(route, m);
  }
  const ms = Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : 0;
  m.count += 1;
  if (status >= 500) m.errors += 1;
  else if (status >= 400) m.clientErrors += 1;
  m.totalMs += ms;
  m.maxMs = Math.max(m.maxMs, ms);
  m.samples.push(ms);
  if (m.samples.length > MAX_SAMPLES) m.samples.shift();

  const threshold = positiveEnv("MONITOR_SLOW_REQUEST_MS", 3000);
  if (route.startsWith("/api/")) {
    console.info(
      JSON.stringify({
        level: "info",
        type: "metric",
        metric: "http.server.duration",
        ts: new Date().toISOString(),
        route,
        method: /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(method) ? method : "OTHER",
        status,
        durationMs: round(ms),
      }),
    );
  }
  if (ms >= threshold) {
    void sendAlert("monitor.latency", "Solicitud lenta", { route, status, durationMs: round(ms), thresholdMs: threshold }, {
      key: `latency:${route}`,
    });
  }
  if (status >= 500 && m.count >= 5 && m.errors >= 5 && m.errors / m.count >= 0.5) {
    void sendAlert(
      "monitor.availability",
      "Proporción elevada de errores del servidor",
      { route, errors: m.errors, requests: m.count },
      { key: `availability:${route}` },
    );
  }
}

export function getLatencyMetrics(): LatencySummary[] {
  return [...routes.entries()].map(([route, m]) => {
    const sorted = [...m.samples].sort((a, b) => a - b);
    return {
      route,
      count: m.count,
      errors: m.errors,
      clientErrors: m.clientErrors,
      avgMs: round(m.count ? m.totalMs / m.count : 0),
      p50Ms: round(percentile(sorted, 0.5)),
      p95Ms: round(percentile(sorted, 0.95)),
      maxMs: round(m.maxMs),
    };
  });
}

/* ---- availability ---- */

export type HealthCheck = {
  ok: boolean;
  durationMs: number;
  required: boolean;
};

export type HealthResult = {
  ok: boolean;
  checks: Record<string, HealthCheck>;
};

const availability = new Map<string, "up" | "down">();

export async function runHealthChecks(
  checks: Record<string, { run: () => Promise<boolean>; required?: boolean }>,
  timeoutMs = 4000,
): Promise<HealthResult> {
  const entries = await Promise.all(
    Object.entries(checks).map(async ([name, check]) => {
      const start = performance.now();
      let timer: ReturnType<typeof setTimeout> | undefined;
      let ok = false;
      try {
        ok = await Promise.race([
          Promise.resolve().then(check.run),
          new Promise<boolean>((resolve) => {
            timer = setTimeout(() => resolve(false), timeoutMs);
          }),
        ]);
      } catch {
        ok = false;
      } finally {
        if (timer) clearTimeout(timer);
      }
      return [name, { ok, durationMs: round(performance.now() - start), required: check.required !== false }] as const;
    }),
  );
  const result = Object.fromEntries(entries);
  return {
    ok: entries.every(([, check]) => check.ok || !check.required),
    checks: result,
  };
}

export async function reportAvailability(result: HealthResult): Promise<void> {
  for (const [name, check] of Object.entries(result.checks)) {
    const previous = availability.get(name);
    if (!check.ok) {
      availability.set(name, "down");
      await sendAlert(
        "monitor.availability",
        `Servicio no disponible: ${name}`,
        { service: name, required: check.required, durationMs: check.durationMs },
        { key: `health:${name}` },
      );
    } else {
      availability.set(name, "up");
      if (previous === "down") {
        lastAlerts.delete(`health:${name}`);
        await sendAlert("monitor.recovery", `Servicio recuperado: ${name}`, { service: name }, { force: true });
      }
    }
  }
}

/** Resets in-memory monitoring state (tests only). */
export function resetObservabilityForTests(): void {
  routes.clear();
  errorGroups.clear();
  lastAlerts.clear();
  availability.clear();
}
