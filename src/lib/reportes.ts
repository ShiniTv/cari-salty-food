import { z } from "zod";

export type ConciliacionReporte = {
  anterior_usd: number;
  anterior_bs: number;
  anterior_pedidos: number;
  cancelados_retenidos_usd: number;
  cobros_revertidos_usd: number;
  pedidos_eliminados_usd: number;
  devoluciones_usd: number;
  ajustes_historicos_usd: number;
  no_explicada_usd: number;
  pedidos_con_diferencia: number;
  diferencia_usd: number;
  libro_usd: number;
};

export type ReporteSegmento = { clave: string; usd: number; count: number };

export type ReporteVentas = {
  desde: string;
  hasta: string;
  generado_at: string;
  total_usd: number;
  total_bs: number;
  cobros_usd: number;
  devoluciones_usd: number;
  ajustes_historicos_usd: number;
  movimientos: number;
  devoluciones_count: number;
  pedidos: number;
  pedidos_cancelados: number;
  ticket_promedio: number;
  por_metodo: {
    metodo: string;
    total_usd: number;
    total_bs: number;
    cobros_usd: number;
    devoluciones_usd: number;
    count: number;
  }[];
  por_canal: ReporteSegmento[];
  por_tipo: ReporteSegmento[];
  por_estado: { estado: string; count: number; usd: number }[];
  por_dia: { fecha: string; total_usd: number; movimientos: number }[];
  productos: { title: string; qty: number; usd: number }[];
  productos_total_usd: number;
  top_items: { clave: string; title: string; qty: number; usd: number }[];
  recientes: {
    id: string;
    codigo: string;
    tipo: string;
    monto_usd: number;
    metodo_pago: string | null;
    created_at: string;
  }[];
  conciliacion: ConciliacionReporte;
};

export type ReportePago = {
  id: string;
  pedido_id: string;
  pedido_codigo: string;
  tipo: "cobro" | "devolucion" | "ajuste_historico";
  pago_original_id: string | null;
  metodo_pago: string | null;
  moneda: string;
  importe: number;
  tasa: number | null;
  monto_usd: number;
  monto_bs: number;
  referencia: string | null;
  usuario_id: string | null;
  usuario: string | null;
  turno_id: string | null;
  origen: string;
  motivo: string | null;
  created_at: string;
};

export const TIPO_MOVIMIENTO_LABELS: Record<string, string> = {
  cobro: "Cobro",
  devolucion: "Devolución",
  ajuste_historico: "Ajuste histórico",
};

export type ConciliacionLinea = {
  clave: string;
  concepto: string;
  monto: number;
  explicacion: string;
  total?: boolean;
};

export function lineasConciliacion(c: ConciliacionReporte): ConciliacionLinea[] {
  const lines: ConciliacionLinea[] = [
    {
      clave: "anterior",
      concepto: "Total anterior según pedidos",
      monto: c.anterior_usd,
      explicacion: `${c.anterior_pedidos} pedidos cobrados en el período, excluyendo cancelados y no disponibles.`,
    },
    {
      clave: "retenidos",
      concepto: "Cobros retenidos de pedidos cancelados",
      monto: c.cancelados_retenidos_usd,
      explicacion: "Pedidos cancelados o no disponibles cuyo cobro se conservó sin devolución.",
    },
    {
      clave: "revertidos",
      concepto: "Cobros del período que fueron revertidos",
      monto: c.cobros_revertidos_usd,
      explicacion: "El libro conserva el cobro original aunque luego se haya devuelto.",
    },
    {
      clave: "devoluciones",
      concepto: "Devoluciones del período",
      monto: c.devoluciones_usd,
      explicacion: "Se descuentan en la fecha de la devolución, incluso si el cobro fue en otro período.",
    },
    {
      clave: "ajustes",
      concepto: "Ajustes históricos",
      monto: c.ajustes_historicos_usd,
      explicacion: "Pedidos cancelados antes de crear el registro de pagos.",
    },
  ];
  if (c.pedidos_eliminados_usd !== 0) {
    lines.push({
      clave: "eliminados",
      concepto: "Cobros de pedidos eliminados",
      monto: c.pedidos_eliminados_usd,
      explicacion: "El registro de pagos conserva los movimientos de pedidos que ya no existen.",
    });
  }
  lines.push(
    {
      clave: "no_explicada",
      concepto: "Diferencia no explicada",
      monto: c.no_explicada_usd,
      explicacion:
        c.pedidos_con_diferencia > 0
          ? `${c.pedidos_con_diferencia} pedidos tienen cobros que no coinciden con su importe. Revisar el registro.`
          : "Cada pedido cobrado coincide con sus pagos registrados.",
    },
    {
      clave: "libro",
      concepto: "Total neto del registro de pagos",
      monto: c.libro_usd,
      explicacion: "Cobros menos devoluciones y ajustes, por fecha de cada movimiento.",
      total: true,
    },
  );
  return lines;
}

