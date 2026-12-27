import { createHash } from "node:crypto";
import type { createServiceClient } from "./supabase/client";
import type { Json } from "./supabase/database.types";

type ServiceClient = NonNullable<ReturnType<typeof createServiceClient>>;

export type Operacion =
  | "crear_pedido_web"
  | "crear_pedido_pos"
  | "cobrar"
  | "actualizar_pedido"
  | "anular"
  | "devolver"
  | "stock"
  | "editar_item"
  | "cerrar_caja";

export interface DbError {
  code?: string;
  message: string;
  details?: string | null;
}

export interface Idempotencia {
  clave: string | null;
  hash: string | null;
  invalida?: boolean;
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, canonical(v)]),
    );
  }
  return value;
}

/** Las pestañas abiertas antes del despliegue pueden omitir la clave. */
export function leerIdempotencia(request: Request, body: unknown): Idempotencia {
  const clave = request.headers.get("Idempotency-Key");
  if (clave === null) return { clave: null, hash: null };
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(clave)) {
    return { clave: null, hash: null, invalida: true };
  }
  return {
    clave,
    hash: createHash("sha256").update(JSON.stringify(canonical(body))).digest("hex"),
  };
}

export function idempotenciaInvalida(): Response {
  return new Response(JSON.stringify({ ok: false, error: "Clave de idempotencia inválida" }), {
    status: 400,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export async function leerOperacionPrevia<T = Record<string, unknown>>(
  db: ServiceClient,
  operacion: Operacion,
  actor: string | null,
  idem: Idempotencia,
): Promise<{ data: T | null; error: DbError | null }> {
  if (!idem.clave) return { data: null, error: null };
  const { data, error } = await db.rpc("ops_idempotencia_leer", {
    p_operacion: operacion,
    p_actor: actor,
    p_clave: idem.clave,
    p_hash: idem.hash!,
  });
  return { data: (data as T | null) ?? null, error };
}

export async function ejecutarOperacion<T = Record<string, unknown>>(
  db: ServiceClient,
  operacion: Operacion,
  datos: Record<string, unknown>,
  actor: string | null = null,
  idem?: Idempotencia,
): Promise<{ data: T | null; error: DbError | null }> {
  const { data, error } = await db.rpc("ops_ejecutar", {
    p_operacion: operacion,
    p_datos: JSON.parse(JSON.stringify(datos)) as Json,
    p_actor: actor,
    p_clave: idem?.clave ?? null,
    p_hash: idem?.hash ?? null,
  });
  return { data: (data as T | null) ?? null, error };
}

export function estadoErrorOperacion(error: DbError, fallback = 500): number {
  const match = /^ops_status=(\d{3})$/.exec(error.details ?? "");
  if (match) return Number(match[1]);
  if (error.message.includes("Sin stock")) return 409;
  if (error.code === "40P01" || error.code === "40001") return 409;
  if (error.code === "PGRST202" || error.code === "42883") return 503;
  return fallback;
}

export function esColisionCodigo(error: DbError): boolean {
  return (
    error.code === "23505" &&
    /(?:constraint|índice|indice|restricción)[^\n]*"pedidos_codigo_uidx"/i.test(error.message)
  );
}

export function respuestaErrorOperacion(error: DbError, fallbackMessage: string, fallback = 500): Response {
  const status = estadoErrorOperacion(error, fallback);
  const known = /^ops_status=/.test(error.details ?? "");
  const message = known
    ? error.message
    : error.message.includes("Sin stock")
      ? "Sin stock suficiente"
      : status === 503
        ? "Servicio no disponible temporalmente"
        : fallbackMessage;
  return new Response(JSON.stringify({ ok: false, error: message }), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export function requiereBaseDeDatos(): boolean {
  const env = process.env;
  return (
    env.VERCEL_ENV === "production" ||
    env.VERCEL_ENV === "preview" ||
    env.VERCEL === "1" ||
    import.meta.env.PROD === true
  );
}
