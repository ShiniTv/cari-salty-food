import { z } from "zod";
import { selectedModifierSchema } from "./modificadores";
import type { CartLineInput, PedidoEstado } from "./orders";

/** Staff marks one or more cart lines as unavailable and asks the customer to respond. */
export const ajusteLineaSchema = z.object({
  index: z.number().int().min(0).max(39),
  motivo: z.string().trim().min(1).max(200),
});

export const staffAjusteRequestSchema = z.object({
  id: z.uuid().optional(),
  codigo: z
    .string()
    .trim()
    .min(1)
    .max(20)
    .optional(),
  lineas: z.array(ajusteLineaSchema).min(1).max(40),
  /** Optional catalog item ids suggested as replacements, keyed by line index (string). */
  sugerencias: z.record(z.string(), z.array(z.string().min(1).max(80)).max(8)).optional(),
  /** When true, also flip `items.disponible = false` for the marked catalog ids. */
  marcar_agotados: z.boolean().optional().default(false),
}).refine((v) => Boolean(v.id || v.codigo), { message: "Indicá id o código del pedido" });

export type StaffAjusteRequest = z.infer<typeof staffAjusteRequestSchema>;

const substituteLineSchema = z.object({
  index: z.number().int().min(0).max(39),
  id: z.string().min(1).max(80),
  qty: z.number().int().min(1).max(50).optional(),
  notes: z.string().max(200).optional(),
  modificadores: z.array(selectedModifierSchema).max(30).optional(),
});

export const clienteAjusteRequestSchema = z.discriminatedUnion("accion", [
  z.object({
    accion: z.literal("quitar"),
    indices: z.array(z.number().int().min(0).max(39)).min(1).max(40),
  }),
  z.object({
    accion: z.literal("sustituir"),
    /** Lines to drop without replacement (optional alongside substitutes). */
    quitar: z.array(z.number().int().min(0).max(39)).max(40).optional(),
    sustituir: z.array(substituteLineSchema).min(1).max(40),
  }),
  z.object({
    accion: z.literal("cancelar"),
    motivo: z.string().trim().max(200).optional(),
  }),
]);

export type ClienteAjusteRequest = z.infer<typeof clienteAjusteRequestSchema>;

export type AjusteLineaStored = {
  index: number;
  id: string;
  titulo: string;
  motivo: string;
};

export type AjusteJson = {
  lineas: AjusteLineaStored[];
  sugerencias?: Record<string, string[]>;
  asked_at: string;
};

export function parseAjusteJson(raw: unknown): AjusteJson | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.lineas) || obj.lineas.length === 0) return null;
  const lineas: AjusteLineaStored[] = [];
  for (const row of obj.lineas) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const index = Number(r.index);
    const id = typeof r.id === "string" ? r.id : "";
    const titulo = typeof r.titulo === "string" ? r.titulo : id;
    const motivo = typeof r.motivo === "string" ? r.motivo : "";
    if (!Number.isInteger(index) || index < 0 || !id) continue;
    lineas.push({ index, id, titulo, motivo: motivo || "No disponible" });
  }
  if (lineas.length === 0) return null;

  let sugerencias: Record<string, string[]> | undefined;
  if (obj.sugerencias && typeof obj.sugerencias === "object" && !Array.isArray(obj.sugerencias)) {
    sugerencias = {};
    for (const [k, v] of Object.entries(obj.sugerencias as Record<string, unknown>)) {
      if (!Array.isArray(v)) continue;
      const ids = v.filter((x): x is string => typeof x === "string" && x.length > 0).slice(0, 8);
      if (ids.length) sugerencias[k] = ids;
    }
    if (Object.keys(sugerencias).length === 0) sugerencias = undefined;
  }

  const asked_at =
    typeof obj.asked_at === "string" && obj.asked_at ? obj.asked_at : new Date().toISOString();

  return { lineas, sugerencias, asked_at };
}