export function esFechaValida(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value && !value.startsWith("0000");
}

export const cursorReporteSchema = z.object({
  k: z.string().max(100).optional(),
  id: z.string().max(2000),
});
export type CursorReporte = z.infer<typeof cursorReporteSchema>;

export function parseCursorReporte(raw: string | null): CursorReporte | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Cursor de paginación inválido");
  }
  const result = cursorReporteSchema.safeParse(parsed);
  if (!result.success) throw new Error("Cursor de paginación inválido");
  return result.data;
}

export type PaginaReporte<T> = { rows: T[]; next: CursorReporte | null };

/** Recorre todas las páginas hasta que el servidor indique el final. */
export async function leerTodasLasPaginas<T>(
  leer: (cursor: CursorReporte | null) => Promise<PaginaReporte<T>>,
): Promise<T[]> {
  const all: T[] = [];
  const seen = new Set<string>();
  let cursor: CursorReporte | null = null;
  do {
    const page = await leer(cursor);
    if (!page || !Array.isArray(page.rows)) {
      throw new Error("La respuesta del detalle está incompleta");
    }
    for (const row of page.rows) all.push(row);
    cursor = page.next ?? null;
    if (cursor) {
      const key = JSON.stringify(cursor);
      if (seen.has(key) || page.rows.length === 0) {
        throw new Error("La paginación del detalle no avanzó");
      }
      seen.add(key);
    }
  } while (cursor);
  return all;
}

export async function fetchPaginasReporte<T>(
  path: string,
  params: Record<string, string>,
  token: string,
  field: string,
): Promise<T[]> {
  return leerTodasLasPaginas<T>(async (cursor) => {
    const qs = new URLSearchParams(params);
    qs.set("paginado", "1");
    if (cursor) qs.set("cursor", JSON.stringify(cursor));
    const res = await fetch(`${path}?${qs.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok || !json) {
      throw new Error(
        typeof json?.error === "string" ? json.error : "No pudimos cargar el detalle completo.",
      );
    }
    if (!Array.isArray(json[field]) || !("next" in json)) {
      throw new Error("La respuesta del detalle está incompleta");
    }
    return { rows: json[field] as T[], next: (json.next as CursorReporte | null) ?? null };
  });
}

/** Evita descargar un reporte cuyos detalles cambiaron durante la lectura. */
export function verificarDetallePagos(
  pagos: readonly Pick<ReportePago, "monto_usd">[],
  esperado: { total_usd: number; movimientos?: number },
): void {
  const cents = pagos.reduce((sum, p) => sum + Math.round(Number(p.monto_usd) * 100), 0);
  const target = Math.round(Number(esperado.total_usd) * 100);
  if (
    cents !== target ||
    (esperado.movimientos !== undefined && pagos.length !== esperado.movimientos)
  ) {
    throw new Error("Los pagos cambiaron durante la exportación. Volvé a exportar el reporte.");
  }
}

export async function fetchResumenVentas(desde: string, hasta: string, token: string): Promise<ReporteVentas> {
  const qs = new URLSearchParams({ desde, hasta, vista: "resumen" });
  const res = await fetch(`/api/gm/reportes/ventas?${qs.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const json = (await res.json().catch(() => null)) as { resumen?: ReporteVentas; error?: string } | null;
  if (!res.ok || !json?.resumen) {
    throw new Error(json?.error || "No pudimos generar el reporte.");
  }
  return json.resumen;
}

export async function fetchExportacionVentas<P, T>(desde: string, hasta: string, token: string) {
  const resumen = await fetchResumenVentas(desde, hasta, token);
  const path = "/api/gm/reportes/ventas";
  const [pedidos, pagos, turnos] = await Promise.all([
    fetchPaginasReporte<P>(path, { desde, hasta, detalle: "pedidos" }, token, "pedidos"),
    fetchPaginasReporte<ReportePago>(path, { desde, hasta, detalle: "pagos" }, token, "pagos"),
    fetchPaginasReporte<T>(path, { desde, hasta, detalle: "turnos" }, token, "turnos"),
  ]);
  verificarDetallePagos(pagos, resumen);
  return { resumen, pedidos, pagos, turnos };
}
