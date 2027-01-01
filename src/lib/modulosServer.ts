import { createServiceClient } from "./supabase/client";
import { logWarn } from "./observability";
import { mensajeModuloInactivo, MODULOS_SECCION, moduloDeApi, modulosDesdeFilas, type ModuloId } from "./modulos";

export function respuestaModuloInactivo(id: ModuloId): Response {
  return new Response(
    JSON.stringify({ ok: false, error: mensajeModuloInactivo(id), code: "modulo_inactivo", modulo: id }),
    { status: 409, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
  );
}

/** Los módulos ordenan la operación; los permisos siguen en la autenticación de cada endpoint. */
export async function verificarModuloApi(path: string): Promise<Response | null> {
  if (!path.startsWith("/api/")) return null;
  const id = moduloDeApi(path);
  if (!id) return null;
  const db = createServiceClient();
  if (!db) return null;
  try {
    const { data, error } = await db
      .from("site_content")
      .select("field_key, value_text")
      .eq("section_key", MODULOS_SECCION);
    if (error) {
      logWarn("modulos.lectura", error.message, { modulo: id });
      return new Response(
        JSON.stringify({ ok: false, error: "No se pudo verificar la disponibilidad del módulo." }),
        { status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
      );
    }
    return modulosDesdeFilas(data)[id] ? null : respuestaModuloInactivo(id);
  } catch (err) {
    logWarn("modulos.lectura", err instanceof Error ? err.message : "error", { modulo: id });
    return new Response(
      JSON.stringify({ ok: false, error: "No se pudo verificar la disponibilidad del módulo." }),
      { status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
    );
  }
}
