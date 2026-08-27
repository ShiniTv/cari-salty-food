/**
 * Verifies post-migration staff guards against a live Supabase project:
 * 1) cocina cannot mark paid / jump estados
 * 2) cocina can advance pagado → en_preparacion → listo
 * 3) is_staff() can createSignedUrl on payment-proofs
 *
 * Loads .env (never prints secrets). Creates a temporary cocina user + pedido,
 * then cleans both up.
 */
import { createClient } from "@supabase/supabase-js";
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

const URL = process.env.PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const ANON = process.env.PUBLIC_SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!URL || !ANON || !SERVICE) {
  console.error("FAIL: faltan PUBLIC_SUPABASE_URL / PUBLIC_SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const admin = createClient(URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
const stamp = Date.now().toString(36);
const email = `e2e-cocina-${stamp}@cari.test`;
const password = `CariE2E!${stamp}`;
const codigo = `CARI-${stamp.slice(-4).toUpperCase()}`;

const results = [];
function ok(name, detail = "") {
  results.push({ name, pass: true, detail });
  console.log(`PASS  ${name}${detail ? ` — ${detail}` : ""}`);
}
function fail(name, detail) {
  results.push({ name, pass: false, detail });
  console.error(`FAIL  ${name} — ${detail}`);
}

let userId = null;
let pedidoId = null;
let proofPath = null;

try {
  // --- temp cocina account ---
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (createErr || !created?.user?.id) throw new Error(`createUser: ${createErr?.message || "sin user"}`);
  userId = created.user.id;

  const { error: profileErr } = await admin.from("profiles").upsert({
    user_id: userId,
    role: "cocina",
  });
  if (profileErr) throw new Error(`profiles upsert: ${profileErr.message}`);

  // --- pedido in kitchen queue ---
  const { data: pedido, error: pedidoErr } = await admin
    .from("pedidos")
    .insert({
      codigo,
      estado: "pagado",
      canal: "pos",
      tipo: "local",
      nombre_cliente: "E2E cocina guard",
      telefono: "0000000",
      items_json: [{ id: "e2e", title: "E2E", qty: 1, price: 1 }],
      total_estimado: 1,
      subtotal: 1,
      descuento: 0,
      descuento_pct: 0,
      costo_envio: 0,
    })
    .select("id, codigo, estado")
    .single();
  if (pedidoErr || !pedido) throw new Error(`insert pedido: ${pedidoErr?.message || "sin row"}`);
  pedidoId = pedido.id;
  ok("pedido de prueba creado", codigo);

  // --- tiny proof object for storage policy ---
  // Minimal 1x1 JPEG (bucket only allows image/pdf mime types)
  proofPath = `${codigo}/e2e-guard.jpg`;
  const jpeg = Buffer.from(
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAn/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAGcP//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAQUCf//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQMBAT8Bf//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQIBAT8Bf//Z",
    "base64",
  );
  const { error: upErr } = await admin.storage.from("payment-proofs").upload(proofPath, jpeg, {
    contentType: "image/jpeg",
    upsert: true,
  });
  if (upErr) throw new Error(`upload proof: ${upErr.message}`);

  await admin.from("pedidos").update({ comprobante_url: proofPath }).eq("id", pedidoId);

  // --- cocina session (anon key + password grant) ---
  const cocina = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: session, error: loginErr } = await cocina.auth.signInWithPassword({ email, password });
  if (loginErr || !session?.session) throw new Error(`login cocina: ${loginErr?.message || "sin session"}`);

  // Deny: jump to cancelado
  {
    const { error } = await cocina.from("pedidos").update({ estado: "cancelado" }).eq("id", pedidoId);
    if (error) ok("cocina NO puede cancelar", error.message.slice(0, 80));
    else fail("cocina NO puede cancelar", "el update pasó (RLS/trigger no bloqueó)");
  }

  // Deny: mark metodo_pago
  {
    const { error } = await cocina
      .from("pedidos")
      .update({ metodo_pago: "efectivo" })
      .eq("id", pedidoId);
    if (error) ok("cocina NO puede registrar pago", error.message.slice(0, 80));
    else fail("cocina NO puede registrar pago", "el update pasó");
  }

  // Allow: pagado → en_preparacion
  {
    const { data, error } = await cocina
      .from("pedidos")
      .update({ estado: "en_preparacion" })
      .eq("id", pedidoId)
      .select("estado")
      .maybeSingle();
    if (!error && data?.estado === "en_preparacion") ok("cocina avanza a en_preparacion");
    else fail("cocina avanza a en_preparacion", error?.message || `estado=${data?.estado}`);
  }

  // Allow: en_preparacion → listo
  {
    const { data, error } = await cocina
      .from("pedidos")
      .update({ estado: "listo" })
      .eq("id", pedidoId)
      .select("estado")
      .maybeSingle();
    if (!error && data?.estado === "listo") ok("cocina avanza a listo");
    else fail("cocina avanza a listo", error?.message || `estado=${data?.estado}`);
  }

  // Deny: listo → entregado
  {
    const { error } = await cocina.from("pedidos").update({ estado: "entregado" }).eq("id", pedidoId);
    if (error) ok("cocina NO puede marcar entregado", error.message.slice(0, 80));
    else fail("cocina NO puede marcar entregado", "el update pasó");
  }

  // Storage: cocina (is_staff) can signed-URL the proof
  {
    const { data, error } = await cocina.storage.from("payment-proofs").createSignedUrl(proofPath, 60);
    if (!error && data?.signedUrl) ok("staff puede firmar URL de comprobante");
    else fail("staff puede firmar URL de comprobante", error?.message || "sin signedUrl");
  }
} catch (err) {
  fail("setup/run", err instanceof Error ? err.message : String(err));
} finally {
  if (proofPath) {
    await admin.storage.from("payment-proofs").remove([proofPath]).catch(() => {});
  }
  if (pedidoId) {
    await admin.from("pedidos").delete().eq("id", pedidoId);
  }
  if (userId) {
    await admin.auth.admin.deleteUser(userId);
  }
}

const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
