import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import type { APIContext } from "astro";
import { descargarDatosCompletos } from "./exportarDatos";
import { fetchIdempotente } from "./idempotenciaClient";
import {
  BORRADOR_TTL_MS,
  guardarBorradorPos,
  leerBorradorPos,
  limpiarBorradoresPosVencidos,
  type PosBorrador,
} from "./posBorrador";
import { verificarEscrituraSuscripcion, verificarPedidoNuevo } from "./suscripcionServer";
import { createServiceClient } from "./supabase/client";
import * as exportar from "../pages/api/gm/exportar";
import * as suscripcion from "../pages/api/suscripcion";
import * as gmSoporte from "../pages/api/gm/soporte";
import * as soporte from "../pages/api/soporte";
import { leerArgumentos, validarDatos } from "../../scripts/plataforma.mjs";

const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  auth: vi.fn(),
}));

vi.mock("./supabase/client", () => ({
  createServiceClient: () => ({ rpc: m.rpc }),
}));
vi.mock("./staffAuth", () => ({
  authorizeStaff: m.auth,
  authorizePermission: m.auth,
  bearerToken: (r: Request) => r.headers.get("authorization")?.replace(/^Bearer /, "") ?? null,
}));
vi.mock("./ratelimit", () => ({ checkRateLimitDurable: async () => true }));
vi.mock("./observability", () => ({ logError: vi.fn() }));

type Handler = ((ctx: APIContext) => Response | Promise<Response>) | undefined;
function call(handler: Handler, path: string, method = "GET", body?: unknown, token = "test") {
  const request = new Request(`http://localhost${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return Promise.resolve(handler!({ request, url: new URL(request.url) } as APIContext));
}

function estado(value: string) {
  m.rpc.mockResolvedValue({ data: { configurada: value !== "sin_configurar", estado: value }, error: null });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  m.rpc.mockReset();
  m.auth.mockReset();
  m.auth.mockResolvedValue({ ok: true, userId: "00000000-0000-4000-8000-000000000001", role: "gm" });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("restricciones de suscripción", () => {
  it.each(["sin_configurar", "activa", "aviso", "gracia"])("permite escribir en %s", async (e) => {
    estado(e);
    expect(await verificarPedidoNuevo(createServiceClient()!)).toBeNull();
    expect(await verificarEscrituraSuscripcion(new Request("http://localhost/api/gm/cupones", { method: "POST" }), "/api/gm/cupones")).toBeNull();
  });

  it.each(["bloqueo_pedidos", "solo_lectura", "cancelada"])("bloquea pedidos nuevos y permite terminar operaciones en %s", async (e) => {
    estado(e);
    expect((await verificarPedidoNuevo(createServiceClient()!))?.status).toBe(402);
    for (const p of ["/api/gm/exportar", "/api/gm/soporte", "/api/pos/cobrar", "/api/pos/pedidos/estado", "/api/pos/caja"]) {
      expect(await verificarEscrituraSuscripcion(new Request(`http://localhost${p}`, { method: "POST" }), p)).toBeNull();
    }
    const p = "/api/gm/cupones";
    const r = await verificarEscrituraSuscripcion(new Request(`http://localhost${p}`, { method: "POST" }), p);
    expect(r?.status ?? 200).toBe(e === "bloqueo_pedidos" ? 200 : 402);
  });

  it("cierra las escrituras ante errores y tolera una migración todavía no aplicada", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "08006", message: "sin conexión" } });
    expect((await verificarPedidoNuevo(createServiceClient()!))?.status).toBe(503);
    m.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "missing" } });
    expect(await verificarPedidoNuevo(createServiceClient()!)).toBeNull();
  });

  it("no permite que el restaurante cambie su suscripción", () => {
    const api = suscripcion as Record<string, unknown>;
    expect(api.POST).toBeUndefined();
    expect(api.PATCH).toBeUndefined();
    expect(api.PUT).toBeUndefined();
    expect(api.DELETE).toBeUndefined();
  });
});

