import { z } from "zod";

export const exportacionQuerySchema = z.object({
  tabla: z.string().regex(/^[a-z][a-z0-9_]{0,62}$/),
  cursor: z.string().max(4000).optional(),
});

export const cursorExportacionSchema = z.record(
  z.string().regex(/^[a-z][a-z0-9_]{0,62}$/),
  z.union([z.string(), z.number(), z.boolean()]),
);

export interface PaginaExportacion {
  tabla: string;
  filas: Record<string, unknown>[];
  cursor: Record<string, unknown> | null;
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

async function leerJson(fetchFn: FetchLike, url: string, init: RequestInit): Promise<Record<string, unknown>> {
  const res = await fetchFn(url, { ...init, cache: "no-store" });
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok || !body?.ok) {
    throw new Error(typeof body?.error === "string" ? body.error : "No pudimos exportar los datos");
  }
  return body;
}

/** Descarga todas las páginas. Si una falla, no entrega un archivo incompleto. */
export async function descargarDatosCompletos(
  token: string,
  onProgress?: (tabla: string, filas: number) => void,
  fetchFn: FetchLike = fetch,
): Promise<{
  formato: string;
  version: number;
  exportado_at: string;
  datos: Record<string, Record<string, unknown>[]>;
  archivos: unknown[];
  conteos: Record<string, number>;
}> {
  const headers = { Authorization: `Bearer ${token}` };
  const inicio = await leerJson(fetchFn, "/api/gm/exportar", { method: "POST", headers });
  if (!Array.isArray(inicio.tablas)) throw new Error("Respuesta de exportación inválida");

  const datos: Record<string, Record<string, unknown>[]> = {};
  const conteos: Record<string, number> = {};
  for (const tabla of inicio.tablas) {
    if (typeof tabla !== "string") throw new Error("Respuesta de exportación inválida");
    const filas: Record<string, unknown>[] = [];
    let cursor: string | null = null;
    const vistos = new Set<string>();
    do {
      const params = new URLSearchParams({ tabla });
      if (cursor) params.set("cursor", cursor);
      const page = await leerJson(fetchFn, `/api/gm/exportar?${params}`, { method: "GET", headers });
      if (page.tabla !== tabla || !Array.isArray(page.filas)) throw new Error("Respuesta de exportación inválida");
      filas.push(...(page.filas as Record<string, unknown>[]));
      onProgress?.(tabla, filas.length);
      if (page.cursor == null) {
        cursor = null;
      } else {
        cursor = JSON.stringify(page.cursor);
        if (vistos.has(cursor) || page.filas.length === 0) throw new Error("La paginación de la exportación no avanzó");
        vistos.add(cursor);
      }
    } while (cursor);
    datos[tabla] = filas;
    conteos[tabla] = filas.length;
  }

  const archivos: unknown[] = [];
  let archivoCursor: string | null = null;
  const archivosVistos = new Set<string>();
  do {
    const params = new URLSearchParams({ archivos: "1" });
    if (archivoCursor) params.set("cursor", archivoCursor);
    const page = await leerJson(fetchFn, `/api/gm/exportar?${params}`, { method: "GET", headers });
    if (!Array.isArray(page.archivos)) throw new Error("Respuesta de exportación inválida");
    archivos.push(...page.archivos);
    if (page.cursor == null) {
      archivoCursor = null;
    } else {
      if (typeof page.cursor !== "string" || archivosVistos.has(page.cursor)) {
        throw new Error("Paginación de archivos inválida");
      }
      archivoCursor = page.cursor;
      archivosVistos.add(archivoCursor);
    }
  } while (archivoCursor);

  return {
    formato: "exportacion-negocio",
    version: 1,
    exportado_at: new Date().toISOString(),
    datos,
    archivos,
    conteos,
  };
}
