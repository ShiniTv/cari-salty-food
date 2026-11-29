import { z } from "zod";

export const modifierOptionSchema = z.object({
  id: z.string().trim().min(1).max(60),
  nombre: z.string().trim().min(1, "Nombre de opción requerido").max(80),
  precio: z.number().min(0, "El precio no puede ser negativo").max(500).default(0),
  disponible: z.boolean().optional().default(true),
});
export type ModifierOption = z.infer<typeof modifierOptionSchema>;

export const modifierGroupSchema = z.object({
  id: z.string().trim().min(1).max(60),
  nombre: z.string().trim().min(1, "Nombre de grupo requerido").max(80),
  requerido: z.boolean().default(false),
  /** Maximum selectable options in this group. 1 = radio (single choice), >1 = checkboxes. */
  max: z.number().int().min(1).max(20).default(1),
  opciones: z.array(modifierOptionSchema).min(1).max(30),
});
export type ModifierGroup = z.infer<typeof modifierGroupSchema>;

export const modifierGroupsSchema = z.array(modifierGroupSchema).max(12);

export const selectedModifierSchema = z.object({
  groupId: z.string().min(1).max(60),
  optionId: z.string().min(1).max(60),
});
export type SelectedModifier = z.infer<typeof selectedModifierSchema>;

/** Safely parses `items.modificadores` from DB jsonb into valid ModifierGroup[]. */
export function parseModifierGroups(raw: unknown): ModifierGroup[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const parsed = modifierGroupsSchema.safeParse(raw);
  return parsed.success ? parsed.data : [];
}

/**
 * Validates a customer's selected modifiers against the authoritative server catalog
 * definition for an item, and returns the server-computed extra USD per unit plus
 * human-readable labels for kitchen/tickets.
 */
export function validateAndPriceModifiers(
  groups: ModifierGroup[],
  selected: SelectedModifier[] | undefined,
):
  | { ok: true; extraUsd: number; labels: string[]; normalized: SelectedModifier[] }
  | { ok: false; error: string } {
  const picks = selected ?? [];
  if (groups.length === 0) {
    return { ok: true, extraUsd: 0, labels: [], normalized: [] };
  }

  const groupMap = new Map(groups.map((g) => [g.id, g]));
  const pickedByGroup = new Map<string, Set<string>>();

  for (const p of picks) {
    const group = groupMap.get(p.groupId);
    if (!group) {
      return { ok: false, error: `Grupo de modificadores no válido: ${p.groupId}` };
    }
    const opt = group.opciones.find((o) => o.id === p.optionId);
    if (!opt) {
      return { ok: false, error: `Opción no válida en ${group.nombre}` };
    }
    if (opt.disponible === false) {
      return { ok: false, error: `Opción agotada: ${opt.nombre}` };
    }
    const set = pickedByGroup.get(group.id) ?? new Set<string>();
    set.add(opt.id);
    pickedByGroup.set(group.id, set);
  }

  let extraUsd = 0;
  const labels: string[] = [];
  const normalized: SelectedModifier[] = [];

  for (const group of groups) {
    const chosen = pickedByGroup.get(group.id) ?? new Set<string>();
    if (group.requerido && chosen.size === 0) {
      return { ok: false, error: `Elegí una opción en "${group.nombre}"` };
    }
    if (chosen.size > group.max) {
      return {
        ok: false,
        error: `Máximo ${group.max} opción${group.max === 1 ? "" : "es"} en "${group.nombre}"`,
      };
    }
    for (const opt of group.opciones) {
      if (!chosen.has(opt.id)) continue;
      extraUsd += Number(opt.precio) || 0;
      labels.push(opt.precio > 0 ? `${opt.nombre} (+$${opt.precio.toFixed(2)})` : opt.nombre);
      normalized.push({ groupId: group.id, optionId: opt.id });
    }
  }

  return {
    ok: true,
    extraUsd: Math.round(extraUsd * 100) / 100,
    labels,
    normalized,
  };
}

/** Merges selected modifier labels with an optional free-text note for display/kitchen. */
export function mergeModifierNotes(labels: string[], freeNote?: string): string | undefined {
  const parts = [...labels];
  const trimmed = freeNote?.trim();
  if (trimmed) parts.push(trimmed);
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

/** Stable key identifying a modifier selection for cart line deduplication. */
export function modifiersKey(selected: SelectedModifier[] | undefined): string {
  if (!selected || selected.length === 0) return "";
  return [...selected]
    .map((s) => `${s.groupId}:${s.optionId}`)
    .sort()
    .join("|");
}