describe("exportación", () => {
  it("recorre más de 1000 registros y todos los archivos", async () => {
    const total = 1205;
    const fetcher = vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input, "http://localhost");
      if (init?.method === "POST") return Response.json({ ok: true, tablas: ["clientes"] });
      if (url.searchParams.has("archivos")) {
        return url.searchParams.has("cursor")
          ? Response.json({ ok: true, archivos: [{ id: "b" }], cursor: null })
          : Response.json({ ok: true, archivos: [{ id: "a" }], cursor: "a" });
      }
      const raw = url.searchParams.get("cursor");
      const start = raw ? (JSON.parse(raw) as { id: number }).id + 1 : 0;
      const end = Math.min(start + 500, total);
      const filas = Array.from({ length: end - start }, (_, i) => ({ id: start + i }));
      return Response.json({ ok: true, tabla: "clientes", filas, cursor: end < total ? { id: end - 1 } : null });
    });
    const result = await descargarDatosCompletos("token", undefined, fetcher);
    expect(result.conteos.clientes).toBe(total);
    expect(new Set(result.datos.clientes.map((r) => r.id)).size).toBe(total);
    expect(result.archivos).toHaveLength(2);
  });

  it("falla si una página falla o la paginación no avanza", async () => {
    let n = 0;
    await expect(descargarDatosCompletos("t", undefined, async () => {
      n++;
      if (n === 1) return Response.json({ ok: true, tablas: ["clientes"] });
      if (n === 2) return Response.json({ ok: true, tabla: "clientes", filas: [{ id: 1 }], cursor: { id: 1 } });
      return Response.json({ ok: false, error: "falló" }, { status: 500 });
    })).rejects.toThrow("falló");

    await expect(descargarDatosCompletos("t", undefined, async (_url, init) => {
      if (init?.method === "POST") return Response.json({ ok: true, tablas: ["clientes"] });
      return Response.json({ ok: true, tabla: "clientes", filas: [{ id: 1 }], cursor: { id: 1 } });
    })).rejects.toThrow("no avanzó");
  });

  it("rechaza exportaciones sin permisos de administrador", async () => {
    m.auth.mockResolvedValue({ ok: false, status: 403, error: "Sin permiso" });
    expect((await call(exportar.POST, "/api/gm/exportar", "POST")).status).toBe(403);
    expect((await call(exportar.GET, "/api/gm/exportar?tabla=clientes")).status).toBe(403);
    expect(m.auth).toHaveBeenCalledWith(expect.any(Request), "suscripcion.ver");
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("no inicia la exportación si no se puede auditar", async () => {
    m.rpc.mockImplementation(async (name: string) => name === "saas_exportar_tablas"
      ? { data: ["clientes"], error: null }
      : { data: null, error: { message: "auditoría no disponible" } });
    const r = await call(exportar.POST, "/api/gm/exportar", "POST");
    expect(r.ok).toBe(false);
  });
});

describe("soporte temporal", () => {
  it("guarda solo el hash y limita la duración", async () => {
    m.rpc.mockResolvedValue({ data: { id: "acceso" }, error: null });
    const body = { accion: "otorgar", agente: "Soporte", motivo: "Diagnóstico", alcance: "diagnostico", minutos: 60 };
    expect((await call(gmSoporte.POST, "/api/gm/soporte", "POST", { ...body, minutos: 1441 })).status).toBe(400);
    const r = await call(gmSoporte.POST, "/api/gm/soporte", "POST", body);
    expect(r.status).toBe(201);
    const { token } = await r.json() as { token: string };
    expect(token).toMatch(/^sp_[0-9a-f]{64}$/);
    expect(JSON.stringify(m.rpc.mock.calls)).not.toContain(token);

    m.rpc.mockResolvedValue({ data: { ok: false, status: 401 }, error: null });
    expect((await call(soporte.GET, "/api/soporte?recurso=diagnostico", "GET", undefined, token)).status).toBe(401);
  });
});

