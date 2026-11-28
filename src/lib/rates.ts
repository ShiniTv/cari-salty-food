import { createServiceClient } from "./supabase/client";
import https from "node:https";

export { formatVes, toVes } from "./money";

/**
 * Official USD/VES rate from Banco Central de Venezuela (https://www.bcv.org.ve/).
 *
 * - `fetchBcvUsdRate()` fetches + parses the official page (block `<div id="dolar">`).
 * - `getUsdVesRate()` returns the latest known rate with stale-while-revalidate:
 *   cached in memory, persisted in Supabase `exchange_rates`, refreshed from BCV
 *   when stale, and never fail-closed (falls back to last known value).
 * - Only usable server-side (uses fetch + service role).
 */

export type UsdVesRate = {
  /** 1 USD expressed in bolívares (VES). */
  tasa: number;
  /** Date the rate was published, YYYY-MM-DD (America/Caracas). */
  fecha: string;
  fuente: string;
  stale?: boolean;
};

const BCV_URL = "https://www.bcv.org.ve/";
const BCV_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36";

const MONEDA = "USD";

/** Today's date in Venezuela (UTC-4), as YYYY-MM-DD. */
export function todayCaracas(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Caracas",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** Parse "757,54060000" / "1.234,56" / "36.52" into a float. */
export function parseVesNumber(raw: string): number {
  const clean = raw.trim().replace(/\s/g, "");
  if (!clean) return NaN;
  const lastComma = clean.lastIndexOf(",");
  const lastDot = clean.lastIndexOf(".");
  let normalized: string;
  if (lastComma > lastDot) {
    normalized = clean.replace(/\./g, "").replace(",", ".");
  } else {
    normalized = clean.replace(/,/g, "");
  }
  return Number(normalized);
}

export type BcvRate = { tasa: number; fecha: string };

/**
 * Extract the official USD rate + publication date from the BCV homepage HTML.
 * The page exposes a block `<div id="dolar">…<strong class="strong-tb">757,54060000</strong>`
 * and a `<span class="date-display-single" … content="2026-08-10T00:00:00-04:00">`.
 */
export function parseBcvRate(html: string): BcvRate | null {
  const dolarBlock = html.match(/<div\s+id="dolar"[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/);
  if (!dolarBlock) return null;
  const strong = dolarBlock[0].match(/<strong\s+class="strong-tb"[^>]*>\s*([\d.,\s]+)\s*<\/strong>/i);
  const dateEl = html.match(
    /<span[^>]*class="date-display-single"[^>]*content="(\d{4}-\d{2}-\d{2})T/,
  );
  if (!strong?.[1]) return null;
  const tasa = parseVesNumber(strong[1]);
  if (!Number.isFinite(tasa) || tasa <= 0) return null;
  const fecha = dateEl?.[1] || todayCaracas();
  return { tasa, fecha };
}

const BCV_TIMEOUT_MS = 6_000;
const BCV_MAX_BYTES = 512 * 1024;

function isTlsCertError(err: unknown): boolean {
  const rec = err as { code?: string; message?: string; cause?: { code?: string; message?: string } } | null;
  const text = `${rec?.code ?? ""} ${rec?.message ?? ""} ${rec?.cause?.code ?? ""} ${rec?.cause?.message ?? ""}`;
  return /UNABLE_TO_VERIFY|CERT_|SELF_SIGNED|DEPTH_ZERO|TLS|SSL/i.test(text);
}

/**
 * BCV publishes value dates (`Fecha Valor`) for the next banking day on Friday
 * afternoons, weekends, and holidays. Treat any rate dated today or later as current.
 */
export function isRateCurrent(fecha: string, today = todayCaracas()): boolean {
  return Boolean(fecha) && fecha >= today;
}

/**
 * BCV publica su sitio con un certificado TLS de cadena incompleta; Node lo
 * rechaza con `UNABLE_TO_VERIFY_LEAF_SIGNATURE`. Intentamos primero un fetch
 * estándar (verificación estricta) y solo ante error de certificado reintentamos
 * con verificación relajada vía `node:https` para este origen público.
 */
function getBcvWithRelaxedTls(url: string, timeoutMs: number): Promise<string | null> {
  return new Promise((resolve) => {
    const req = https.get(
      url,
      {
        headers: { "User-Agent": BCV_UA, Accept: "text/html" },
        rejectUnauthorized: false,
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          resolve(null);
          return;
        }
        let body = "";
        let bytes = 0;
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          bytes += Buffer.byteLength(chunk, "utf8");
          if (bytes > BCV_MAX_BYTES) {
            res.destroy();
            resolve(null);
            return;
          }
          body += chunk;
        });
        res.on("end", () => resolve(body));
      },
    );
    req.on("error", () => resolve(null));
    req.setTimeout(timeoutMs, () => req.destroy());
  });
}

