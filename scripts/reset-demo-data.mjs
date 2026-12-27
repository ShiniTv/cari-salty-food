/**
 * Wipe demo/test data from remote Supabase so the project starts clean:
 * every order (plus its payment proof in storage) and the `e2e-…` artifacts the
 * Playwright suite leaves behind (menu items and media assets).
 *
 * Catalogue, reseñas, site content, rates, profiles and delivery zones are never
 * touched — only orders and test leftovers.
 *
 * Dry run (default, only reports):
 *   node --env-file=.env.local scripts/reset-demo-data.mjs
 * Actually delete:
 *   node --env-file=.env.local scripts/reset-demo-data.mjs --yes
 */
import { createClient } from "@supabase/supabase-js";
import { assertTestDataTarget } from "../src/lib/environmentGuard.mjs";

const url = process.env.PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const apply = process.argv.includes("--yes");

try {
  assertTestDataTarget(process.env, url, key);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Operación bloqueada.");
  process.exit(1);
}

if (!url || !key) {
  console.error("Faltan PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY (hace falta la service role: borra filas).");
  process.exit(1);
}

const sb = createClient(url, key, { auth: { persistSession: false } });

console.log(`project ${new URL(url).hostname.split(".")[0]}`);
console.log(apply ? "modo   BORRADO REAL (--yes)\n" : "modo   dry run (agregá --yes para borrar)\n");

let failed = false;

function fail(step, error) {
  console.error(`  ✗ ${step}: ${error.message}`);
  failed = true;
}

/* ---- 1. Pedidos + comprobantes ---- */

const { data: pedidos, error: pedidosErr } = await sb
  .from("pedidos")
  .select("id, codigo, estado, comprobante_url");

if (pedidosErr) {
  fail("leer pedidos", pedidosErr);
} else {
  const proofs = pedidos.map((p) => p.comprobante_url).filter(Boolean);
  console.log(`pedidos          ${pedidos.length} (${proofs.length} con comprobante)`);

  if (apply) {
    const check = await sb.rpc("ops_limpiar_pedidos_prueba", { p_solo_verificar: true });
    if (check.error) {
      console.error(`  ✗ limpieza bloqueada: ${check.error.message}`);
      console.error("  Ver docs/ENTORNOS.md para habilitar la limpieza en una base de pruebas.");
      process.exit(1);
    }

    if (proofs.length) {
      const { error } = await sb.storage.from("payment-proofs").remove(proofs);
      if (error) fail("borrar comprobantes", error);
      else console.log(`  ✓ ${proofs.length} comprobante(s) borrados de payment-proofs`);
    }

    const { data, error } = await sb.rpc("ops_limpiar_pedidos_prueba", { p_solo_verificar: false });
    if (error) fail("borrar pedidos y pagos", error);
    else console.log(`  ✓ ${data?.pedidos ?? 0} pedido(s) y sus pagos borrados`);
  }
}

/* ---- 2. Ítems de prueba del menú ---- */

const { data: items, error: itemsErr } = await sb
  .from("items")
  .select("id, titulo")
  .like("id", "e2e-%");

if (itemsErr) {
  fail("leer items e2e", itemsErr);
} else {
  console.log(`items e2e-*      ${items.length}${items.length ? ` (${items.map((i) => i.id).join(", ")})` : ""}`);
  if (apply && items.length) {
    const { error } = await sb.from("items").delete().like("id", "e2e-%");
    if (error) fail("borrar items e2e", error);
    else console.log(`  ✓ ${items.length} ítem(s) de prueba borrados`);
  }
}

/* ---- 3. Media de prueba ---- */

const { data: media, error: mediaErr } = await sb
  .from("media_assets")
  .select("id, path")
  .like("path", "%e2e-%");

if (mediaErr) {
  fail("leer media e2e", mediaErr);
} else {
  console.log(`media e2e-*      ${media.length}`);
  if (apply && media.length) {
    const paths = media.map((m) => m.path).filter(Boolean);
    if (paths.length) {
      const { error } = await sb.storage.from("menu-media").remove(paths);
      if (error) fail("borrar archivos de menu-media", error);
    }
    const { error } = await sb
      .from("media_assets")
      .delete()
      .in("id", media.map((m) => m.id));
    if (error) fail("borrar media e2e", error);
    else console.log(`  ✓ ${media.length} archivo(s) de prueba borrados`);
  }
}

console.log(
  failed
    ? "\nTerminó con errores."
    : apply
      ? "\nListo: pedidos y datos de prueba vaciados."
      : "\nDry run: no se borró nada. Volvé a correr con --yes.",
);
process.exit(failed ? 1 : 0);
