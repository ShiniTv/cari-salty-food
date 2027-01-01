/**
 * Asistente de provisión de cliente nuevo (dry-run por defecto).
 *
 * Uso:
 *   npm run provision:client -- --nombre "Burger XYZ" --dominio https://burgerxyz.vercel.app --owner-email dueno@burgerxyz.com --control proveedor
 *
 * Con --yes (y SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY en el entorno):
 *   Invita al dueño vía Supabase Auth Admin API y asigna profiles.role = 'gm'
 *   (sin setear app_metadata.role, siguiendo la convención de seguridad del proyecto).
 */
import { createClient } from "@supabase/supabase-js";
import {
  buildVercelEnvTemplate,
  parseProvisionArgs,
  validateProvisionArgs,
} from "./lib/provision-client.mjs";

const USAGE = `Uso:
  npm run provision:client -- \\
    --nombre "Nombre del Local" \\
    --dominio https://cliente.vercel.app \\
    --owner-email dueno@cliente.com \\
    [--control proveedor|cliente] \\
    [--supabase-url https://<ref>.supabase.co] \\
    [--plantilla todo|restaurante|dark_kitchen|mostrador] \\
    [--yes]
`;

async function inviteOwner(args) {
  const url = args.supabaseUrl || process.env.SUPABASE_URL || process.env.PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    console.log("\n[AVISO] Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en el entorno.");
    console.log("        No se creó la cuenta del dueño automáticamente.");
    return;
  }

  const supabase = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: inviteData, error: inviteErr } = await supabase.auth.admin.inviteUserByEmail(
    args.ownerEmail,
  );
  let userId = inviteData?.user?.id ?? null;

  if (inviteErr) {
    // Si el usuario ya existía, lo buscamos para asignar profiles.role = 'gm'
    const { data: listData, error: listErr } = await supabase.auth.admin.listUsers({
      page: 1,
      perPage: 200,
    });
    if (listErr) throw new Error(`No pudimos invitar ni buscar al dueño: ${inviteErr.message}`);
    const existing = listData?.users?.find(
      (u) => (u.email || "").toLowerCase() === args.ownerEmail,
    );
    if (!existing) throw new Error(`Error invitando al dueño: ${inviteErr.message}`);
    userId = existing.id;
    console.log(`\n[OK] El usuario ${args.ownerEmail} ya existía (id=${userId}).`);
  } else {
    console.log(`\n[OK] Invitación enviada a ${args.ownerEmail} (id=${userId}).`);
  }

  const { error: profErr } = await supabase
    .from("profiles")
    .upsert({ user_id: userId, role: "gm" }, { onConflict: "user_id" });
  if (profErr) {
    throw new Error(`No pudimos asignar role='gm' en public.profiles: ${profErr.message}`);
  }
  console.log("[OK] Rol 'gm' asignado en public.profiles (sin app_metadata.role).");
}

async function main() {
  const args = parseProvisionArgs(process.argv.slice(2));
  if (args.help) {
    console.log(USAGE);
    return;
  }

  const errors = validateProvisionArgs(args);
  if (errors.length > 0) {
    console.error("Errores en los argumentos:\n" + errors.map((e) => `  - ${e}`).join("\n"));
    console.error("\n" + USAGE);
    process.exit(1);
  }

  console.log("=== Plan de provisión — Cliente nuevo ===");
  console.log(`Nombre:    ${args.nombre}`);
  console.log(`Dominio:   ${args.dominio}`);
  console.log(`Dueño:     ${args.ownerEmail}`);
  console.log(`Control:   ${args.control}`);
  console.log(`Plantilla: ${args.plantilla}`);
  console.log(`Modo:      ${args.yes ? "EJECUCIÓN (--yes)" : "SIMULACIÓN (dry-run)"}`);

  console.log("\n1) Comando para instalar esquema limpio:");
  console.log(
    `   npm run install:business -- --db "<POSTGRES_URL>" --nombre "${args.nombre}" --dominio "${args.dominio}" --control ${args.control} --confirm "<host>" --yes`,
  );

  console.log("\n2) Variables de entorno listas para Vercel:");
  console.log(buildVercelEnvTemplate(args));

  if (args.control === "cliente") {
    console.log("\n[NOTA] Con --control cliente, el cliente controla Supabase; no se recomienda usar suscripciones restringidas.");
  }

  if (args.yes) {
    await inviteOwner(args);
  } else {
    console.log("\n3) Para invitar al dueño y asignarle rol 'gm' automáticamente, repetí con --yes");
    console.log("   teniendo SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en el entorno.");
  }

  console.log("\n4) Post-deploy en el panel:");
  console.log(`   - Entrar a ${args.dominio}/gm, activar MFA (2 pasos)`);
  console.log("   - Ir a Administración → Instalación (N) y revisar 'Salud del entorno (post-deploy)'");
  console.log(`   - En Módulos (H), aplicar plantilla rápida: ${args.plantilla}`);
  console.log("   - Completar marca, pagos, catálogo CSV, probar y publicar.");
}

main().catch((err) => {
  console.error("Error en provision:client:", err instanceof Error ? err.message : err);
  process.exit(1);
});
