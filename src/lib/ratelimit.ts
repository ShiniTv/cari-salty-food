/**
 * Durable rate limiter.
 *
 * Primary backend: Upstash Redis REST API (the same protocol @vercel/kv uses).
 * Works on Vercel edge/serverless without extra deps — just `fetch`.
 * Config via `KV_REST_API_URL` + `KV_REST_API_TOKEN` (Vercel KV) or
 * `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` (Upstash).
 *
 * Fallback: per-instance in-memory Map, only outside production.
 * In production the limiter denies requests when the durable store is unavailable.
 */

import { sendAlert } from "./observability";

const MAX_RATE_KEYS = 5000;

export type RateLimitContext = { unavailable: boolean };
const CONTEXT_KEY = Symbol.for("cari.ratelimit.context");
type ContextHost = typeof globalThis & {
  [CONTEXT_KEY]?: () => RateLimitContext | undefined;
};

export function registerRateLimitContext(getter: () => RateLimitContext | undefined): void {
  (globalThis as ContextHost)[CONTEXT_KEY] = getter;
}

export function requiresDurableRateLimit(): boolean {
  const e = process.env;
  if (
    e.VERCEL_ENV === "production" ||
    e.VERCEL_TARGET_ENV === "production" ||
    e.CARI_ENV === "production"
  ) {
    return true;
  }
  if (e.NODE_ENV === "production") {
    if (e.VERCEL_ENV === "preview" || e.VERCEL_ENV === "development") return false;
    if (e.CARI_ENV === "local" || e.CARI_ENV === "test" || e.CARI_ENV === "preview") return false;
    return true;
  }
  return false;
}

function kvEnv(): { url: string; token: string } | null {
  const pairs = [
    [process.env.KV_REST_API_URL, process.env.KV_REST_API_TOKEN],
    [process.env.UPSTASH_REDIS_REST_URL, process.env.UPSTASH_REDIS_REST_TOKEN],
  ];
  for (const [url, token] of pairs) {
    if (url && token) return { url, token };
  }
  // Preserve mixed configuration only if it was previously usable.
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "";
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";
  return url && token ? { url, token } : null;
}

/** Avoid storing IP addresses, user identifiers or table tokens in Redis. */
async function privateKey(key: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  const prefix = key.split(":")[0];
  return `rl:${/^[a-z-]{1,40}$/.test(prefix) ? prefix : "request"}:${hash}`;
}

export async function pingRateLimitStore(): Promise<boolean> {
  const env = kvEnv();
  if (!env) return !requiresDurableRateLimit();
  try {
    const res = await fetch(env.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(["ping"]),
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { result?: unknown };
    return data?.result === "PONG";
  } catch {
    return false;
  }
}

export function isKvConfigured(): boolean {
  return kvEnv() !== null;
}

/** INCR + PEXPIRE .. NX in one round-trip (atomic via pipeline). */
async function kvIncr(key: string, windowMs: number): Promise<number | null> {
  const env = kvEnv();
  if (!env) return null;
  try {
    const storedKey = await privateKey(key);
    const res = await fetch(`${env.url}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["incr", storedKey],
        ["pexpire", storedKey, String(windowMs), "NX"],
      ]),
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { result: number; error?: unknown }[];
    const first = Array.isArray(data) ? data[0] : undefined;
    if (!first || first.error || data[1]?.error) return null;
    return typeof first.result === "number" && Number.isFinite(first.result) ? first.result : null;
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
 * Uses KV when configured. Production denies the request if KV is unavailable;
 * local development and tests fall back to memory.
 */
export async function checkRateLimitDurable(key: string, limit = 20, windowMs = 60_000): Promise<boolean> {
  const configured = isKvConfigured();
  if (configured) {
    const count = await kvIncr(key, windowMs);
    if (count !== null) return count <= limit;
  }
  if (requiresDurableRateLimit()) {
    const context = (globalThis as ContextHost)[CONTEXT_KEY]?.();
    if (context) context.unavailable = true;
    void sendAlert(
      "ratelimit.unavailable",
      "Limitador durable no disponible; solicitudes bloqueadas",
      { configured },
    );
    return false;
  }
  return checkInMemory(key, limit, windowMs);
}

/** In-memory path exposed for tests / non-server contexts. */
export function checkRateLimitMemory(key: string, limit = 20, windowMs = 60_000): boolean {
  return checkInMemory(key, limit, windowMs);
}
