import { describe, expect, it } from "vitest";
import {
  ALL_PERMISO_KEYS,
  createRoleSchema,
  DEFAULT_ROLE_DEFINITIONS,
  defaultPermissionsForRole,
  hasPermission,
  sanitizePermisos,
  validateRoleInvariants,
} from "./permisos";

describe("permisos y roles", () => {
  it("el rol gm incluye todos los permisos y requiere MFA", () => {
    const gm = DEFAULT_ROLE_DEFINITIONS.find((r) => r.slug === "gm");
    expect(gm).toBeDefined();
    expect(gm?.requiere_mfa).toBe(true);
    expect(gm?.es_sistema).toBe(true);
    expect(gm?.permisos.length).toBe(ALL_PERMISO_KEYS.length);
  });

  it("defaultPermissionsForRole refleja los límites operativos de cada rol", () => {
    const cocina = defaultPermissionsForRole("cocina");
    expect(hasPermission(cocina, "cocina.avanzar")).toBe(true);
    expect(hasPermission(cocina, "pedidos.cobrar")).toBe(false);
    expect(hasPermission(cocina, "menu.editar")).toBe(false);

    const recepcion = defaultPermissionsForRole("recepcion");
    expect(hasPermission(recepcion, "pedidos.cobrar")).toBe(true);
    expect(hasPermission(recepcion, "caja.abrir_cerrar")).toBe(true);
    expect(hasPermission(recepcion, "roles.gestionar")).toBe(false);

    const viewer = defaultPermissionsForRole("viewer");
    expect(viewer).toEqual([]);
  });

  it("sanitizePermisos descarta claves desconocidas y duplicadas", () => {
    const clean = sanitizePermisos(["pedidos.leer", "inventado.x", "pedidos.leer", "menu.editar"]);
    expect(clean).toEqual(["pedidos.leer", "menu.editar"]);
  });

  it("protege las invariantes del rol Administrador (gm)", () => {
    expect(
      validateRoleInvariants({
        slug: "gm",
        requiere_mfa: false,
        activo: true,
        permisos: ALL_PERMISO_KEYS,
      }).ok,
    ).toBe(false);

    expect(
      validateRoleInvariants({
        slug: "gm",
        requiere_mfa: true,
        activo: false,
        permisos: ALL_PERMISO_KEYS,
      }).ok,
    ).toBe(false);

    expect(
      validateRoleInvariants({
        slug: "gm",
        requiere_mfa: true,
        activo: true,
        permisos: ALL_PERMISO_KEYS.filter((k) => k !== "roles.gestionar"),
      }).ok,
    ).toBe(false);

    expect(
      validateRoleInvariants({
        slug: "gm",
        requiere_mfa: true,
        activo: true,
        permisos: ALL_PERMISO_KEYS,
      }).ok,
    ).toBe(true);
  });

  it("valida identificadores de roles personalizados con createRoleSchema", () => {
    expect(
      createRoleSchema.safeParse({
        slug: "cajero_senior",
        nombre: "Cajero senior",
        home_route: "/pos",
        permisos: ["pedidos.leer", "pedidos.cobrar"],
      }).success,
    ).toBe(true);

    expect(
      createRoleSchema.safeParse({
        slug: "INVALIDO-123",
        nombre: "Malo",
      }).success,
    ).toBe(false);
  });
});
