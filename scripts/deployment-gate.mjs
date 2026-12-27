/**
 * Compuerta opcional para builds de producción en Vercel.
 * Se activa con CARI_VERCEL_CI_GATE=true después de verificar CI.
 * Espera a que CI termine correctamente para el mismo commit.
 */
import { setTimeout as sleep } from "node:timers/promises";
import { isMain } from "./lib/backup-common.mjs";

export function evaluateRuns(runs, sha) {
  const relevant = runs
    .filter((r) => r.head_sha === sha && r.head_branch === "main" && ["push", "workflow_dispatch"].includes(r.event))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  if (!relevant.length) return { state: "pending" };
  const latest = relevant[0];
  if (latest.status !== "completed") return { state: "pending", id: latest.id };
  if (latest.conclusion === "success") return { state: "success", id: latest.id };
  return { state: "failed", id: latest.id, conclusion: latest.conclusion };
}

export async function waitForCi(env = process.env, deps = {}) {
  if (env.CARI_VERCEL_CI_GATE !== "true") return { skipped: true };
  if (env.VERCEL_ENV !== "production") return { skipped: true };

  const fetchFn = deps.fetch || fetch;
  const sleepFn = deps.sleep || sleep;
  const now = deps.now || Date.now;
  const sha = env.VERCEL_GIT_COMMIT_SHA;
  const owner = env.CARI_GITHUB_REPOSITORY?.split("/")[0] || env.VERCEL_GIT_REPO_OWNER;
  const repo = env.CARI_GITHUB_REPOSITORY?.split("/")[1] || env.VERCEL_GIT_REPO_SLUG;

  if (!sha || !/^[a-f0-9]{40}$/i.test(sha) || !owner || !repo) {
    throw new Error("Despliegue bloqueado: no se pudo identificar el commit y el repositorio de GitHub.");
  }

  const timeoutMs = Number(env.CARI_CI_GATE_TIMEOUT_SECONDS || 1800) * 1000;
  const started = now();
  const headers = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "cari-deployment-gate",
  };
  if (env.CARI_GITHUB_TOKEN) headers.Authorization = `Bearer ${env.CARI_GITHUB_TOKEN}`;

  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions`;
  async function get(url) {
    const response = await fetchFn(url, { headers });
    if (!response.ok) {
      if (response.status === 401 || response.status === 403 || response.status === 404) {
        throw new Error(`Despliegue bloqueado: GitHub respondió ${response.status}. Revisá CARI_GITHUB_TOKEN.`);
      }
      return null;
    }
    return response.json();
  }

  while (now() - started < timeoutMs) {
    const data = await get(`${base}/workflows/ci.yml/runs?head_sha=${sha}&per_page=20`);
    const result = evaluateRuns(data?.workflow_runs || [], sha);
    if (result.state === "failed") {
      throw new Error(`Despliegue bloqueado: CI terminó con estado ${result.conclusion}.`);
    }
    if (result.state === "success") {
      const jobs = await get(`${base}/runs/${result.id}/jobs?filter=latest&per_page=100`);
      const gate = jobs?.jobs?.find((job) => job.name === "CI gate");
      if (gate?.conclusion === "success") {
        console.log(`CI aprobado para ${sha}.`);
        return { approved: true };
      }
      if (jobs) throw new Error("Despliegue bloqueado: el trabajo CI gate no terminó correctamente.");
    }
    console.log("Esperando resultado de CI...");
    await sleepFn(env.CARI_GITHUB_TOKEN ? 15000 : 60000);
  }
  throw new Error("Despliegue bloqueado: se agotó el tiempo de espera de CI.");
}

if (isMain(import.meta.url)) {
  waitForCi().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
