import { createServiceClient } from "./supabase/client";
import { pingRateLimitStore } from "./ratelimit";
import { reportAvailability, runHealthChecks, type HealthResult } from "./observability";
import { alertIfRateStale, getStoredUsdVesRate, isRateCurrent } from "./rates";

let cached: { at: number; result: HealthResult } | null = null;
let inflight: Promise<HealthResult> | null = null;

async function check(): Promise<HealthResult> {
  const db = createServiceClient();
  const result = await runHealthChecks({
    database: {
      run: async () => {
        if (!db) return false;
        const { error } = await db.from("exchange_rates").select("moneda").limit(1);
        return !error;
      },
    },
    portal_tokens: {
      run: async () => {
        if (!db) return false;
        const { error } = await db.from("pedido_portal_tokens").select("pedido_id").limit(1);
        return !error;
      },
    },
    rate_limit: { run: pingRateLimitStore },
    exchange_rate: {
      required: false,
      run: async () => {
        if (!db) return false;
        const rate = await getStoredUsdVesRate();
        if (!rate || !isRateCurrent(rate.fecha)) {
          alertIfRateStale("USD", rate ? { ...rate, stale: true } : null);
          return false;
        }
        return true;
      },
    },
  });
  await reportAvailability(result);
  cached = { at: Date.now(), result };
  return result;
}

export async function getHealth(force = false): Promise<HealthResult> {
  if (!force && cached && Date.now() - cached.at < 15_000) return cached.result;
  if (!inflight) {
    inflight = check().finally(() => {
      inflight = null;
    });
  }
  return inflight;
}
