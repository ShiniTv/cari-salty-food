import { describe, expect, it } from "vitest";
import { assertSupabaseEnvironment, assertTestDataTarget, supabaseProjectId } from "./environmentGuard.mjs";

const PROD = "aaaaaaaaaaaaaaaaaaaa";
const TEST = "bbbbbbbbbbbbbbbbbbbb";
const prodUrl = `https://${PROD}.supabase.co`;
const testUrl = `https://${TEST}.supabase.co`;

function jwt(ref: string) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "HS256" })}.${encode({ ref })}.firma`;
}

const isolated = {
  VERCEL_ENV: "preview",
  CARI_PRODUCTION_SUPABASE_REFS: PROD,
  CARI_TEST_SUPABASE_REFS: TEST,
  PUBLIC_SUPABASE_URL: testUrl,
};

describe("aislamiento de entornos", () => {
  it("mantiene producción funcionando sin variables nuevas", () => {
    expect(() =>
      assertSupabaseEnvironment({ VERCEL_ENV: "production", PUBLIC_SUPABASE_URL: prodUrl }, { requireConfigured: true }),
    ).not.toThrow();
    expect(() => assertSupabaseEnvironment({ PUBLIC_SUPABASE_URL: prodUrl })).not.toThrow();
  });

  it("permite una vista previa con el proyecto de pruebas", () => {
    expect(() => assertSupabaseEnvironment(isolated, { requireConfigured: true })).not.toThrow();
  });

  it("bloquea vistas previas conectadas a producción", () => {
    expect(() => assertSupabaseEnvironment({ ...isolated, PUBLIC_SUPABASE_URL: prodUrl })).toThrow(/producción/);
    expect(() => assertSupabaseEnvironment({ ...isolated, SUPABASE_URL: prodUrl })).toThrow(/producción/);
    expect(() =>
      assertSupabaseEnvironment({ ...isolated, SUPABASE_SERVICE_ROLE_KEY: jwt(PROD) }),
    ).toThrow(/producción/);
  });

  it("permite una vista previa sin Supabase y bloquea producción", () => {
    expect(() =>
      assertSupabaseEnvironment({ VERCEL_ENV: "preview", PUBLIC_SUPABASE_URL: prodUrl }),
    ).toThrow(/CARI_PRODUCTION_SUPABASE_REFS/);
    expect(() => assertSupabaseEnvironment({ VERCEL_ENV: "preview" }, { requireConfigured: true })).not.toThrow();
    expect(() => assertSupabaseEnvironment({ ...isolated, CARI_ENV: "production", PUBLIC_SUPABASE_URL: prodUrl })).toThrow();
  });

  it("identifica conexiones directas y del pooler", () => {
    expect(supabaseProjectId(`postgresql://postgres:x@db.${PROD}.supabase.co:5432/postgres`)).toBe(PROD);
    expect(supabaseProjectId(`postgresql://postgres.${PROD}:x@aws-0-us-east-1.pooler.supabase.com:5432/postgres`)).toBe(PROD);
    expect(supabaseProjectId("http://localhost.example.com:54321")).toBe("localhost.example.com:54321");
  });
});

describe("operaciones sobre datos de prueba", () => {
  it("bloquea si el entorno no está identificado o es producción", () => {
    expect(() => assertTestDataTarget({}, testUrl, undefined)).toThrow(/bloqueada/);
    expect(() => assertTestDataTarget({ CARI_ENV: "production" }, prodUrl, undefined)).toThrow(/bloqueada/);
    expect(() => assertTestDataTarget({ CARI_ENV: "local" }, prodUrl, undefined)).toThrow(/bloqueada/);
  });

  it("permite localhost explícito", () => {
    expect(assertTestDataTarget({ CARI_ENV: "local" }, "http://127.0.0.1:54321", undefined)).toBe("local:54321");
  });

  it("permite solo proyectos de prueba autorizados", () => {
    const env = { ...isolated, CARI_ENV: "test" };
    expect(assertTestDataTarget(env, testUrl, jwt(TEST))).toBe(TEST);
    expect(() => assertTestDataTarget({ ...env, PUBLIC_SUPABASE_URL: prodUrl }, prodUrl, undefined)).toThrow();
    expect(() => assertTestDataTarget({ ...env, CARI_TEST_SUPABASE_REFS: `${TEST},${PROD}` }, testUrl, undefined)).toThrow();
    expect(() => assertTestDataTarget({ ...env, VERCEL_ENV: "production" }, testUrl, undefined)).toThrow();
    expect(() => assertTestDataTarget({ ...env, CARI_PRODUCTION_SUPABASE_REFS: "" }, testUrl, undefined)).toThrow();
    expect(() => assertTestDataTarget(env, testUrl, jwt(PROD))).toThrow();
  });
});
