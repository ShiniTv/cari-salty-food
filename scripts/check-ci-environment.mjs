// Comprueba el Supabase usado por las pruebas E2E de CI.
import { assertSupabaseEnvironment, projectList, supabaseProjectId } from "../src/lib/environmentGuard.mjs";

try {
  const env = process.env;
  const url = env.PUBLIC_SUPABASE_URL;
  if (!url) {
    console.log("E2E sin Supabase: se usa el catálogo local.");
  } else {
    const production = projectList(env.CARI_PRODUCTION_SUPABASE_REFS);
    const tests = projectList(env.CARI_TEST_SUPABASE_REFS);
    if (production.includes(supabaseProjectId(url))) {
      throw new Error("CI bloqueado: las pruebas E2E apuntan a Supabase de producción.");
    }
    if (production.length || tests.length) {
      assertSupabaseEnvironment({ ...env, CARI_ENV: "test" });
      console.log("E2E usa un Supabase de pruebas autorizado.");
    } else {
      console.warn("Aviso: configurá CARI_PRODUCTION_SUPABASE_REFS y CARI_TEST_SUPABASE_REFS para aislar las pruebas E2E.");
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
