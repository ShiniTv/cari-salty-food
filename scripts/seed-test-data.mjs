/**
 * Carga datos ficticios en un Supabase local o de pruebas.
 * No copia datos de producción ni borra registros existentes.
 *
 *   node --env-file=.env.test.local scripts/seed-test-data.mjs
 *   node --env-file=.env.test.local scripts/seed-test-data.mjs --yes
 *
 * Con --users y CARI_TEST_USER_PASSWORD crea además cuentas ficticias por rol.
 */
import { createClient } from "@supabase/supabase-js";
import { assertTestDataTarget } from "../src/lib/environmentGuard.mjs";

const url = process.env.PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const apply = process.argv.includes("--yes");
const withUsers = process.argv.includes("--users");

export const fixtures = [
  {
    table: "categorias",
    onConflict: "id",
    rows: [{ id: "prueba-categoria", nombre: "Categoría de prueba", orden: 100 }],
  },
  {
    table: "items",
    onConflict: "id",
    rows: [
      {
        id: "10000000-0000-4000-8000-000000000001",
        categoria: "prueba-categoria",
        titulo: "Hamburguesa ficticia",
        descripcion: "Producto ficticio para pruebas",
        precio: 5,
        disponible: true,
        stock: 50,
      },
      {
        id: "10000000-0000-4000-8000-000000000002",
        categoria: "prueba-categoria",
        titulo: "Bebida ficticia",
        descripcion: "Producto ficticio para pruebas",
        precio: 2,
        disponible: true,
        stock: 50,
      },
    ],
  },
  {
    table: "clientes",
    onConflict: "telefono",
    rows: [{ telefono: "00000000001", nombre: "Cliente Ficticio", notas: "Dato ficticio de pruebas" }],
  },
  {
    table: "cupones",
    onConflict: "codigo",
    rows: [{ codigo: "PRUEBA10", descripcion: "Cupón ficticio", tipo: "pct", valor: 10 }],
  },
  {
    table: "delivery_zonas",
    onConflict: "id",
    rows: [{ id: "prueba-zona", nombre: "Zona ficticia", costo_usd: 1, activa: true, orden: 100 }],
  },
  {
    table: "mesas",
    onConflict: "numero",
    rows: [{ numero: 900, etiqueta: "Mesa ficticia", zona: "salon", capacidad: 4 }],
  },
];

async function main() {
  const target = assertTestDataTarget(process.env, url, key);
  if (!url || !key) throw new Error("Faltan PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY.");

  const password = process.env.CARI_TEST_USER_PASSWORD;
  if (withUsers && (!password || password.length < 12)) {
    throw new Error("--users requiere CARI_TEST_USER_PASSWORD de al menos 12 caracteres.");
  }

  console.log(`Destino de pruebas: ${target}`);
  for (const f of fixtures) console.log(`  ${f.table}: ${f.rows.length} registro(s) ficticio(s)`);
  if (!apply) {
    console.log("Dry run: no se escribió nada. Agregá --yes para cargar los datos.");
    return;
  }

  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  for (const f of fixtures) {
    const { error } = await sb.from(f.table).upsert(f.rows, { onConflict: f.onConflict, ignoreDuplicates: true });
    if (error) throw new Error(`No se pudo cargar ${f.table}: ${error.message}`);
  }

  if (withUsers) {
    const existing = new Map();
    for (let page = 1; ; page++) {
      const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) throw new Error(`No se pudieron leer los usuarios: ${error.message}`);
      for (const user of data.users) existing.set(user.email, user);
      if (data.users.length < 1000) break;
    }

    for (const role of ["gm", "recepcion", "cocina", "mesero", "repartidor", "viewer"]) {
      const email = `prueba-${role}@example.com`;
      let user = existing.get(email);
      if (user) {
        if (user.app_metadata?.cari_test_fixture !== true) {
          throw new Error(`La cuenta ${email} ya existe y no fue creada por este script.`);
        }
        console.log(`  ${email}: ya existe; se conserva`);
        continue;
      }
      const { data, error } = await sb.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        app_metadata: { cari_test_fixture: true },
        user_metadata: { full_name: `Prueba ${role}` },
      });
      if (error || !data.user) throw new Error(`No se pudo crear ${email}: ${error?.message ?? "sin usuario"}`);
      user = data.user;
      const { error: profileError } = await sb
        .from("profiles")
        .upsert({ user_id: user.id, role, display_name: `Prueba ${role}` }, { onConflict: "user_id" });
      if (profileError) throw new Error(`No se pudo asignar el rol de ${email}: ${profileError.message}`);
      console.log(`  ${email}: creada`);
    }
  }

  const bucket = sb.storage.from("payment-proofs");
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJRU5ErkJggg==",
    "base64",
  );
  const { data: listed, error: listError } = await bucket.list("pruebas", { search: "comprobante-ficticio.png" });
  if (listError) throw new Error(`No se pudo leer Storage: ${listError.message}`);
  if (!listed?.some((o) => o.name === "comprobante-ficticio.png")) {
    const { error } = await bucket.upload("pruebas/comprobante-ficticio.png", png, {
      contentType: "image/png",
      upsert: false,
    });
    if (error) throw new Error(`No se pudo subir el archivo ficticio: ${error.message}`);
  }
  console.log("Datos ficticios cargados.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
