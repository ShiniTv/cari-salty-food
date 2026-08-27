/**
 * Loads .env into process.env (without printing) and runs Playwright staff E2E.
 */
import { spawn } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

function loadEnv(file) {
  const path = resolve(process.cwd(), file);
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (!process.env[m[1]]) process.env[m[1]] = v;
  }
}

loadEnv(".env");
loadEnv(".env.local");

const missing = ["GM_TEST_EMAIL", "GM_TEST_PASSWORD", "SUPABASE_SERVICE_ROLE_KEY"].filter(
  (k) => !process.env[k],
);
if (missing.length) {
  console.error(`Faltan en .env: ${missing.join(", ")}`);
  process.exit(1);
}

const child = spawn(
  "npx",
  ["playwright", "test", "--project=chromium", "tests/staff.spec.ts"],
  { stdio: "inherit", shell: true, env: process.env },
);
child.on("exit", (code) => process.exit(code ?? 1));
