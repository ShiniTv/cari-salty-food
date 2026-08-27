import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The staff guard trigger is PL/pgSQL: a reference to a column that does not exist
 * only fails at runtime, and only for non-gm accounts (is_gm() returns early). That
 * combination hides the bug during admin testing and breaks the kitchen instead, so
 * cross-check every `new.<column>` against the schema we declare in TypeScript.
 */
const ROOT = join(import.meta.dirname, "..", "..");

function pedidoColumns(): Set<string> {
  const types = readFileSync(join(ROOT, "src", "lib", "supabase", "database.types.ts"), "utf8");
  const row = types.match(/pedidos: \{\s*Row: \{([\s\S]*?)\};/);
  expect(row, "no pude encontrar el Row de pedidos en database.types.ts").toBeTruthy();
  return new Set(
    [...row![1].matchAll(/^\s*(\w+)\??:/gm)].map((m) => m[1]),
  );
}

function referencedColumns(sql: string, fn: string): string[] {
  const start = sql.indexOf(`function public.${fn}`);
  expect(start, `no encontré la función ${fn}`).toBeGreaterThan(-1);
  const body = sql.slice(start, sql.indexOf("$$;", start));
  return [...new Set([...body.matchAll(/\b(?:new|old)\.(\w+)/g)].map((m) => m[1]))];
}

describe("staff roles migration", () => {
  const sqlV1 = readFileSync(
    join(ROOT, "supabase", "migrations", "20260825000012_staff_roles.sql"),
    "utf8",
  );
  const sqlV2 = readFileSync(
    join(ROOT, "supabase", "migrations", "20260827000013_staff_proofs_and_cocina_guard.sql"),
    "utf8",
  );
  // Latest definition wins for column-guard checks.
  const sqlGuard = sqlV2;

  it("only guards columns that exist on pedidos", () => {
    const columns = pedidoColumns();
    for (const col of referencedColumns(sqlGuard, "pedidos_guard_staff_update")) {
      expect(columns, `pedidos_guard_staff_update referencia new.${col}, que no existe`).toContain(col);
    }
  });

  it("only stamps columns that exist on pedidos", () => {
    const columns = pedidoColumns();
    for (const col of referencedColumns(sqlV1, "pedidos_stamp_estado")) {
      expect(columns, `pedidos_stamp_estado referencia new.${col}, que no existe`).toContain(col);
    }
  });

  it("guards every money column so staff can only move an order along", () => {
    const guarded = referencedColumns(sqlGuard, "pedidos_guard_staff_update");
    for (const col of [
      "total_estimado",
      "subtotal",
      "descuento",
      "descuento_pct",
      "costo_envio",
      "total_bs",
      "items_json",
      "codigo",
    ]) {
      expect(guarded, `falta blindar ${col}`).toContain(col);
    }
  });

  it("blocks cocina from registering payments and jumping estados", () => {
    expect(sqlGuard).toContain("Cocina no puede registrar pagos");
    expect(sqlGuard).toContain("Cocina solo puede avanzar la preparación");
    expect(sqlGuard).toContain("en_preparacion");
    expect(sqlGuard).toContain("metodo_pago");
  });

  it("opens payment-proofs read to is_staff()", () => {
    expect(sqlGuard).toContain("payment_proofs_staff_read");
    expect(sqlGuard).toContain("is_staff()");
  });

  it("keeps the role list in sync with src/lib/roles.ts", () => {
    const roles = readFileSync(join(ROOT, "src", "lib", "roles.ts"), "utf8");
    const declared = [...roles.matchAll(/"(gm|recepcion|cocina|viewer)"/g)].map((m) => m[1]);
    const constraint = sqlV1.match(/profiles_role_check check \(role in \(([^)]+)\)\)/);
    expect(constraint).toBeTruthy();
    for (const role of ["gm", "recepcion", "cocina", "viewer"]) {
      expect(constraint![1]).toContain(`'${role}'`);
      expect(declared).toContain(role);
    }
  });
});
