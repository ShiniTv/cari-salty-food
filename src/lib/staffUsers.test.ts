import { describe, expect, it } from "vitest";
import {
  createStaffUserSchema,
  lastAdminError,
  selfEditError,
  suggestPassword,
  updateStaffRoleSchema,
} from "./staffUsers";

describe("createStaffUserSchema", () => {
  it("accepts a valid staff account", () => {
    const parsed = createStaffUserSchema.safeParse({
      email: "  Caja@carisaltyfood.com ",
      password: "cari-papas-4821",
      role: "recepcion",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.email).toBe("caja@carisaltyfood.com");
  });

  it("rejects short passwords and bad emails", () => {
    expect(
      createStaffUserSchema.safeParse({ email: "a@b.com", password: "corta", role: "cocina" }).success,
    ).toBe(false);
    expect(
      createStaffUserSchema.safeParse({ email: "no-es-email", password: "larga1234", role: "cocina" }).success,
    ).toBe(false);
  });

  it("rejects roles that do not exist", () => {
    expect(
      createStaffUserSchema.safeParse({ email: "a@b.com", password: "larga1234", role: "admin" }).success,
    ).toBe(false);
  });

  it("requires a uuid when changing a role", () => {
    expect(updateStaffRoleSchema.safeParse({ user_id: "123", role: "gm" }).success).toBe(false);
    expect(
      updateStaffRoleSchema.safeParse({
        user_id: "6f2a1e7c-3b4d-4c5e-9a8b-1d2e3f4a5b6c",
        role: "gm",
      }).success,
    ).toBe(true);
  });
});

describe("selfEditError", () => {
  it("stops an admin from demoting or deleting themselves", () => {
    expect(selfEditError("u1", "u1", "role")).toMatch(/tu propio rol/i);
    expect(selfEditError("u1", "u1", "delete")).toMatch(/tu propia cuenta/i);
  });

  it("allows acting on anyone else", () => {
    expect(selfEditError("u1", "u2", "role")).toBeNull();
    expect(selfEditError("u1", "u2", "delete")).toBeNull();
  });
});

describe("lastAdminError", () => {
  const users = [
    { user_id: "a", role: "gm" },
    { user_id: "b", role: "cocina" },
  ];

  it("blocks demoting or removing the only admin", () => {
    expect(lastAdminError(users, "a", "cocina")).toMatch(/al menos un administrador/i);
    expect(lastAdminError(users, "a", null)).toMatch(/al menos un administrador/i);
  });

  it("allows it once there is a second admin", () => {
    const two = [...users, { user_id: "c", role: "gm" }];
    expect(lastAdminError(two, "a", "cocina")).toBeNull();
    expect(lastAdminError(two, "a", null)).toBeNull();
  });

  it("ignores non-admin targets", () => {
    expect(lastAdminError(users, "b", null)).toBeNull();
    expect(lastAdminError(users, "b", "viewer")).toBeNull();
  });

  it("allows an admin to stay an admin", () => {
    expect(lastAdminError(users, "a", "gm")).toBeNull();
  });
});

describe("suggestPassword", () => {
  it("meets the schema's minimum length", () => {
    for (let i = 0; i < 25; i++) {
      const pw = suggestPassword();
      expect(pw.length).toBeGreaterThanOrEqual(8);
      expect(createStaffUserSchema.safeParse({ email: "a@b.com", password: pw, role: "cocina" }).success).toBe(
        true,
      );
    }
  });
});
