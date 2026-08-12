/**
 * Apply Instagram reseñas to remote Supabase (PostgREST).
 * Usage: node --env-file=.env.local scripts/apply-resenas-instagram.mjs
 */
import { createClient } from "@supabase/supabase-js";

const url = process.env.PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.PUBLIC_SUPABASE_ANON_KEY;

if (!url || !key) {
  console.error("Missing PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const usingService = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
console.log("project", new URL(url).hostname.split(".")[0]);
console.log("auth", usingService ? "service_role" : "anon");

const sb = createClient(url, key, { auth: { persistSession: false } });

const LEGACY = ["@sofi.comeria", "@alejandro.apure", "@losmarquitosve"];
const IG = [
  {
    autor: "@anareina44",
    texto: "Las mejores hamburguesas del mundo 🤤🔥",
    estrellas: 5,
    destacado: true,
  },
  {
    autor: "@marionnyg",
    texto: "Las mejores 😍🔥🤤",
    estrellas: 5,
    destacado: true,
  },
  {
    autor: "@isaacphotooo",
    texto: "Se puede pedir una burger así de grande?! 🔥😍",
    estrellas: 5,
    destacado: true,
  },
  {
    autor: "@maylis.jazpe",
    texto: "Para una hamburguesa tan grande merece un mordisco más grande y no lo pienso discutir. 😂",
    estrellas: 5,
    destacado: false,
  },
  {
    autor: "@marionnyg",
    texto: "No me importa nada 😂 yo voy derechito por mi Burguer 😌😍",
    estrellas: 5,
    destacado: false,
  },
  {
    autor: "@mariex_2",
    texto: "Dios mío por Dios, qué pecado 😢… Y uno comiendo arepa",
    estrellas: 5,
    destacado: false,
  },
];

const { data: before, error: beforeErr } = await sb
  .from("resenas")
  .select("id, autor, texto, activo");
if (beforeErr) {
  console.error("list failed:", beforeErr.message);
  process.exit(1);
}

const emptyIds = (before || [])
  .filter((r) => !(r.texto || "").trim())
  .map((r) => r.id);
const legacyIds = (before || [])
  .filter((r) => LEGACY.includes((r.autor || "").trim()))
  .map((r) => r.id);
const deactivate = [...new Set([...emptyIds, ...legacyIds])];

if (deactivate.length) {
  const { error } = await sb.from("resenas").update({ activo: false }).in("id", deactivate);
  if (error) {
    console.error("deactivate failed:", error.message);
    process.exit(1);
  }
  console.log("deactivated", deactivate.length);
} else {
  console.log("deactivated 0");
}

const existing = new Set(
  (before || []).map((r) => `${(r.autor || "").trim()}|${(r.texto || "").trim()}`),
);
const toInsert = IG.filter((r) => !existing.has(`${r.autor}|${r.texto}`)).map((r) => ({
  ...r,
  activo: true,
}));

if (toInsert.length) {
  const { error } = await sb.from("resenas").insert(toInsert);
  if (error) {
    console.error("insert failed:", error.message);
    process.exit(1);
  }
  console.log("inserted", toInsert.length);
} else {
  console.log("inserted 0 (already present)");
}

const { data: after, error: afterErr } = await sb
  .from("resenas")
  .select("autor, texto, activo, destacado")
  .eq("activo", true)
  .order("destacado", { ascending: false });
if (afterErr) {
  console.error("verify failed:", afterErr.message);
  process.exit(1);
}

console.log(
  "active",
  (after || []).map((r) => ({
    autor: r.autor,
    texto: (r.texto || "").slice(0, 48),
    destacado: r.destacado,
  })),
);
