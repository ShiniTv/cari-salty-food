import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  authorize: vi.fn(),
  rate: vi.fn(),
}));

vi.mock("./supabase/client", () => ({
  createServiceClient: () => ({ rpc: mocks.rpc }),
  createBrowserClient: () => null,
}));
vi.mock("./staffAuth", () => ({ authorizeStaff: mocks.authorize, authorizePermission: mocks.authorize }));
vi.mock("./ratelimit", () => ({ checkRateLimitDurable: mocks.rate }));
vi.mock("./observability", () => ({ logError: vi.fn() }));

import { GET as ventasGET } from "../pages/api/gm/reportes/ventas";
import { GET as contabilidadGET } from "../pages/api/gm/contabilidad/resumen";
import { GET as auditoriaGET } from "../pages/api/gm/auditoria";
import {
  esFechaValida,
  fetchExportacionVentas,
  leerTodasLasPaginas,
  lineasConciliacion,
  verificarDetallePagos,
  type ReportePago,
  type ReporteVentas,
} from "./reportes";
import { buildContabilidadWorkbook, buildVentasWorkbook } from "./exportExcel";
import { buildContabilidadReportHtml, buildVentasReportHtml } from "./printReport";

type Handler = (context: never) => Response | Promise<Response>;

function call(handler: unknown, path: string): Promise<Response> {
  const request = new Request(`http://localhost${path}`);
  return Promise.resolve((handler as Handler)({ request, url: new URL(request.url) } as never));
}

function pago(i: number, overrides: Partial<ReportePago> = {}): ReportePago {
  return {
    id: `pago-${i}`,
    pedido_id: `pedido-${i}`,
    pedido_codigo: `CARI-${i}`,
    tipo: "cobro",
    pago_original_id: null,
    metodo_pago: "efectivo_usd",
    moneda: "USD",
    importe: 2,
    tasa: 50,
    monto_usd: 2,
    monto_bs: 100,
    referencia: null,
    usuario_id: null,
    usuario: null,
    turno_id: null,
    origen: "caja",
    motivo: null,
    created_at: "2026-11-10T16:00:00-04:00",
    ...overrides,
  };
}

function resumen(overrides: Partial<ReporteVentas> = {}): ReporteVentas {
  return {
    desde: "2026-11-01",
    hasta: "2026-11-30",
    generado_at: "2026-11-30T20:00:00Z",
    total_usd: 15,
    total_bs: 750,
    cobros_usd: 20,
    devoluciones_usd: 5,
    ajustes_historicos_usd: 0,
    movimientos: 3,
    devoluciones_count: 1,
    pedidos: 1,
    pedidos_cancelados: 1,
    ticket_promedio: 15,
    por_metodo: [
      { metodo: "efectivo_usd", total_usd: 10, total_bs: 500, cobros_usd: 10, devoluciones_usd: 0, count: 1 },
      { metodo: "pago_movil", total_usd: 5, total_bs: 250, cobros_usd: 10, devoluciones_usd: 5, count: 2 },
    ],
    por_canal: [{ clave: "pos", usd: 15, count: 1 }],
    por_tipo: [{ clave: "local", usd: 15, count: 1 }],
    por_estado: [{ estado: "entregado", count: 1, usd: 15 }],
    por_dia: [],
    productos: [{ title: "Producto SQL", qty: 3, usd: 15 }],
    productos_total_usd: 15,
    top_items: [],
    recientes: [],
    conciliacion: {
      anterior_usd: 15,
      anterior_bs: 750,
      anterior_pedidos: 1,
      cancelados_retenidos_usd: 0,
      cobros_revertidos_usd: 5,
      pedidos_eliminados_usd: 0,
      devoluciones_usd: -5,
      ajustes_historicos_usd: 0,
      no_explicada_usd: 0,
      pedidos_con_diferencia: 0,
      diferencia_usd: 0,
      libro_usd: 15,
    },
    ...overrides,
  };
}

function pagedDb(data: Record<string, unknown[]>, summary: unknown = resumen()) {
  mocks.rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => {
    if (name === "reporte_ventas" || name === "reporte_contabilidad") {
      return { data: summary, error: null };
    }
    if (name === "reporte_detalle") {
      const rows = data[String(args.p_tipo)] ?? [];
      const cursor = args.p_cursor as { id: string } | null;
      const start = cursor ? Number(cursor.id) : 0;
      const end = Math.min(rows.length, start + Number(args.p_limit));
      return {
        data: {
          rows: rows.slice(start, end),
          next: end < rows.length ? { k: "2026-11-10T16:00:00.123456-04:00", id: String(end) } : null,
        },
        error: null,
      };
    }
    throw new Error(`RPC inesperada: ${name}`);
  });
}

