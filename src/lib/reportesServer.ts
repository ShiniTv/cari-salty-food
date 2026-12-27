import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./supabase/client";
import {
  leerTodasLasPaginas,
  type CursorReporte,
  type PaginaReporte,
} from "./reportes";

export type TipoDetalleReporte =
  | "pagos"
  | "pedidos"
  | "turnos"
  | "gastos"
  | "facturas"
  | "proveedores"
  | "auditoria";

export const TAMANO_PAGINA_REPORTE = 500;

export async function leerPaginaReporte<T>(
  db: SupabaseClient<Database>,
  tipo: TipoDetalleReporte,
  options: {
    desde?: string | null;
    hasta?: string | null;
    cursor?: CursorReporte | null;
    limit?: number;
    filtro?: string | null;
  } = {},
): Promise<PaginaReporte<T>> {
  const { data, error } = await db.rpc("reporte_detalle", {
    p_tipo: tipo,
    p_desde: options.desde || null,
    p_hasta: options.hasta || null,
    p_cursor: options.cursor ?? null,
    p_limit: options.limit ?? TAMANO_PAGINA_REPORTE,
    p_filtro: options.filtro ?? null,
  });
  if (error) throw error;
  const page = data as unknown as PaginaReporte<T> | null;
  if (!page || !Array.isArray(page.rows)) {
    throw new Error("La respuesta del detalle está incompleta");
  }
  return page;
}

export function leerDetalleCompleto<T>(
  db: SupabaseClient<Database>,
  tipo: TipoDetalleReporte,
  options: { desde?: string | null; hasta?: string | null } = {},
): Promise<T[]> {
  return leerTodasLasPaginas<T>((cursor) =>
    leerPaginaReporte<T>(db, tipo, { ...options, cursor }),
  );
}
