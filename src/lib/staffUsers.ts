import { z } from "zod";
import { STAFF_ROLES } from "./roles";
import { isCleanInstallation } from "./installation";

/** Roles an admin can hand out from the panel. `gm` is deliberately included. */
export const assignableRoleSchema = z.enum(STAFF_ROLES);

export const createStaffUserSchema = z.object({
  // Normalized before validating: Supabase lowercases emails, so accepting `Caja@` and
  // `caja@` as different accounts would only create confusing duplicates.
  email: z.string().trim().toLowerCase().pipe(z.email().max(160)),
  password: z.string().min(8).max(72),
  display_name: z.string().trim().max(80).optional(),
  role: assignableRoleSchema,
  alcance_reparto: z.enum(["local", "externo"]).optional(),
});

export const updateStaffRoleSchema = z.object({
  user_id: z.uuid(),
  role: assignableRoleSchema.optional(),
  display_name: z.string().trim().max(80).nullable().optional(),
  alcance_reparto: z.enum(["local", "externo"]).optional(),
  activa: z.boolean().optional(),
}).refine(
  (v) =>
    v.role !== undefined ||
    v.display_name !== undefined ||
    v.alcance_reparto !== undefined ||
    v.activa !== undefined,
  { message: "Indicá qué campo querés actualizar." },
);

export const deleteStaffUserSchema = z.object({
  user_id: z.uuid(),
});

export type CreateStaffUser = z.infer<typeof createStaffUserSchema>;

export type StaffUserRow = {
  user_id: string;
  email: string | null;
  display_name: string | null;
  role: string;
  alcance_reparto?: "local" | "externo" | null;
  activa?: boolean;
  last_sign_in_at: string | null;
  created_at: string;
};

/**
 * Guards that stop an admin from locking themselves out of the panel. There is no
 * "restore my access" flow short of the Supabase dashboard, so these are hard errors.
 */
export function selfEditError(
  actorId: string,
  targetId: string,
  action: "role" | "delete" | "suspend",
): string | null {
  if (actorId !== targetId) return null;
  if (action === "role") return "No podés cambiar tu propio rol. Pedile a otro administrador que lo haga.";
  if (action === "suspend") return "No podés suspender tu propia cuenta.";
  return "No podés eliminar tu propia cuenta.";
}

/**
 * Blocks removing the last admin. Losing every `gm` means nobody can manage the
 * catalog or promote anyone again.
 */
export function lastAdminError(
  users: { user_id: string; role: string }[],
  targetId: string,
  nextRole: string | null,
): string | null {
  const admins = users.filter((u) => u.role === "gm");
  const targetIsAdmin = admins.some((u) => u.user_id === targetId);
  if (!targetIsAdmin) return null;
  if (nextRole === "gm") return null;
  if (admins.length > 1) return null;
  return "Tiene que quedar al menos un administrador.";
}

/** A readable password for handing over verbally at the counter. */
export function suggestPassword(): string {
  const words = isCleanInstallation()
    ? ["mesa", "plato", "sabor", "papas", "queso", "tocino", "salsa", "brasa"]
    : ["cari", "salty", "burger", "papas", "queso", "tocino", "salsa", "brasa"];
  const bytes = crypto.getRandomValues(new Uint8Array(3));
  const word = words[bytes[0] % words.length];
  const other = words[bytes[1] % words.length];
  const digits = String(1000 + (((bytes[2] << 8) | bytes[0]) % 9000));
  return `${word}-${other}-${digits}`;
}
