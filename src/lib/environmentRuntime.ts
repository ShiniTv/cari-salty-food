import { assertSupabaseEnvironment, requiresIsolation, type Env } from "./environmentGuard.mjs";

declare const __CARI_BUILD_ENV__: Env | undefined;

function buildEnv(): Env {
  return typeof __CARI_BUILD_ENV__ !== "undefined" ? __CARI_BUILD_ENV__ : {};
}

function runtimeEnv(): Env {
  if (typeof window !== "undefined") return {};
  try {
    return typeof process !== "undefined" && process.env ? process.env : {};
  } catch {
    return {};
  }
}

export function checkSupabaseEnvironment(connection: Env): void {
  const built = buildEnv();
  const runtime = runtimeEnv();

  // La configuración fijada durante el build también protege al navegador.
  assertSupabaseEnvironment({ ...built, ...connection });

  if (requiresIsolation(runtime)) {
    assertSupabaseEnvironment({ ...runtime, ...connection });
  } else if (requiresIsolation(built)) {
    // Si el runtime agrega restricciones, se combinan sin perder las del build.
    const merge = (name: string) =>
      [built[name], runtime[name]].filter((v): v is string => typeof v === "string" && v.trim() !== "").join(",");
    assertSupabaseEnvironment({
      ...built,
      CARI_PRODUCTION_SUPABASE_REFS: merge("CARI_PRODUCTION_SUPABASE_REFS"),
      ...connection,
    });
  }
}