async function fetchBcvHtml(): Promise<string | null> {
  try {
    const res = await fetch(BCV_URL, {
      headers: { "User-Agent": BCV_UA, Accept: "text/html" },
      signal: AbortSignal.timeout(BCV_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    return await res.text();
  } catch (err) {
    if (!isTlsCertError(err)) return null;
    return getBcvWithRelaxedTls(BCV_URL, BCV_TIMEOUT_MS);
  }
}

export async function fetchBcvUsdRate(): Promise<BcvRate | null> {
  const html = await fetchBcvHtml();
  if (!html) return null;
  return parseBcvRate(html);
}

/* ---- persistence (Supabase, service role) ---- */

export async function getStoredUsdVesRate(): Promise<UsdVesRate | null> {
  const supabase = createServiceClient();
  if (!supabase) return null;
  const { data } = await supabase
    .from("exchange_rates")
    .select("tasa, fecha, fuente")
    .eq("moneda", MONEDA)
    .order("fecha", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  const tasa = Number(data.tasa);
  if (!Number.isFinite(tasa) || tasa <= 0) return null;
  return { tasa, fecha: data.fecha.slice(0, 10), fuente: data.fuente || "BCV" };
}

export async function saveUsdVesRate(tasa: number, fecha: string, fuente = "BCV"): Promise<boolean> {
  const supabase = createServiceClient();
  if (!supabase) return false;
  const { error } = await supabase
    .from("exchange_rates")
    .upsert({ moneda: MONEDA, tasa, fecha, fuente }, { onConflict: "moneda,fecha" });
  return !error;
}

/* ---- cache (in-memory, per serverless instance) ---- */

let memoryCache: { value: UsdVesRate | null; at: number } | null = null;
const MEMORY_TTL_MS = 60_000;

let refreshPromise: Promise<UsdVesRate | null> | null = null;

/**
 * Latest known USD/VES rate. Behavior:
 * - serves the in-memory cache if fresh;
 * - else the stored Supabase rate, refreshing from BCV when it's not from today;
 * - on any failure returns the last known value (stale) instead of failing.
 */
export async function getUsdVesRate(opts?: { force?: boolean }): Promise<UsdVesRate | null> {
  if (memoryCache && Date.now() - memoryCache.at < MEMORY_TTL_MS && !opts?.force) {
    return memoryCache.value;
  }

  const stored = await getStoredUsdVesRate();
  const today = todayCaracas();
  const isCurrent = Boolean(stored && isRateCurrent(stored.fecha, today));

  let result: UsdVesRate | null = stored;
  if (opts?.force || !isCurrent) {
    result = await withSingleFlight(() => refreshFromBcv(stored));
  }

  if (result) {
    memoryCache = { value: result, at: Date.now() };
  }
  return result;
}

async function refreshFromBcv(fallback: UsdVesRate | null): Promise<UsdVesRate | null> {
  try {
    const bcv = await fetchBcvUsdRate();
    if (bcv) {
      await saveUsdVesRate(bcv.tasa, bcv.fecha);
      const current = isRateCurrent(bcv.fecha);
      return {
        tasa: bcv.tasa,
        fecha: bcv.fecha,
        fuente: "BCV",
        ...(current ? {} : { stale: true }),
      };
    }
  } catch {
    // fall through to fallback
  }
  return fallback ? { ...fallback, stale: true } : null;
}

function withSingleFlight(fn: () => Promise<UsdVesRate | null>): Promise<UsdVesRate | null> {
  if (!refreshPromise) {
    refreshPromise = fn().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}
