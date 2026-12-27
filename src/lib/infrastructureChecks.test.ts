import { describe, expect, it } from "vitest";
import { analyzeMigration } from "../../scripts/check-migrations.mjs";
import { evaluateRuns, waitForCi } from "../../scripts/deployment-gate.mjs";

describe("compatibilidad de migraciones", () => {
  it("acepta cambios aditivos", () => {
    const result = analyzeMigration(
      "nueva.sql",
      `create table public.nueva (id uuid primary key);
       alter table public.items add column nota text;
       alter table public.items add column activo boolean not null default true;
       -- drop table public.items;
       drop policy if exists p on public.items;`,
    );
    expect(result.errors).toEqual([]);
  });

  it("detecta cambios incompatibles", () => {
    for (const sql of [
      "alter table public.items drop column titulo;",
      "alter table public.items rename column titulo to nombre;",
      "alter table public.items alter column precio type text;",
      "alter table public.items add column obligatorio text not null;",
      "drop table public.items;",
    ]) {
      expect(analyzeMigration("nueva.sql", sql).errors.length).toBeGreaterThan(0);
    }
  });

  it("permite una excepción documentada", () => {
    const result = analyzeMigration(
      "nueva.sql",
      "-- compatibilidad: excepcion - columna retirada en la versión anterior\nalter table public.items drop column vieja;",
    );
    expect(result.errors).toEqual([]);
    expect(result.warnings.length).toBeGreaterThan(0);
  });
});

describe("compuerta de despliegue", () => {
  const sha = "a".repeat(40);
  const run = (conclusion: string | null, status = "completed") => ({
    id: 1,
    head_sha: sha,
    head_branch: "main",
    event: "push",
    status,
    conclusion,
    created_at: "2026-12-27T00:00:00Z",
  });

  it("no afecta los builds si no está activada", async () => {
    await expect(waitForCi({ VERCEL_ENV: "production" })).resolves.toEqual({ skipped: true });
  });

  it("evalúa solo el commit correspondiente", () => {
    expect(evaluateRuns([run("success")], sha).state).toBe("success");
    expect(evaluateRuns([run("failure")], sha).state).toBe("failed");
    expect(evaluateRuns([run(null, "in_progress")], sha).state).toBe("pending");
    expect(evaluateRuns([run("success")], "b".repeat(40)).state).toBe("pending");
  });

  it("aprueba o bloquea según el resultado de CI", async () => {
    const env = {
      CARI_VERCEL_CI_GATE: "true",
      VERCEL_ENV: "production",
      VERCEL_GIT_COMMIT_SHA: sha,
      CARI_GITHUB_REPOSITORY: "owner/repo",
    };
    const fake = (conclusion: string) => async (url: string) => ({
      ok: true,
      json: async () =>
        url.includes("/workflows/")
          ? { workflow_runs: [run(conclusion)] }
          : { jobs: [{ name: "CI gate", conclusion }] },
    });
    await expect(waitForCi(env, { fetch: fake("success") })).resolves.toEqual({ approved: true });
    await expect(waitForCi(env, { fetch: fake("failure") })).rejects.toThrow(/bloqueado/);
    await expect(waitForCi({ ...env, VERCEL_GIT_COMMIT_SHA: "" })).rejects.toThrow(/bloqueado/);
  });
});
