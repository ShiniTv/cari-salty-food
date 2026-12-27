import fs from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import { neutralizeBuildOutput } from "./lib/clean-build.mjs";

const root = process.cwd();
const fileEnv = {};
for (const name of [".env", ".env.local", ".env.production", ".env.production.local"]) {
  const file = path.join(root, name);
  if (fs.existsSync(file)) Object.assign(fileEnv, parseEnv(fs.readFileSync(file, "utf8")));
}
const mode = (process.env.PUBLIC_CARI_INSTALLATION || fileEnv.PUBLIC_CARI_INSTALLATION || "").trim();
if (mode && mode !== "cari") {
  for (const dir of ["dist/client", ".vercel/output/static"]) {
    neutralizeBuildOutput(path.join(root, dir));
  }
  console.log("Archivos públicos neutralizados para la instalación limpia.");
}
