import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { X509Certificate } from "node:crypto";
import tls from "node:tls";
import { hasAal2 } from "./mfa";
import {
  isPortalToken,
  LEGACY_PORTAL_RETIREMENT_AT,
  parsePortalIdentifier,
  portalAccessKey,
} from "./portalLinks";

const state = vi.hoisted(() => ({
  role: "gm",
  valid: true,
  tables: {} as Record<string, Record<string, unknown>[]>,
  failTable: "",
}));

vi.mock("./supabase/client", () => ({
  createServiceClient: () => ({
    auth: {
      getUser: async () =>
        state.valid
          ? { data: { user: { id: "user-1", email: "gm@example.com" } }, error: null }
          : { data: { user: null }, error: { message: "invalid" } },
    },
    from: (table: string) => {
      const filters: [string, unknown][] = [];
      const query = {
        select: () => query,
        eq: (key: string, value: unknown) => {
          filters.push([key, value]);
          return query;
        },
        maybeSingle: async () => {
          if (state.failTable === table) return { data: null, error: { message: "db failure" } };
          if (table === "profiles") return { data: { role: state.role }, error: null };
          const rows = state.tables[table] ?? [];
          return {
            data: rows.find((row) => filters.every(([k, v]) => row[k] === v)) ?? null,
            error: null,
          };
        },
      };
      return query;
    },
  }),
}));

import { authorizeStaff } from "./staffAuth";
import { getPortalToken, resolvePortalAccess } from "./portalAccess";
import { createServiceClient } from "./supabase/client";
import { bcvTlsOptions } from "./rates";
import { BCV_INTERMEDIATE_CERT } from "./bcvCertificate";

const TOKEN = `pt_${"ab".repeat(32)}`;
const OTHER = `pt_${"cd".repeat(32)}`;

function jwt(claims: Record<string, unknown> = {}): string {
  const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
  return `${enc({ alg: "HS256" })}.${enc({
    sub: "user-1",
    aal: "aal2",
    exp: Math.floor(Date.now() / 1000) + 3600,
    ...claims,
  })}.signature`;
}

function request(token?: string): Request {
  return new Request("http://localhost/api/gm/usuarios", {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

beforeEach(() => {
  state.role = "gm";
  state.valid = true;
  state.failTable = "";
  state.tables = {
    pedido_portal_tokens: [{ pedido_id: "p1", token: TOKEN }],
    pedidos: [
      { id: "p1", codigo: "CARI-A3F2" },
      { id: "p2", codigo: "CARI-B4G3" },
    ],
  };
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("MFA de administradores", () => {
  it("permite a gm con aal2", async () => {
    const result = await authorizeStaff(request(jwt()), ["gm"]);
    expect(result).toMatchObject({ ok: true, role: "gm" });
  });

  it.each([
    ["aal1", () => jwt({ aal: "aal1" })],
    ["sin aal", () => jwt({ aal: undefined })],
    ["otro usuario", () => jwt({ sub: "user-2" })],
    ["expirado", () => jwt({ exp: 1 })],
    ["malformado", () => "not-a-jwt"],
  ])("rechaza a gm con token %s", async (_name, make) => {
    const result = await authorizeStaff(request(make()), ["gm", "recepcion"]);
    expect(result).toMatchObject({ ok: false, status: 403, code: "mfa_required" });
  });

  it("rechaza tokens que Supabase no valida", async () => {
    state.valid = false;
    expect(await authorizeStaff(request(jwt()), ["gm"])).toMatchObject({ ok: false, status: 401 });
  });

  it("mantiene el acceso de otros empleados", async () => {
    state.role = "recepcion";
    expect(await authorizeStaff(request(jwt({ aal: "aal1" })), ["gm", "recepcion"])).toMatchObject({
      ok: true,
      role: "recepcion",
    });
  });

  it("no tiene excepciones por entorno", async () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("CARI_ENV", "local");
    expect(hasAal2(jwt({ aal: "aal1" }), "user-1")).toBe(false);
    expect(await authorizeStaff(request(jwt({ aal: "aal1" })), ["gm"])).toMatchObject({ ok: false });
  });
});

describe("acceso al portal", () => {
  const db = () => createServiceClient()!;

  it("resuelve el token largo al pedido correspondiente", async () => {
    expect(await resolvePortalAccess(db(), TOKEN)).toEqual({ ok: true, codigo: "CARI-A3F2", legacy: false });
    expect(await getPortalToken(db(), { codigo: "CARI-A3F2" })).toBe(TOKEN);
  });

  it("rechaza tokens desconocidos o malformados", async () => {
    expect(await resolvePortalAccess(db(), OTHER)).toMatchObject({ ok: false, status: 404 });
    expect(await resolvePortalAccess(db(), "pt_123")).toMatchObject({ ok: false, status: 404 });
    expect(await resolvePortalAccess(db(), "")).toMatchObject({ ok: false, status: 404 });
    expect(isPortalToken(TOKEN.toUpperCase())).toBe(false);
  });

  it("acepta enlaces antiguos solo antes de la fecha fija", async () => {
    expect(await resolvePortalAccess(db(), "cari-a3f2", LEGACY_PORTAL_RETIREMENT_AT - 1)).toEqual({
      ok: true,
      codigo: "CARI-A3F2",
      legacy: true,
    });
    expect(await resolvePortalAccess(db(), "CARI-A3F2", LEGACY_PORTAL_RETIREMENT_AT)).toMatchObject({
      ok: false,
      status: 410,
    });
    expect(parsePortalIdentifier(TOKEN, LEGACY_PORTAL_RETIREMENT_AT + 1)).toEqual({
      kind: "token",
      value: TOKEN,
    });
  });

  it("falla si no puede consultar los tokens", async () => {
    state.failTable = "pedido_portal_tokens";
    expect(await resolvePortalAccess(db(), TOKEN)).toMatchObject({ ok: false, status: 503 });
  });

  it("conserva el código corto y prefiere el token para enlaces", () => {
    expect(portalAccessKey({ codigo: "CARI-A3F2", portalToken: TOKEN })).toBe(TOKEN);
    expect(portalAccessKey({ codigo: "CARI-A3F2" })).toBe("CARI-A3F2");
  });
});

describe("TLS del BCV", () => {
  it("usa un certificado intermedio firmado por una raíz de confianza", () => {
    const cert = new X509Certificate(BCV_INTERMEDIATE_CERT);
    expect(cert.ca).toBe(true);
    expect(cert.fingerprint256).toBe(
      "65:42:D1:76:BE:D5:0F:19:3C:0C:E2:97:AE:44:EC:D8:A0:A8:6B:EC:2E:DE:68:27:69:34:40:59:B4:E7:85:30",
    );
    const trusted = tls.rootCertificates.some((pem) => {
      const root = new X509Certificate(pem);
      return cert.checkIssued(root) && cert.verify(root.publicKey);
    });
    expect(trusted).toBe(true);
  });

  it("mantiene la verificación y limita la cadena al BCV", () => {
    const options = bcvTlsOptions("https://www.bcv.org.ve/");
    expect(options.rejectUnauthorized).toBe(true);
    expect(options.ca).toContain(BCV_INTERMEDIATE_CERT);
    expect(() => bcvTlsOptions("https://example.com/")).toThrow();
    expect(() => bcvTlsOptions("http://www.bcv.org.ve/")).toThrow();
    expect(() => bcvTlsOptions("https://www.bcv.org.ve:8443/")).toThrow();
  });
});