describe("borradores y reintentos del POS", () => {
  const draft = (now = Date.now()): PosBorrador => ({
    version: 1, updatedAt: now,
    lines: [{ id: "a", title: "Producto", price: 2, qty: 1 }],
    tipo: "local", retiroTercero: false, repartoExterno: false,
    mesa: "", mesaId: "", nombre: "Cliente", telefono: "", direccion: "", zonaId: "", notas: "",
    cobrado: false, metodoPago: "efectivo", pendiente: null,
  });

  it("conserva borradores separados por usuario y elimina los vencidos", () => {
    const now = Date.now();
    expect(guardarBorradorPos("u1", draft(now))).toBe(true);
    expect(leerBorradorPos("u1", now)?.nombre).toBe("Cliente");
    expect(leerBorradorPos("u2", now)).toBeNull();
    guardarBorradorPos("u2", { ...draft(now), pendiente: { clave: "clave-pendiente", payload: { tipo: "local" } } });
    limpiarBorradoresPosVencidos(now + BORRADOR_TTL_MS + 1);
    expect(leerBorradorPos("u1", now)).toBeNull();
    expect(leerBorradorPos("u2", now + BORRADOR_TTL_MS + 1)?.pendiente?.clave).toBe("clave-pendiente");
  });

  it("reutiliza la clave persistente después de un fallo incierto", async () => {
    const keys: string[] = [];
    const responses: Array<() => Promise<Response>> = [
      async () => { throw new TypeError("network"); },
      async () => Response.json({ ok: false }, { status: 503 }),
      async () => Response.json({ ok: true }),
      async () => Response.json({ ok: true }),
    ];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      keys.push(new Headers(init.headers).get("Idempotency-Key") ?? "");
      return responses.shift()!();
    }));
    const init = { method: "POST", body: JSON.stringify({ prueba: "persistente" }) };
    await expect(fetchIdempotente("/api/pos/cobrar", init, { persistente: true })).rejects.toThrow("network");
    sessionStorage.clear();
    await fetchIdempotente("/api/pos/cobrar", init, { persistente: true });
    await fetchIdempotente("/api/pos/cobrar", init, { persistente: true });
    await fetchIdempotente("/api/pos/cobrar", init, { persistente: true });
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).toBe(keys[0]);
    expect(keys[3]).not.toBe(keys[0]);

    vi.stubGlobal("fetch", vi.fn(async (_url: string, req: RequestInit) => {
      expect(new Headers(req.headers).get("Idempotency-Key")).toBe("clave-del-borrador");
      return Response.json({ ok: true });
    }));
    await fetchIdempotente("/api/pos/pedidos", init, { persistente: true, clave: "clave-del-borrador" });
  });
});

describe("administración de la plataforma", () => {
  it("simula por defecto y valida versiones, monedas y referencias", () => {
    expect(leerArgumentos(["suspender", "--operador", "Ana"]).yes).toBe(false);
    expect(() => leerArgumentos(["suspender", "--desconocido"])).toThrow();
    expect(() => validarDatos("configurar", { version: "otra" }, { PLATAFORMA_VERSION_PILOTO: "comun" })).toThrow();
    expect(() => validarDatos("configurar", { piloto_dias: 46 }, {})).toThrow();
    expect(() => validarDatos("configurar", { moneda: "EUR" }, {})).toThrow();
    const pago = { concepto: "mensualidad", metodo: "transferencia", moneda: "VES", importe: 10, clave: "pago-0001" };
    expect(() => validarDatos("registrar_pago", pago, {})).toThrow();
    expect(validarDatos("registrar_pago", { ...pago, referencia: "123" }, {})).toMatchObject({ referencia: "123" });
    expect(() => validarDatos("registrar_pago", { ...pago, moneda: "USDT", referencia: "123" }, {})).toThrow();
  });
});