beforeEach(() => {
  mocks.rpc.mockReset();
  mocks.authorize.mockReset();
  mocks.rate.mockReset();
  mocks.authorize.mockResolvedValue({ ok: true, userId: "gm-1", email: "gm@example.com", role: "gm" });
  mocks.rate.mockResolvedValue(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("API de reportes", () => {
  it("devuelve más de 5.000 movimientos recorriendo todas las páginas", async () => {
    const pagos = Array.from({ length: 5201 }, (_, i) => pago(i));
    pagedDb(
      { pagos, pedidos: [], turnos: [] },
      resumen({ total_usd: 10402, movimientos: pagos.length }),
    );
    const res = await call(ventasGET, "/api/gm/reportes/ventas?desde=2026-11-01&hasta=2026-11-30");
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.pagos).toHaveLength(5201);
    expect(new Set(body.pagos.map((p: ReportePago) => p.id)).size).toBe(5201);
    expect(body.resumen.total_usd).toBe(10402);
  });

  it("devuelve solo el resumen o una página según los parámetros", async () => {
    pagedDb({ pagos: [pago(1)] });
    const sum = await call(ventasGET, "/api/gm/reportes/ventas?desde=2026-11-01&hasta=2026-11-30&vista=resumen");
    expect((await sum.json()).resumen.total_usd).toBe(15);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);

    const cursor = { k: "2026-11-10T16:00:00.123456-04:00", id: "0" };
    const page = await call(
      ventasGET,
      `/api/gm/reportes/ventas?desde=2026-11-01&hasta=2026-11-30&paginado=1&detalle=pagos&cursor=${encodeURIComponent(JSON.stringify(cursor))}`,
    );
    expect(await page.json()).toMatchObject({ pagos: [{ id: "pago-1" }], next: null });
    expect(mocks.rpc).toHaveBeenLastCalledWith(
      "reporte_detalle",
      expect.objectContaining({ p_tipo: "pagos", p_cursor: cursor }),
    );
  });

  it("rechaza fechas, cursores y usuarios inválidos", async () => {
    expect((await call(ventasGET, "/api/gm/reportes/ventas?desde=2026-02-30&hasta=2026-03-01")).status).toBe(400);
    expect(
      (await call(ventasGET, "/api/gm/reportes/ventas?paginado=1&detalle=auditoria")).status,
    ).toBe(400);
    expect((await call(ventasGET, "/api/gm/reportes/ventas?paginado=1&cursor=roto")).status).toBe(400);

    mocks.authorize.mockResolvedValue({ ok: false, status: 403, error: "Sin permiso" });
    expect((await call(ventasGET, "/api/gm/reportes/ventas")).status).toBe(403);
    expect((await call(contabilidadGET, "/api/gm/contabilidad/resumen")).status).toBe(403);
    expect((await call(auditoriaGET, "/api/gm/auditoria")).status).toBe(403);
    expect(mocks.authorize).toHaveBeenLastCalledWith(expect.any(Request), "auditoria.ver");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("falla si una página da error o el detalle no coincide", async () => {
    pagedDb({ pagos: [pago(1)] });
    const mismatch = await call(ventasGET, "/api/gm/reportes/ventas?desde=2026-11-01&hasta=2026-11-30");
    expect(mismatch.status).toBe(500);

    mocks.rpc.mockResolvedValue({ data: null, error: { message: "fallo" } });
    expect((await call(ventasGET, "/api/gm/reportes/ventas")).status).toBe(500);
    expect((await call(contabilidadGET, "/api/gm/contabilidad/resumen")).status).toBe(500);
  });

  it("obtiene la contabilidad desde SQL", async () => {
    pagedDb(
      {},
      {
        ingresos_usd: "15.00",
        ingresos_count: 1,
        egresos_usd: 4,
        egresos_count: 2,
        resultado_usd: 11,
        por_metodo: [{ metodo: "pago_movil", total_usd: 15, count: 1 }],
        por_categoria: [],
        por_pagar_usd: 0,
        facturas_por_pagar: [],
        conciliacion: resumen().conciliacion,
      },
    );
    const res = await call(contabilidadGET, "/api/gm/contabilidad/resumen?vista=mes&fecha=2026-11-10");
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("reporte_contabilidad", {
      p_desde: "2026-11-01",
      p_hasta: "2026-11-30",
    });
    expect(body.resumen).toMatchObject({ ingresos_usd: 15, egresos_usd: 4, resultado_usd: 11 });
    expect(body.resumen.periodo.startDate).toBe("2026-11-01");
  });

  it("pagina y filtra la auditoría", async () => {
    mocks.rpc.mockResolvedValue({ data: { rows: [{ id: "9" }], next: { id: "9" } }, error: null });
    const res = await call(
      auditoriaGET,
      `/api/gm/auditoria?tabla=pagos&cursor=${encodeURIComponent(JSON.stringify({ id: "10" }))}`,
    );
    expect(await res.json()).toEqual({ ok: true, registros: [{ id: "9" }], next: { id: "9" } });
    expect(mocks.rpc).toHaveBeenCalledWith(
      "reporte_detalle",
      expect.objectContaining({ p_tipo: "auditoria", p_limit: 50, p_filtro: "pagos", p_cursor: { id: "10" } }),
    );
    expect((await call(auditoriaGET, "/api/gm/auditoria?tabla=profiles_x")).status).toBe(400);
    expect(
      (await call(auditoriaGET, `/api/gm/auditoria?cursor=${encodeURIComponent('{"id":"abc"}')}`)).status,
    ).toBe(400);
  });
});

describe("paginación en el navegador", () => {
  it("reúne todas las páginas de la exportación", async () => {
    const pagos = [pago(1, { monto_usd: 10 }), pago(2, { monto_usd: 10 }), pago(3, { tipo: "devolucion", monto_usd: -5 })];
    const fetchMock = vi.fn(async (input: string) => {
      const url = new URL(input, "http://localhost");
      if (url.searchParams.get("vista") === "resumen") {
        return new Response(JSON.stringify({ resumen: resumen() }));
      }
      const detalle = url.searchParams.get("detalle")!;
      if (detalle !== "pagos") return new Response(JSON.stringify({ [detalle]: [], next: null }));
      const cursor = url.searchParams.get("cursor");
      return new Response(
        JSON.stringify(
          cursor
            ? { pagos: pagos.slice(2), next: null }
            : { pagos: pagos.slice(0, 2), next: { k: "x", id: "2" } },
        ),
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    const result = await fetchExportacionVentas("2026-11-01", "2026-11-30", "token");
    expect(result.pagos).toHaveLength(3);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it("interrumpe la exportación ante errores o cursores repetidos", async () => {
    await expect(
      leerTodasLasPaginas(async () => ({ rows: [1], next: { id: "same" } })),
    ).rejects.toThrow("no avanzó");

    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "fallo" }), { status: 500 })));
    await expect(fetchExportacionVentas("2026-11-01", "2026-11-30", "token")).rejects.toThrow("fallo");

    expect(() => verificarDetallePagos([pago(1)], { total_usd: 3 })).toThrow();
    expect(() => verificarDetallePagos([pago(1)], { total_usd: 2, movimientos: 1 })).not.toThrow();
    expect(esFechaValida("2028-02-29")).toBe(true);
    expect(esFechaValida("2026-02-29")).toBe(false);
  });
});

describe("exportaciones con totales SQL", () => {
  const pagos = [
    pago(1, { monto_usd: 10, importe: 10 }),
    pago(2, { metodo_pago: "pago_movil", monto_usd: 10, importe: 500, moneda: "VES" }),
    pago(3, { tipo: "devolucion", metodo_pago: "pago_movil", monto_usd: -5, importe: -250, moneda: "VES" }),
  ];

  it("usa los totales SQL e incluye el libro y la conciliación", async () => {
    const input = {
      periodoLabel: "Noviembre",
      resumen: resumen(),
      pagos,
      pedidos: [
        {
          codigo: "CARI-1",
          created_at: "2026-11-10T16:00:00Z",
          estado: "entregado",
          total_estimado: 999,
          items_json: [],
          neto_periodo_usd: 15,
          neto_periodo_bs: 750,
          metodos_libro: "efectivo_usd, pago_movil",
        },
      ],
    };
    const wb = await buildVentasWorkbook(input);
    expect(wb.getWorksheet("Resumen Ejecutivo")!.getCell(6, 2).value).toBe(15);
    expect(wb.getWorksheet("Resumen Ejecutivo")!.getCell(7, 2).value).toBe(750);
    expect(wb.getWorksheet("Ranking de Productos")!.getCell(5, 2).value).toBe("Producto SQL");
    const ledger = wb.getWorksheet("Registro de Pagos")!;
    expect(ledger.getCell(7, 3).value).toBe("Devolución");
    expect(ledger.getCell(7, 8).value).toBe(-5);
    expect(ledger.getCell(8, 8).value).toEqual({ formula: "SUM(H5:H7)" });
    expect(wb.getWorksheet("Conciliación")).toBeDefined();
    expect(wb.getWorksheet("Detalle de Pedidos")!.getCell(5, 19).value).toBe(15);

    const html = buildVentasReportHtml(input);
    expect(html).toContain("$15.00");
    expect(html).toContain("Registro de Pagos (3)");
    expect(html).toContain("Conciliación con el reporte anterior");
    expect(html).toContain("Producto SQL");
  }, 15_000);

  it("incluye pagos y conciliación en la contabilidad", async () => {
    const input = {
      periodoLabel: "Noviembre",
      ingresosUsd: 15,
      ingresosPedidos: 1,
      gastosUsd: 3,
      resultadoNetoUsd: 12,
      porPagarUsd: 0,
      porPagarFacturas: 0,
      gastosPorCategoria: {},
      gastos: [],
      facturas: [],
      proveedores: [],
      pagos,
      conciliacion: resumen().conciliacion,
      porMetodo: resumen().por_metodo,
    };
    const wb = await buildContabilidadWorkbook(input);
    expect(wb.getWorksheet("Registro de Pagos")!.getCell(5, 8).value).toBe(10);
    expect(buildContabilidadReportHtml(input)).toContain("Registro de Pagos (3)");
    const lines = lineasConciliacion(resumen().conciliacion);
    expect(lines[0].monto).toBe(15);
    expect(lines.at(-1)?.total).toBe(true);
  }, 15_000);
});