export function buildAjusteJson(
  items: Array<{ id?: string; title?: string }>,
  lineas: Array<{ index: number; motivo: string }>,
  sugerencias?: Record<string, string[]>,
  askedAt = new Date().toISOString(),
): AjusteJson | { ok: false; error: string } {
  const stored: AjusteLineaStored[] = [];
  const seen = new Set<number>();
  for (const line of lineas) {
    if (seen.has(line.index)) return { ok: false, error: `Línea duplicada: ${line.index}` };
    seen.add(line.index);
    const item = items[line.index];
    if (!item) return { ok: false, error: `Ítem inválido en la posición ${line.index + 1}` };
    stored.push({
      index: line.index,
      id: String(item.id || ""),
      titulo: String(item.title || item.id || "Ítem"),
      motivo: line.motivo.trim() || "No disponible",
    });
  }
  if (stored.length === 0) return { ok: false, error: "Marcá al menos un producto" };
  return {
    lineas: stored,
    sugerencias: sugerencias && Object.keys(sugerencias).length ? sugerencias : undefined,
    asked_at: askedAt,
  };
}

/**
 * Apply a customer decision onto the current items_json lines.
 * Returns the next cart lines (not yet recalculated) or a cancel signal.
 */
export function applyClienteAjuste(
  currentLines: CartLineInput[],
  body: ClienteAjusteRequest,
  markedIndices: Set<number>,
):
  | { ok: true; cancel: true; motivo?: string }
  | { ok: true; cancel: false; lines: CartLineInput[] }
  | { ok: false; error: string } {
  if (body.accion === "cancelar") {
    return { ok: true, cancel: true, motivo: body.motivo?.trim() || "Cancelado por el cliente" };
  }

  const drop = new Set<number>();
  if (body.accion === "quitar") {
    for (const i of body.indices) {
      if (!markedIndices.has(i)) {
        return { ok: false, error: `La línea ${i + 1} no está pendiente de ajuste` };
      }
      drop.add(i);
    }
  } else {
    for (const i of body.quitar ?? []) {
      if (!markedIndices.has(i)) {
        return { ok: false, error: `La línea ${i + 1} no está pendiente de ajuste` };
      }
      drop.add(i);
    }
    for (const sub of body.sustituir) {
      if (!markedIndices.has(sub.index)) {
        return { ok: false, error: `La línea ${sub.index + 1} no está pendiente de ajuste` };
      }
      drop.add(sub.index);
    }
  }

  // Every marked line must be resolved (quitar or sustituir).
  for (const idx of markedIndices) {
    if (!drop.has(idx)) {
      return { ok: false, error: "Respondé a todos los productos marcados (quitar o sustituir)" };
    }
  }

  const next: CartLineInput[] = [];
  for (let i = 0; i < currentLines.length; i++) {
    if (drop.has(i)) continue;
    next.push(currentLines[i]!);
  }

  if (body.accion === "sustituir") {
    for (const sub of body.sustituir) {
      const original = currentLines[sub.index];
      next.push({
        id: sub.id,
        qty: sub.qty ?? original?.qty ?? 1,
        notes: sub.notes,
        modificadores: sub.modificadores as CartLineInput["modificadores"],
      });
    }
  }

  return { ok: true, cancel: false, lines: next };
}

/** After a successful customer response, pick the next whole-order estado. */
export function nextEstadoAfterAjuste(
  tipo: string | null | undefined,
  remainingLineCount: number,
): PedidoEstado {
  if (remainingLineCount <= 0) return "cancelado";
  if (tipo === "local") return "en_preparacion";
  return "esperando_pago";
}

export function buildAjusteWhatsAppText(opts: {
  codigo: string;
  portalUrl: string;
  lineas: AjusteLineaStored[];
}): string {
  const list = opts.lineas
    .map((l) => `• ${l.titulo}${l.motivo ? ` (${l.motivo})` : ""}`)
    .join("\n");
  return [
    `Hola, sobre tu pedido ${opts.codigo}:`,
    "",
    "Estos productos no están disponibles ahora:",
    list,
    "",
    `Abrí tu pedido para elegir un cambio o cancelar: ${opts.portalUrl}`,
  ].join("\n");
}
