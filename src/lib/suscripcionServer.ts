import { createServiceClient } from "./supabase/client";
import { logError } from "./observability";
import {
  bloqueaPedidosNuevos,
  esSoloLectura,
  mensajeSuscripcion,
  rutaPermitidaEnRestriccion,
  type SuscripcionInfo,
} from "./suscripcion";

export function jsonSuscripcion(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export async function consultarSuscripcion(
  db: NonNullable<ReturnType<typeof createServiceClient>>,
): Promise<SuscripcionInfo> {
  const { data, error } = await db.rpc("saas_consultar", {});
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  if (!data || typeof data !== "object" || Array.isArray(data) || typeof data.estado !== "string") {
    throw new Error("Estado de suscripción inválido");
  }
  return data as unknown as SuscripcionInfo;
}

export function esMigracionSuscripcionAusente(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return code === "PGRST202" || code === "42883";
}

function normalizar(path: string): string {
  try {
    return decodeURIComponent(path).replace(/\/+$/, "") || "/";
  } catch {
    return path;
  }
}

export async function verificarPedidoNuevo(
  db: NonNullable<ReturnType<typeof createServiceClient>>,
): Promise<Response | null> {
  try {
    const info = await consultarSuscripcion(db);
    if (bloqueaPedidosNuevos(info.estado)) {
      return jsonSuscripcion(
        { ok: false, error: mensajeSuscripcion(info.estado), code: "suscripcion_restringida", estado: info.estado },
        402,
      );
    }
    return null;
  } catch (error) {
    // Antes de aplicar la migración no puede existir una suscripción configurada.
    if (esMigracionSuscripcionAusente(error)) return null;
    logError("suscripcion.pedido", error);
    return jsonSuscripcion({ ok: false, error: "No pudimos verificar la suscripción. Reintentá." }, 503);
  }
}

export async function verificarEscrituraSuscripcion(request: Request, path: string): Promise<Response | null> {
  const method = request.method.toUpperCase();
  if (!path.startsWith("/api/") || ["GET", "HEAD", "OPTIONS"].includes(method)) return null;
  const p = normalizar(path);
  if (rutaPermitidaEnRestriccion(p, method)) return null;

  // La creación de pedidos comprueba primero los reintentos idempotentes.
  if (method === "POST" && (p === "/api/pedidos" || p === "/api/pos/pedidos")) return null;

  const db = createServiceClient();
  if (!db) return null;
  try {
    const info = await consultarSuscripcion(db);
    if (esSoloLectura(info.estado)) {
      return jsonSuscripcion(
        { ok: false, error: mensajeSuscripcion(info.estado), code: "suscripcion_restringida", estado: info.estado },
        402,
      );
    }
    return null;
  } catch (error) {
    if (esMigracionSuscripcionAusente(error)) return null;
    logError("suscripcion.middleware", error);
    return jsonSuscripcion({ ok: false, error: "No pudimos verificar la suscripción. Reintentá." }, 503);
  }
}
