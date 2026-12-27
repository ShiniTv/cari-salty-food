// Prepara cuentas efímeras para las pruebas E2E en el Supabase local de CI.
import fs from "node:fs";
import { randomBytes, createHmac } from "node:crypto";
import { parseEnv } from "node:util";
import { createClient } from "@supabase/supabase-js";

function totp(secret) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of secret.toUpperCase().replace(/=+$/, "")) {
    const value = alphabet.indexOf(c);
    if (value < 0) throw new Error("Secreto TOTP inválido");
    bits += value.toString(2).padStart(5, "0");
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const hash = createHmac("sha1", Buffer.from(bytes)).update(counter).digest();
  const offset = hash[hash.length - 1] & 15;
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, "0");
}

function mask(value) {
  if (value) console.log(`::add-mask::${value}`);
}

async function main() {
  const [statusFile] = process.argv.slice(2);
  if (process.env.GITHUB_ACTIONS !== "true" || !process.env.GITHUB_ENV || !statusFile) {
    throw new Error("Este script solo se ejecuta en GitHub Actions.");
  }
  const s = parseEnv(fs.readFileSync(statusFile, "utf8"));
  const url = s.API_URL;
  const anon = s.ANON_KEY || s.PUBLISHABLE_KEY;
  const service = s.SERVICE_ROLE_KEY || s.SECRET_KEY;
  if (!url || !anon || !service) throw new Error("Faltan datos del Supabase temporal.");
  if (!["127.0.0.1", "localhost"].includes(new URL(url).hostname)) {
    throw new Error("Las pruebas E2E de CI requieren un Supabase local.");
  }
  mask(anon);
  mask(service);

  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url, service, options);
  const password = randomBytes(24).toString("base64url");
  mask(password);
  const gmEmail = "ci-gm@example.com";
  const viewerEmail = "ci-viewer@example.com";

  for (const [email, role] of [[gmEmail, "gm"], [viewerEmail, "viewer"]]) {
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error || !data.user) throw new Error(`No se pudo crear la cuenta ${role}: ${error?.message}`);
    const profile = await admin.from("profiles").upsert(
      { user_id: data.user.id, role, display_name: `CI ${role}` },
      { onConflict: "user_id" },
    );
    if (profile.error) throw new Error(`No se pudo asignar el rol ${role}: ${profile.error.message}`);
  }

  const user = createClient(url, anon, options);
  const login = await user.auth.signInWithPassword({ email: gmEmail, password });
  if (login.error) throw new Error(`No se pudo iniciar sesión: ${login.error.message}`);
  const enrolled = await user.auth.mfa.enroll({ factorType: "totp", friendlyName: "CI" });
  if (enrolled.error) throw new Error(`No se pudo registrar MFA: ${enrolled.error.message}`);
  const secret = enrolled.data.totp.secret;
  mask(secret);
  const verified = await user.auth.mfa.challengeAndVerify({
    factorId: enrolled.data.id,
    code: totp(secret),
  });
  if (verified.error) throw new Error(`No se pudo verificar MFA: ${verified.error.message}`);

  const vars = {
    CARI_ENV: "local",
    PUBLIC_SUPABASE_URL: url,
    SUPABASE_URL: url,
    PUBLIC_SUPABASE_ANON_KEY: anon,
    SUPABASE_SERVICE_ROLE_KEY: service,
    GM_TEST_EMAIL: gmEmail,
    GM_TEST_PASSWORD: password,
    GM_TEST_TOTP_SECRET: secret,
    GM_TEST_VIEWER_EMAIL: viewerEmail,
    GM_TEST_VIEWER_PASSWORD: password,
  };
  fs.appendFileSync(
    process.env.GITHUB_ENV,
    Object.entries(vars).map(([k, v]) => `${k}=${v}\n`).join(""),
  );
  console.log("Supabase temporal y cuentas de prueba preparados.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
