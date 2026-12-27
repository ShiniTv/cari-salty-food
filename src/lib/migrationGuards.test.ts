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
  const sqlV3 = readFileSync(
    join(ROOT, "supabase", "migrations", "20261128000014_mesero_salon.sql"),
    "utf8",
  );
  const sqlV4 = readFileSync(
    join(ROOT, "supabase", "migrations", "20261128000015_hardening_and_realtime_mesas.sql"),
    "utf8",
  );
  const sqlV5 = readFileSync(
    join(ROOT, "supabase", "migrations", "20261128000016_reparto_pedidos.sql"),
    "utf8",
  );
  const sqlV6 = readFileSync(
    join(ROOT, "supabase", "migrations", "20261129000019_metodos_pago.sql"),
    "utf8",
  );
  const sqlV7 = readFileSync(
    join(ROOT, "supabase", "migrations", "20261130000022_security_hardening.sql"),
    "utf8",
  );
  const sqlRecall = readFileSync(
    join(ROOT, "supabase", "migrations", "20261223000027_cocina_recall.sql"),
    "utf8",
  );
  // Latest definition wins for column-guard checks.
  const sqlGuard = sqlRecall;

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
      "cupon_codigo",
      "cupon_descuento",
      "costo_envio",
      "total_bs",
      "tasa_usd_ves",
      "tasa_usdt_ves",
      "metodo_pago_id",
      "items_json",
      "codigo",
      "pagado_at",
      "preparacion_at",
      "listo_at",
      "asignado_at",
      "recall_at",
    ]) {
      expect(guarded, `falta blindar ${col}`).toContain(col);
    }
  });

  it("reads roles strictly from public.profiles without JWT app_metadata fallback", () => {
    const isGmStart = sqlV7.indexOf("function public.is_gm()");
    const isGmBody = sqlV7.slice(isGmStart, sqlV7.indexOf("$$;", isGmStart));
    expect(isGmBody).not.toContain("app_metadata");
    const isStaffStart = sqlV7.indexOf("function public.is_staff()");
    const isStaffBody = sqlV7.slice(isStaffStart, sqlV7.indexOf("$$;", isStaffStart));
    expect(isStaffBody).not.toContain("app_metadata");
  });

  it("provides atomic RPCs for coupon redemption and courier claiming", () => {
    expect(sqlV7).toContain("function public.redeem_cupon");
    expect(sqlV7).toContain("function public.release_cupon");
    expect(sqlV7).toContain("function public.claim_reparto_pedido");
  });

  it("el claim de reparto exige pago y separa local de externo", () => {
    const sql = readFileSync(join(ROOT, "supabase", "migrations", "20261226000032_delivery_modos.sql"), "utf8");
    expect(sql).toContain("and pagado_at is not null");
    expect(sql).toContain("reparto_modo = 'externo'");
    expect(sql).toContain("alcance_reparto");
    const columns = pedidoColumns();
    for (const col of referencedColumns(sql, "pedidos_guard_entrega")) {
      expect(columns, `pedidos_guard_entrega referencia new.${col}, que no existe`).toContain(col);
    }
  });

  it("blocks cocina from registering payments and jumping estados", () => {
    expect(sqlGuard).toContain("Cocina no puede registrar pagos");
    expect(sqlGuard).toContain("Cocina solo puede avanzar la preparación");
    expect(sqlGuard).toContain("en_preparacion");
    expect(sqlGuard).toContain("metodo_pago");
  });

  it("lets cocina recall a fresh listo and clears the ready clock", () => {
    expect(sqlGuard).toContain("old.estado = 'listo' and new.estado = 'en_preparacion'");
    expect(sqlGuard).toContain("interval '10 minutes'");
    expect(sqlRecall).toContain("new.listo_at := null");
    expect(sqlRecall).toContain("function public.pedidos_recall_clock");
  });

  it("blocks browser cobro and locked caja writes", () => {
    const sql = readFileSync(join(ROOT, "supabase", "migrations", "20261223000031_caja_pin_guard.sql"), "utf8");
    expect(sql).toContain("El cobro pasa por caja");
    expect(sql).toContain("Caja bloqueada. Ingresá el PIN.");
    expect(sql).toContain("caja_desbloqueo");
  });

  it("reads staff_role from profiles only in the PIN migration", () => {
    const sqlPin = readFileSync(join(ROOT, "supabase", "migrations", "20261223000026_caja_pin.sql"), "utf8");
    const start = sqlPin.indexOf("function public.staff_role()");
    const body = sqlPin.slice(start, sqlPin.indexOf("$$;", start));
    expect(body).toContain("public.profiles");
    expect(body).not.toContain("app_metadata");
  });

  it("restricts payment-proofs read to gm and recepcion only", () => {
    expect(sqlV4).toContain("payment_proofs_staff_read");
    expect(sqlV4).toContain("in ('gm', 'recepcion')");
  });

  it("allows service_role and guards canal/proofs in the latest guard trigger", () => {
    expect(sqlGuard).toContain("auth.role() = 'service_role'");
    expect(sqlGuard).toContain("new.canal is distinct from old.canal");
    expect(sqlGuard).toContain("new.comprobante_url is distinct from old.comprobante_url");
  });

  it("restricts mesero in the guard trigger", () => {
    expect(sqlGuard).toContain("Mesero no puede registrar pagos");
    expect(sqlGuard).toContain("Mesero no puede cambiar la mesa del pedido");
    expect(sqlGuard).toContain("Mesero solo puede marcar como entregado un pedido listo");
  });

  it("confines the repartidor to assigned orders and the listo -> en_camino -> entregado line", () => {
    expect(sqlGuard).toContain("Este pedido no está asignado a tu cuenta");
    expect(sqlGuard).toContain("(old.estado = 'listo' and new.estado = 'en_camino')");
    expect(sqlGuard).toContain("(old.estado = 'en_camino' and new.estado = 'entregado')");
    expect(sqlGuard).toContain("Indicá cómo cobraste el pedido antes de marcarlo entregado");
  });

  it("keeps the repartidor out of is_staff() so it cannot read every order", () => {
    expect(sqlV5).toContain("pedidos_repartidor_read");
    expect(sqlV5).not.toMatch(/is_staff\(\)[\s\S]{0,80}repartidor/);
  });

  it("only lets admin and caja assign a courier", () => {
    expect(sqlGuard).toContain("role <> 'recepcion'");
  });

  it("keeps metodos_pago gm-only so bank details are never public", () => {
    expect(sqlV6).toContain("metodos_pago_gm_all");
    expect(sqlV6).toContain("using (public.is_gm())");
    expect(sqlV6).not.toMatch(/metodos_pago[\s\S]{0,120}to anon/);
  });

  it("keeps the role list in sync with src/lib/roles.ts", () => {
    const roles = readFileSync(join(ROOT, "src", "lib", "roles.ts"), "utf8");
    const declared = [...roles.matchAll(/"(gm|recepcion|cocina|mesero|viewer)"/g)].map((m) => m[1]);
    const constraint = sqlV3.match(/profiles_role_check check \(role in \(([^)]+)\)\)/);
    expect(constraint).toBeTruthy();
    for (const role of ["gm", "recepcion", "cocina", "mesero", "viewer"]) {
      expect(constraint![1]).toContain(`'${role}'`);
      expect(declared).toContain(role);
    }
  });
});
