/**
 * Minimal structured logging + optional alert webhook.
 * Vercel captures console.error; ALERT_WEBHOOK_URL POSTs JSON for ops (Slack/Discord/etc.).
 */

export type LogContext = Record<string, unknown>;

function serializeError(err: unknown): { message: string; name?: string; stack?: string } {
  if (err instanceof Error) {
    return { message: err.message, name: err.name, stack: err.stack };
  }
  return { message: String(err) };
}

/** Fire-and-forget webhook; never throws. */
async function postAlert(payload: Record<string, unknown>): Promise<void> {
  const url =
    (typeof process !== "undefined" && process.env?.ALERT_WEBHOOK_URL) ||
    (import.meta.env.ALERT_WEBHOOK_URL as string | undefined);
  if (!url) return;
  try {
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // never fail the request path because of alerting
  }
}

/**
 * Log an error with scope + context. Optionally POSTs to ALERT_WEBHOOK_URL.
 */
export function logError(scope: string, err: unknown, context: LogContext = {}): void {
  const payload = {
    level: "error",
    scope,
    ts: new Date().toISOString(),
    error: serializeError(err),
    ...context,
  };
  console.error(JSON.stringify(payload));
  void postAlert(payload);
}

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
    level: "warn",
    scope,
    message,
    ts: new Date().toISOString(),
    ...context,
  };
  console.warn(JSON.stringify(payload));
  if (opts.alert) void postAlert(payload);
}
