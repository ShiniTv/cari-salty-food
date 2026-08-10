/**
 * Durable rate limiter.
 *
 * Primary backend: Upstash Redis REST API (the same protocol @vercel/kv uses).
 * Works on Vercel edge/serverless without extra deps — just `fetch`.
 * Config via `KV_REST_API_URL` + `KV_REST_API_TOKEN` (Vercel KV) or
 * `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` (Upstash).
 *
 * Fallback: per-instance in-memory Map (local dev / CI / unprovisioned KV).
 */

const MAX_RATE_KEYS = 5000;

function kvEnv(): { url: string; token: string } | null {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "";
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";
  return url && token ? { url, token } : null;
}

export function isKvConfigured(): boolean {
  return kvEnv() !== null;
}

/** INCR + PEXPIRE .. NX in one round-trip (atomic via pipeline). */
async function kvIncr(key: string, windowMs: number): Promise<number | null> {
  const env = kvEnv();
  if (!env) return null;
  try {
    const res = await fetch(`${env.url}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["incr", key],
        ["pexpire", key, String(windowMs), "NX"],
      ]),
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { result: number }[];
    const first = Array.isArray(data) ? data[0] : undefined;
    return first && typeof first.result === "number" ? first.result : null;
  } catch {
    return null;
  }
}

/* ---- In-memory fallback (same semantics as the old Map) ---- */
const rateMap = new Map<string, { count: number; reset: number }>();

function pruneRateMap(now: number) {
  if (rateMap.size < MAX_RATE_KEYS) return;
  for (const [k, v] of rateMap) {
    if (v.reset < now) rateMap.delete(k);
  }
  if (rateMap.size >= MAX_RATE_KEYS) {
    const first = rateMap.keys().next().value;
    if (first) rateMap.delete(first);
  }
}

function checkInMemory(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  pruneRateMap(now);
  const entry = rateMap.get(key);
  if (!entry || entry.reset < now) {
    rateMap.set(key, { count: 1, reset: now + windowMs });
    return true;
  }
  if (entry.count >= limit) return false;
  entry.count += 1;
  return true;
}

/**
 * Returns true if the request is allowed, false if it exceeds `limit`.
 * Uses KV when configured; degrades to in-memory on error or when unprovisioned
 * so a KV outage never silently blocks all traffic.
 */
export async function checkRateLimitDurable(key: string, limit = 20, windowMs = 60_000): Promise<boolean> {
  if (isKvConfigured()) {
    const count = await kvIncr(key, windowMs);
    if (count !== null) return count <= limit;
    // KV unreachable → fall through to in-memory rather than fail closed.
  }
  return checkInMemory(key, limit, windowMs);
}

/** In-memory path exposed for tests / non-server contexts. */
export function checkRateLimitMemory(key: string, limit = 20, windowMs = 60_000): boolean {
  return checkInMemory(key, limit, windowMs);
}
