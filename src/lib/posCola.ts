import { z } from "zod";
import { POS_TIPOS } from "./pos";

/**
 * Pedidos tomados en caja sin conexión. Cada pedido ocupa su propia clave de
 * localStorage para que dos pestañas no se pisen. La clave de idempotencia se
 * fija al guardarlo y no cambia nunca, así un reintento no crea duplicados.
 */
const PREFIX = "pos-cola-v1:";
export const COLA_MAX = 200;
/** Pasado este plazo el pedido espera una confirmación manual antes de enviarse. */
export const COLA_AUTO_MS = 12 * 60 * 60 * 1000;

/** Datos del envío diferido. Quedan fuera del resumen de idempotencia. */
export const envioDiferidoSchema = z.object({
  tomado_at: z.iso.datetime(),
  referencia: z.string().regex(/^SC-[A-Z0-9]{4}$/),
  /** Solo sirve para detener el envío si cambió el precio; el servidor recalcula el total. */
  total_esperado: z.number().finite().min(0).max(1_000_000),
});
export type EnvioDiferido = z.infer<typeof envioDiferidoSchema>;

const pedidoSchema = z.object({
  version: z.literal(1),
  clave: z.string().regex(/^[A-Za-z0-9_-]{8,128}$/),
  referencia: z.string(),
  creadoAt: z.number(),
  payload: z.record(z.string(), z.unknown()),
  tipo: z.enum(POS_TIPOS),
  destino: z.string(),
  cobrado: z.boolean(),
  metodoPago: z.string().nullable(),
  total: z.number(),
  totalAceptado: z.number().optional(),
  lines: z.array(z.object({
    id: z.string(),
    title: z.string(),
    price: z.number(),
    qty: z.number(),
    notes: z.string().optional(),
    modificadoresLabels: z.array(z.string()).optional(),
  })),
  /** Hubo al menos un intento sin respuesta definitiva. */
  incierto: z.boolean(),
  aprobado: z.boolean().optional(),
  rechazo: z.object({ error: z.string(), totalActual: z.number().optional() }).nullable(),
});
export type PedidoEnCola = z.infer<typeof pedidoSchema>;

export type ResultadoEnvio =
  | { ok: true; codigo: string; total?: number }
  | { ok: false; error: string; status?: number; totalActual?: number };

export function referenciaLocal(clave: string): string {
  return `SC-${clave.replace(/[^a-zA-Z0-9]/g, "").slice(-4).toUpperCase().padStart(4, "0")}`;
}

export function notaEnvioDiferido(notas: string | null | undefined, envio: EnvioDiferido | null): string | null {
  const base = notas?.trim() || "";
  if (!envio) return base || null;
  const hora = new Intl.DateTimeFormat("es-VE", {
    timeZone: "America/Caracas", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(new Date(envio.tomado_at));
  const marca = `[Tomado sin conexión ${hora} · ${envio.referencia}]`;
  return base ? `${marca} ${base}` : marca;
}

export function totalCambio(esperado: number, actual: number): boolean {
  return Math.abs(Math.round(esperado * 100) - Math.round(actual * 100)) > 1;
}

function prefijo(userId: string) {
  return `${PREFIX}${userId}:`;
}

export function esClaveCola(key: string | null, userId: string): boolean {
  return key === null || key.startsWith(prefijo(userId));
}

export function leerCola(userId: string): PedidoEnCola[] {
  const out: PedidoEnCola[] = [];
  try {
    const p = prefijo(userId);
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(p)) continue;
      const item = leerPedidoCola(userId, key.slice(p.length));
      if (item) out.push(item);
    }
  } catch {
    // Sin almacenamiento disponible no hay cola.
  }
  return out.sort((a, b) => a.creadoAt - b.creadoAt || a.clave.localeCompare(b.clave));
}

