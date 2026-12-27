import { createServiceClient } from "./supabase/client";
import https from "node:https";
import tls from "node:tls";
import { BCV_INTERMEDIATE_CERT } from "./bcvCertificate";
import { logError, sendAlert } from "./observability";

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
  return /UNABLE_TO_VERIFY_LEAF_SIGNATURE|UNABLE_TO_GET_ISSUER_CERT/i.test(text);
}

export function bcvTlsOptions(url: string): https.RequestOptions {
  const parsed = new URL(url);
  if (
    parsed.protocol !== "https:" ||
    parsed.hostname !== "www.bcv.org.ve" ||
    (parsed.port !== "" && parsed.port !== "443") ||
    parsed.username ||
    parsed.password
  ) {
    throw new Error("La cadena de certificados del BCV solo se usa para https://www.bcv.org.ve");
  }
  return {
    rejectUnauthorized: true,
    servername: "www.bcv.org.ve",
    ca: [...tls.rootCertificates, BCV_INTERMEDIATE_CERT],
  };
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
 * estándar y solo ante un certificado intermedio faltante reintentamos con la
 * cadena completa, manteniendo la verificación TLS, exclusivamente para el BCV.
 */
function getBcvWithIntermediate(url: string, timeoutMs: number): Promise<string | null> {
  return new Promise((resolve) => {
    const req = https.get(
      url,
      {
        ...bcvTlsOptions(url),
        headers: { "User-Agent": BCV_UA, Accept: "text/html" },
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
    req.on("error", (err) => {
      logError("rates.bcv.tls", err);
      resolve(null);
    });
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
    return getBcvWithIntermediate(BCV_URL, BCV_TIMEOUT_MS);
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
export function alertIfRateStale(moneda: "USD" | "USDT", rate: UsdVesRate | null): void {
  if (rate && !rate.stale && isRateCurrent(rate.fecha)) return;
  void sendAlert(
    "rates.stale",
    rate ? `La tasa ${moneda}/VES está desactualizada` : `La tasa ${moneda}/VES no está disponible`,
    { moneda, fecha: rate?.fecha ?? null, fuente: rate?.fuente ?? null },
    { key: `rates.stale:${moneda}` },
  );
}

export async function getUsdVesRate(opts?: { force?: boolean }): Promise<UsdVesRate | null> {
  if (memoryCache && Date.now() - memoryCache.at < MEMORY_TTL_MS && !opts?.force) {
    alertIfRateStale("USD", memoryCache.value);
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
  alertIfRateStale("USD", result);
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

/* -------------------------------------------------------------------------- */
/* USDT/VES rate (Binance P2P + DolarApi fallback + GM manual override)       */
/* -------------------------------------------------------------------------- */

const MONEDA_USDT = "USDT";
const BINANCE_P2P_URL = "https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search";
const DOLARAPI_PARALELO_URL = "https://ve.dolarapi.com/v1/dolares/paralelo";
const USDT_TIMEOUT_MS = 5_000;
const USDT_MEMORY_TTL_MS = 5 * 60_000;

/**
 * Extracts the median VES price per 1 USDT from Binance P2P search results,
 * ignoring promoted ads and outliers.
 */
export function parseBinanceP2pMedian(payload: unknown): number | null {
  const rows = (payload as { data?: Array<{ adv?: { price?: string | number }; privilegeDesc?: unknown }> } | null)
    ?.data;
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const prices = rows
    .filter((r) => !r?.privilegeDesc)
    .map((r) => Number(r?.adv?.price))
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);
  if (prices.length === 0) return null;
  const mid = Math.floor(prices.length / 2);
  const median = prices.length % 2 === 1 ? prices[mid] : (prices[mid - 1] + prices[mid]) / 2;
  return Math.round(median * 10_000) / 10_000;
}

/** Extracts the average/sell VES rate from ve.dolarapi.com paralelo JSON. */
export function parseDolarApiRate(payload: unknown): number | null {
  const obj = payload as { promedio?: unknown; venta?: unknown } | null;
  const raw = obj?.promedio ?? obj?.venta;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 10_000) / 10_000;
}

async function fetchBinanceUsdtRate(): Promise<{ tasa: number; fuente: string } | null> {
  try {
    const res = await fetch(BINANCE_P2P_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": BCV_UA },
      body: JSON.stringify({
        fiat: "VES",
        page: 1,
        rows: 10,
        tradeType: "SELL",
        asset: "USDT",
        publisherType: "merchant",
      }),
      signal: AbortSignal.timeout(USDT_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const tasa = parseBinanceP2pMedian(await res.json());
    return tasa ? { tasa, fuente: "BINANCE_P2P" } : null;
  } catch {
    return null;
  }
}

async function fetchDolarApiUsdtRate(): Promise<{ tasa: number; fuente: string } | null> {
  try {
    const res = await fetch(DOLARAPI_PARALELO_URL, {
      headers: { Accept: "application/json", "User-Agent": BCV_UA },
      signal: AbortSignal.timeout(USDT_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const tasa = parseDolarApiRate(await res.json());
    return tasa ? { tasa, fuente: "DOLARAPI" } : null;
  } catch {
    return null;
  }
}

export async function fetchAutoUsdtRate(): Promise<{ tasa: number; fecha: string; fuente: string } | null> {
  const hit = (await fetchBinanceUsdtRate()) ?? (await fetchDolarApiUsdtRate());
  if (!hit) return null;
  return { tasa: hit.tasa, fecha: todayCaracas(), fuente: hit.fuente };
}

export async function getStoredUsdtVesRate(): Promise<UsdVesRate | null> {
  const supabase = createServiceClient();
  if (!supabase) return null;
  const { data } = await supabase
    .from("exchange_rates")
    .select("tasa, fecha, fuente")
    .eq("moneda", MONEDA_USDT)
    .order("fecha", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  const tasa = Number(data.tasa);
  if (!Number.isFinite(tasa) || tasa <= 0) return null;
  return { tasa, fecha: data.fecha.slice(0, 10), fuente: data.fuente || "BINANCE_P2P" };
}

export async function saveUsdtVesRate(tasa: number, fecha: string, fuente: string): Promise<boolean> {
  const supabase = createServiceClient();
  if (!supabase) return false;
  const { error } = await supabase
    .from("exchange_rates")
    .upsert({ moneda: MONEDA_USDT, tasa, fecha, fuente }, { onConflict: "moneda,fecha" });
  return !error;
}

let usdtMemoryCache: { value: UsdVesRate | null; at: number } | null = null;
let usdtRefreshPromise: Promise<UsdVesRate | null> | null = null;

/**
 * Latest USDT/VES rate.
 * - If GM set a manual rate today (`fuente === "MANUAL"`), honors it unless `ignoreManual` is true.
 * - Otherwise refreshes automatically every 5 minutes (Binance P2P -> DolarApi -> last stored).
 */
export async function getUsdtVesRate(opts?: {
  force?: boolean;
  ignoreManual?: boolean;
}): Promise<UsdVesRate | null> {
  const today = todayCaracas();
  if (
    usdtMemoryCache &&
    Date.now() - usdtMemoryCache.at < USDT_MEMORY_TTL_MS &&
    !opts?.force &&
    !opts?.ignoreManual
  ) {
    return usdtMemoryCache.value;
  }

  const stored = await getStoredUsdtVesRate();
  if (stored && stored.fuente === "MANUAL" && stored.fecha === today && !opts?.ignoreManual) {
    usdtMemoryCache = { value: stored, at: Date.now() };
    return stored;
  }

  const shouldRefresh =
    Boolean(opts?.force) ||
    Boolean(opts?.ignoreManual) ||
    !stored ||
    stored.fecha < today ||
    !usdtMemoryCache ||
    Date.now() - usdtMemoryCache.at >= USDT_MEMORY_TTL_MS;

  let result: UsdVesRate | null = stored;
  if (shouldRefresh) {
    if (!usdtRefreshPromise) {
      usdtRefreshPromise = (async () => {
        try {
          const live = await fetchAutoUsdtRate();
          if (live) {
            await saveUsdtVesRate(live.tasa, live.fecha, live.fuente);
            return { tasa: live.tasa, fecha: live.fecha, fuente: live.fuente };
          }
        } catch {
          // fall through to stored fallback
        }
        return stored ? { ...stored, stale: true } : null;
      })().finally(() => {
        usdtRefreshPromise = null;
      });
    }
    result = await usdtRefreshPromise;
  }

  if (result) {
    usdtMemoryCache = { value: result, at: Date.now() };
  }
  alertIfRateStale("USDT", result);
  return result;
}

/** Saves a GM-configured manual USDT/VES rate for today and warms the cache. */
export async function setManualUsdtRate(tasa: number): Promise<UsdVesRate | null> {
  const clean = Math.round(tasa * 10_000) / 10_000;
  if (!Number.isFinite(clean) || clean <= 0) return null;
  const fecha = todayCaracas();
  const ok = await saveUsdtVesRate(clean, fecha, "MANUAL");
  if (!ok) return null;
  const value: UsdVesRate = { tasa: clean, fecha, fuente: "MANUAL" };
  usdtMemoryCache = { value, at: Date.now() };
  return value;
}

/** Drops today's manual override by forcing a fresh automatic fetch. */
export async function resetUsdtRateToAuto(): Promise<UsdVesRate | null> {
  usdtMemoryCache = null;
  return getUsdtVesRate({ force: true, ignoreManual: true });
}
