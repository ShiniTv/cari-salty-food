/**
 * Ensures GM_TEST_* credentials work: reset password for GM_TEST_EMAIL (or create
 * the user + profiles.role=gm). Writes nothing to stdout except status lines.
 * Loads .env / .env.local; updates .env GM_TEST_PASSWORD in place.
 */
import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { randomBytes } from "node:crypto";

function loadEnv(file) {
  const path = resolve(process.cwd(), file);
  if (!existsSync(path)) return {};
  const map = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    map[m[1]] = v;
    if (!process.env[m[1]]) process.env[m[1]] = v;
  }
  return map;
}

function setEnvKey(file, key, value) {
  const path = resolve(process.cwd(), file);
  if (!existsSync(path)) return false;
  const lines = readFileSync(path, "utf8").split(/\r?\n/);
  let found = false;
  const next = lines.map((line) => {
    if (line.match(new RegExp(`^\\s*${key}\\s*=`))) {
      found = true;
      return `${key}=${value}`;
    }
    return line;
  });
  if (!found) next.push(`${key}=${value}`);
  writeFileSync(path, next.join("\n").replace(/\n+$/, "\n"), "utf8");
  return true;
}

loadEnv(".env");
loadEnv(".env.local");

const URL = process.env.PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const ANON = process.env.PUBLIC_SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const EMAIL = process.env.GM_TEST_EMAIL;

if (!URL || !ANON || !SERVICE || !EMAIL) {
  console.error("FAIL: faltan URL/ANON/SERVICE_ROLE/GM_TEST_EMAIL en .env");
  process.exit(1);
}

const admin = createClient(URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
const password = `CariGmE2E!${randomBytes(9).toString("base64url")}`;

// Find user by email (paginate lightly)
let userId = null;
for (let page = 1; page <= 5 && !userId; page++) {
  const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
  if (error) {
    console.error("FAIL: listUsers", error.message);
    process.exit(1);
  }
  const hit = data.users.find((u) => u.email?.toLowerCase() === EMAIL.toLowerCase());
  if (hit) userId = hit.id;
  if (!data.users.length || data.users.length < 200) break;
}

if (userId) {
  const { error } = await admin.auth.admin.updateUserById(userId, {
    password,
    email_confirm: true,
  });
  if (error) {
    console.error("FAIL: updateUserById", error.message);
    process.exit(1);
  }
  console.log("OK: password reset for existing GM_TEST_EMAIL");
} else {
  const { data, error } = await admin.auth.admin.createUser({
    email: EMAIL,
    password,
    email_confirm: true,
  });
  if (error || !data?.user?.id) {
    console.error("FAIL: createUser", error?.message || "sin user");
    process.exit(1);
  }
  userId = data.user.id;
  console.log("OK: created GM_TEST_EMAIL user");
}

const { error: profileErr } = await admin.from("profiles").upsert({
  user_id: userId,
  role: "gm",
});
if (profileErr) {
  console.error("FAIL: profiles upsert", profileErr.message);
  process.exit(1);
}
console.log("OK: profiles.role = gm");

// Verify password grant works
const anon = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
const { data: session, error: loginErr } = await anon.auth.signInWithPassword({
  email: EMAIL,
  password,
});
if (loginErr || !session?.session) {
  console.error("FAIL: login verify", loginErr?.message || "sin session");
  process.exit(1);
}
console.log("OK: login verified");

setEnvKey(".env", "GM_TEST_PASSWORD", password);
process.env.GM_TEST_PASSWORD = password;
console.log("OK: .env GM_TEST_PASSWORD updated");