export function leerPedidoCola(userId: string, clave: string): PedidoEnCola | null {
  try {
    const raw = localStorage.getItem(prefijo(userId) + clave);
    if (!raw) return null;
    const parsed = pedidoSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function guardarPedidoCola(userId: string, item: PedidoEnCola): boolean {
  try {
    localStorage.setItem(prefijo(userId) + item.clave, JSON.stringify(item));
    return true;
  } catch {
    return false;
  }
}

export function encolarPedido(userId: string, item: PedidoEnCola): { ok: true } | { ok: false; error: string } {
  if (!leerPedidoCola(userId, item.clave) && leerCola(userId).length >= COLA_MAX) {
    return { ok: false, error: "Hay demasiados pedidos sin enviar en este dispositivo. Recuperá la conexión antes de seguir." };
  }
  if (!guardarPedidoCola(userId, item)) {
    return { ok: false, error: "Este navegador no permite guardar el pedido. Anotalo en papel o reintentá cuando vuelva la conexión." };
  }
  return { ok: true };
}

export function quitarPedidoCola(userId: string, clave: string): void {
  try {
    localStorage.removeItem(prefijo(userId) + clave);
  } catch {
    // Si no se borra, el próximo envío con la misma clave devuelve el mismo pedido.
  }
}

export function requiereRevision(item: PedidoEnCola, now = Date.now()): boolean {
  return Boolean(item.rechazo) || (!item.aprobado && now - item.creadoAt > COLA_AUTO_MS);
}

export function cuerpoEnvioDiferido(item: PedidoEnCola): Record<string, unknown> {
  const envio: EnvioDiferido = {
    tomado_at: new Date(item.creadoAt).toISOString(),
    referencia: item.referencia,
    total_esperado: item.totalAceptado ?? item.total,
  };
  return { ...item.payload, envio_diferido: envio };
}

/** Unidades reservadas por pedidos que todavía no llegaron al servidor. */
export function stockReservado(cola: PedidoEnCola[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const item of cola) {
    if (item.rechazo) continue;
    for (const l of item.lines) map.set(l.id, (map.get(l.id) ?? 0) + l.qty);
  }
  return map;
}

export type Clasificacion = "reintentar" | "sesion" | "rechazo";

export function clasificarFallo(status: number | undefined): Clasificacion {
  if (status === undefined || status >= 500 || status === 408 || status === 429 || (status >= 200 && status < 300)) {
    return "reintentar";
  }
  return status === 401 || status === 403 || status === 423 ? "sesion" : "rechazo";
}

export interface ResumenSincronizacion {
  enviados: { item: PedidoEnCola; codigo: string }[];
  rechazados: number;
  detenido: { motivo: "reintentar" | "sesion"; error: string; status?: number } | null;
}

/** Envía en orden. Se detiene ante un fallo temporal para conservar el orden de llegada. */
export async function sincronizarCola(
  userId: string,
  enviar: (item: PedidoEnCola) => Promise<ResultadoEnvio>,
  opts: { now?: () => number; seguir?: () => boolean; onCambio?: () => void } = {},
): Promise<ResumenSincronizacion> {
  const resumen: ResumenSincronizacion = { enviados: [], rechazados: 0, detenido: null };
  const now = opts.now ?? Date.now;
  for (const { clave } of leerCola(userId)) {
    if (opts.seguir && !opts.seguir()) break;
    const item = leerPedidoCola(userId, clave);
    if (!item || requiereRevision(item, now())) continue;

    // Se marca antes de enviar: si la pestaña se cierra a mitad, queda como incierto.
    const enVuelo = { ...item, incierto: true };
    if (!guardarPedidoCola(userId, enVuelo)) {
      resumen.detenido = { motivo: "reintentar", error: "No se pudo actualizar la cola en este navegador" };
      break;
    }
    let r: ResultadoEnvio;
    try {
      r = await enviar(enVuelo);
    } catch {
      r = { ok: false, error: "Sin conexión con el servidor" };
    }
    if (r.ok) {
      quitarPedidoCola(userId, clave);
      resumen.enviados.push({ item, codigo: r.codigo });
      opts.onCambio?.();
      continue;
    }
    const tipo = clasificarFallo(r.status);
    if (tipo === "rechazo") {
      // Otras validaciones ocurren antes de buscar la clave; el cambio de precio se revisa después.
      const incierto = item.incierto && r.totalActual === undefined;
      guardarPedidoCola(userId, {
        ...item,
        incierto,
        aprobado: false,
        rechazo: { error: r.error, ...(r.totalActual !== undefined ? { totalActual: r.totalActual } : {}) },
      });
      resumen.rechazados++;
      opts.onCambio?.();
      continue;
    }
    if (tipo === "sesion") guardarPedidoCola(userId, item);
    opts.onCambio?.();
    resumen.detenido = { motivo: tipo, error: r.error, status: r.status };
    break;
  }
  return resumen;
}
