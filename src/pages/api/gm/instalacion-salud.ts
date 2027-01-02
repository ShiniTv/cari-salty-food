import type { APIRoute } from "astro";
import { authorizePermission } from "../../../lib/staffAuth";
import { createServiceClient } from "../../../lib/supabase/client";

export const prerender = false;

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

type HealthCheck = {
  key: string;
  label: string;
  ok: boolean;
  optional?: boolean;
  detail: string;
};

function hasEnv(name: string): boolean {
  const val = process.env[name] ?? (import.meta.env as Record<string, string | undefined>)[name];
  return Boolean(val && val.trim().length > 0);
}

export const GET: APIRoute = async ({ request }) => {
  const auth = await authorizePermission(request, "instalacion.gestionar");
  if (!auth.ok) {
    return new Response(JSON.stringify({ ok: false, error: auth.error }), {
      status: auth.status,
      headers: HEADERS,
    });
  }

  const hasSupabaseUrl = hasEnv("SUPABASE_URL") || hasEnv("PUBLIC_SUPABASE_URL");
  const hasAnonKey = hasEnv("PUBLIC_SUPABASE_ANON_KEY");
  const hasServiceKey = hasEnv("SUPABASE_SERVICE_ROLE_KEY");
  const hasCronSecret = hasEnv("CRON_SECRET");
  const hasKv =
    (hasEnv("KV_REST_API_URL") && hasEnv("KV_REST_API_TOKEN")) ||
    (hasEnv("UPSTASH_REDIS_REST_URL") && hasEnv("UPSTASH_REDIS_REST_TOKEN"));
  const hasSiteUrl = hasEnv("PUBLIC_SITE_URL");
  const hasAlertWebhook = hasEnv("ALERT_WEBHOOK_URL") || hasEnv("ERROR_TRACKING_WEBHOOK_URL");

  const checks: HealthCheck[] = [
    {
      key: "supabase",
      label: "Credenciales Supabase",
      ok: hasSupabaseUrl && hasAnonKey && hasServiceKey,
      detail:
        hasSupabaseUrl && hasAnonKey && hasServiceKey
          ? "URL, anon key y service role presentes."
          : "Revisá SUPABASE_URL, PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_ANON_KEY y SUPABASE_SERVICE_ROLE_KEY.",
    },
    {
      key: "cron",
      label: "CRON_SECRET",
      ok: hasCronSecret,
      detail: hasCronSecret
        ? "Configurado para /api/cron/tasa y /api/cron/monitor."
        : "Falta CRON_SECRET: los cron de tasa BCV y monitoreo responderán 503 en producción.",
    },
    {
      key: "ratelimit",
      label: "Rate limit durable (Redis/KV)",
      ok: hasKv,
      detail: hasKv
        ? "Upstash/Vercel KV configurado."
        : "Falta KV_REST_API_* o UPSTASH_REDIS_REST_*: en producción el checkout responderá 503.",
    },
    {
      key: "site_url",
      label: "PUBLIC_SITE_URL",
      ok: hasSiteUrl,
      detail: hasSiteUrl
        ? "URL pública configurada para canonical, OG y sitemap."
        : "Falta PUBLIC_SITE_URL: definí la URL pública del cliente en Vercel.",
    },
    {
      key: "alerts",
      label: "Alertas externas (webhook)",
      ok: hasAlertWebhook,
      optional: true,
      detail: hasAlertWebhook
        ? "Webhook de alertas configurado."
        : "Opcional: definí ALERT_WEBHOOK_URL para recibir avisos ante fallos.",
    },
  ];

  const db = createServiceClient();
  if (db) {
    const { data: bcv } = await db
      .from("exchange_rates")
      .select("fecha, tasa")
      .eq("moneda", "USD")
      .order("fecha", { ascending: false })
      .limit(1)
      .maybeSingle();

    checks.push({
      key: "tasa_bcv",
      label: "Tasa BCV registrada",
      ok: Boolean(bcv && Number(bcv.tasa) > 0),
      detail: bcv
        ? `Última tasa: Bs ${Number(bcv.tasa).toFixed(2)} (${bcv.fecha}).`
        : "No hay tasa BCV guardada aún. Verificá /api/cron/tasa.",
    });
  }

  return new Response(
    JSON.stringify({
      ok: true,
      checks,
      allRequiredOk: checks.filter((c) => !c.optional).every((c) => c.ok),
    }),
    { status: 200, headers: HEADERS },
  );
};
