import { z } from "zod";
import { METODOS_PAGO, POS_TIPOS } from "./pos";
import { selectedModifierSchema } from "./modificadores";

export const BORRADOR_TTL_MS = 48 * 60 * 60 * 1000;
const PENDIENTE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const lineaSchema = z.object({
  id: z.string(),
  title: z.string(),
  price: z.number(),
  qty: z.number().int().min(1).max(50),
  notes: z.string().optional(),
  modificadores: z.array(selectedModifierSchema).optional(),
  modificadoresLabels: z.array(z.string()).optional(),
});

export const posBorradorSchema = z.object({
  version: z.literal(1),
  updatedAt: z.number(),
  lines: z.array(lineaSchema).max(100),
  tipo: z.enum(POS_TIPOS),
  retiroTercero: z.boolean(),
  repartoExterno: z.boolean(),
  mesa: z.string(),
  mesaId: z.string(),
  nombre: z.string(),
  telefono: z.string(),
  direccion: z.string(),
  zonaId: z.string(),
  notas: z.string(),
  cobrado: z.boolean(),
  metodoPago: z.enum(METODOS_PAGO),
  pendiente: z.object({
    clave: z.string().regex(/^[A-Za-z0-9_-]{8,128}$/),
    payload: z.record(z.string(), z.unknown()),
  }).nullable(),
});

export type PosBorrador = z.infer<typeof posBorradorSchema>;

export function claveBorradorPos(userId: string): string {
  return `pos-borrador-v1:${userId}`;
}

export function borradorVacio(d: PosBorrador): boolean {
  return !d.pendiente && d.lines.length === 0 && !d.mesa && !d.mesaId && !d.nombre
    && !d.telefono && !d.direccion && !d.notas && !d.cobrado;
}

export function leerBorradorPos(userId: string, now = Date.now()): PosBorrador | null {
  try {
    const key = claveBorradorPos(userId);
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = posBorradorSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      localStorage.removeItem(key);
      return null;
    }
    const ttl = parsed.data.pendiente ? PENDIENTE_TTL_MS : BORRADOR_TTL_MS;
    if (now - parsed.data.updatedAt > ttl) {
      localStorage.removeItem(key);
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

export function guardarBorradorPos(userId: string, draft: PosBorrador): boolean {
  try {
    const key = claveBorradorPos(userId);
    if (borradorVacio(draft)) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

export function borrarBorradorPos(userId: string): void {
  try {
    localStorage.removeItem(claveBorradorPos(userId));
  } catch {
    // Sin almacenamiento persistente.
  }
}

/** Elimina borradores vencidos de cualquier usuario de este dispositivo. */
export function limpiarBorradoresPosVencidos(now = Date.now()): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith("pos-borrador-v1:")) keys.push(key);
    }
    for (const key of keys) leerBorradorPos(key.slice("pos-borrador-v1:".length), now);
  } catch {
    // Sin almacenamiento persistente.
  }
}
