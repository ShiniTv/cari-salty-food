import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  flushAlerts,
  getErrorSummary,
  getLatencyMetrics,
  logError,
  logWarn,
  normalizeRoute,
  recordLatency,
  reportAvailability,
  resetObservabilityForTests,
  runHealthChecks,
  sendAlert,
} from "./observability";
import { checkRateLimitDurable } from "./ratelimit";

const TOKEN = `pt_${"12ab".repeat(16)}`;
let fetchMock: ReturnType<typeof vi.fn>;
let output: string[];

beforeEach(() => {
  resetObservabilityForTests();
  output = [];
  const collect = (...args: unknown[]) => {
    output.push(args.map(String).join(" "));
  };
  vi.spyOn(console, "error").mockImplementation(collect);
  vi.spyOn(console, "warn").mockImplementation(collect);
  vi.spyOn(console, "info").mockImplementation(collect);
  fetchMock = vi.fn(async () => new Response(JSON.stringify([{ result: 1 }, { result: 1 }]), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  for (const name of [
    "KV_REST_API_URL",
    "KV_REST_API_TOKEN",
    "UPSTASH_REDIS_REST_URL",
    "UPSTASH_REDIS_REST_TOKEN",
    "VERCEL_ENV",
    "VERCEL_TARGET_ENV",
    "CARI_ENV",
    "ALERT_WEBHOOK_URL",
    "ERROR_TRACKING_WEBHOOK_URL",
  ]) {
    vi.stubEnv(name, "");
  }
  vi.stubEnv("NODE_ENV", "test");
});

afterEach(async () => {
  await flushAlerts();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("registro sin datos personales", () => {
  it("oculta datos personales y credenciales en logs y alertas", async () => {
    vi.stubEnv("ALERT_WEBHOOK_URL", "https://alerts.example.com/hook");
    const context: Record<string, unknown> = {
      telefono: "04141234567",
      ip: "192.168.1.20",
      nested: { nombre_cliente: "María Pérez", lat: 10.123456 },
      codigo: TOKEN,
      message: "Contacto persona@example.com desde /pedido/" + TOKEN,
    };
    context.self = context;
    logError("test", new Error(`Falló para persona@example.com Bearer abc.def.ghi ${TOKEN}`), context);
    logWarn("test", "Llamar a 0414-1234567", { userId: "user-1" }, { alert: true });
    await flushAlerts();

    const all = output.join("\n") + JSON.stringify(fetchMock.mock.calls.map((c) => (c[1] as RequestInit).body));
    for (const secret of [
      "04141234567",
      "0414-1234567",
      "192.168.1.20",
      "María Pérez",
      "10.123456",
      TOKEN,
      "persona@example.com",
      "abc.def.ghi",
      "user-1",
    ]) {
      expect(all).not.toContain(secret);
    }
    expect(all).toContain("[circular]");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("agrupa errores repetidos y serializa errores de Supabase", () => {
    logError("db", { message: "fallo", code: "23505", details: "Key (telefono)=(0414)" });
    logError("db", { message: "fallo", code: "23505" });
    expect(getErrorSummary()).toHaveLength(1);
    expect(getErrorSummary()[0].count).toBe(2);
    expect(output[0]).toContain("23505");
    expect(output[0]).not.toContain("0414");
  });
});

describe("métricas y disponibilidad", () => {
  it("normaliza rutas y calcula latencias", () => {
    expect(normalizeRoute(`/api/pedidos/${TOKEN}/ubicacion?x=1`)).toBe("/api/pedidos/[codigo]/ubicacion");
    recordLatency(`/api/pedidos/${TOKEN}`, 100, 200);
    recordLatency(`/api/pedidos/${TOKEN}`, 300, 500);
    const metric = getLatencyMetrics().find((m) => m.route === "/api/pedidos/[codigo]");
    expect(metric).toMatchObject({ count: 2, errors: 1, avgMs: 200, p95Ms: 300, maxMs: 300 });
    expect(output.join("\n")).not.toContain(TOKEN);
  });

  it("alerta solicitudes lentas una sola vez durante el intervalo", async () => {
    vi.stubEnv("ALERT_WEBHOOK_URL", "https://alerts.example.com/hook");
    recordLatency("/api/catalog", 5000, 200);
    recordLatency("/api/catalog", 6000, 200);
    await flushAlerts();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("detecta caídas, tiempos agotados y recuperación", async () => {
    vi.stubEnv("ALERT_WEBHOOK_URL", "https://alerts.example.com/hook");
    const down = await runHealthChecks(
      {
        database: { run: async () => false },
        slow: { run: () => new Promise<boolean>(() => undefined), required: false },
      },
      10,
    );
    expect(down.ok).toBe(false);
    expect(down.checks.slow.ok).toBe(false);
    await reportAvailability(down);
    const up = await runHealthChecks({ database: { run: async () => true } });
    await reportAvailability(up);
    const bodies = fetchMock.mock.calls.map((c) => String((c[1] as RequestInit).body));
    expect(bodies.some((b) => b.includes("monitor.availability"))).toBe(true);
    expect(bodies.some((b) => b.includes("monitor.recovery"))).toBe(true);
  });

  it("no propaga fallos del webhook", async () => {
    vi.stubEnv("ALERT_WEBHOOK_URL", "https://alerts.example.com/hook");
    fetchMock.mockRejectedValue(new Error("offline"));
    await expect(sendAlert("test", "alerta")).resolves.toBe(false);
  });
});

describe("limitador durable", () => {
  it("bloquea en producción si falta la configuración", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    expect(await checkRateLimitDurable("test:1", 5)).toBe(false);
  });

  it("bloquea en producción si el almacén falla", async () => {
    vi.stubEnv("CARI_ENV", "production");
    vi.stubEnv("KV_REST_API_URL", "https://kv.example.com");
    vi.stubEnv("KV_REST_API_TOKEN", "secret");
    fetchMock.mockRejectedValue(new Error("offline"));
    expect(await checkRateLimitDurable("test:2", 5)).toBe(false);
  });

  it("usa el almacén durable en producción sin guardar claves personales", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("KV_REST_API_URL", "https://kv.example.com");
    vi.stubEnv("KV_REST_API_TOKEN", "secret");
    expect(await checkRateLimitDurable("pedido:192.168.1.20", 1)).toBe(true);
    const body = String((fetchMock.mock.calls[0][1] as RequestInit).body);
    expect(body).not.toContain("192.168.1.20");
    fetchMock.mockResolvedValue(new Response(JSON.stringify([{ result: 2 }, { result: 0 }])));
    expect(await checkRateLimitDurable("pedido:192.168.1.20", 1)).toBe(false);
  });

  it("usa memoria local en desarrollo", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const key = `local:${Math.random()}`;
    expect(await checkRateLimitDurable(key, 1)).toBe(true);
    expect(await checkRateLimitDurable(key, 1)).toBe(false);

    vi.stubEnv("KV_REST_API_URL", "https://kv.example.com");
    vi.stubEnv("KV_REST_API_TOKEN", "secret");
    fetchMock.mockRejectedValue(new Error("offline"));
    expect(await checkRateLimitDurable(`fallback:${Math.random()}`, 1)).toBe(true);
  });
});
