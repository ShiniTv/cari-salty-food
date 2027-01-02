import { useCallback, useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import {
  buildContabilidadWorkbook,
  downloadWorkbook,
  type ContabilidadWorkbookInput,
} from "../../lib/exportExcel";
import { buildContabilidadReportHtml, printExecutiveReport } from "../../lib/printReport";
import { formatPrice } from "../../data/menu";
import { useBrand } from "../../lib/useBrand";
import {
  caracasToday,
  FACTURA_ESTADO_LABELS,
  METODOS_PAGO_LIBRO,
  type CategoriaGastoRow,
  type FacturaEstado,
  type FacturaRow,
  type GastoRow,
  type MetodoPagoLibro,
  type Moneda,
  type ProveedorRow,
  type ResumenContable,
  type VistaPeriodo,
} from "../../lib/contabilidad";
import { labelMetodoPago } from "../../lib/pos";
import { fetchPaginasReporte, verificarDetallePagos, type ReportePago } from "../../lib/reportes";
import { ConciliacionReportePanel } from "./ConciliacionReporte";
import { PeriodosContablesCard } from "./PeriodosContablesCard";
import { TesoreriaPanel } from "./TesoreriaPanel";
import { downloadCsv } from "../../lib/csv";
import {
  buildLibroComprasRows,
  buildLibroVentasRows,
  computeAgingFacturas,
  LIBRO_COMPRAS_HEADERS,
  LIBRO_VENTAS_HEADERS,
} from "../../lib/librosFiscales";
import { useUsdVesRate } from "../../lib/useUsdVesRate";
import { Badge, Card, EmptyState, MobileSplitView, Spinner, Toggle } from "./ui";
import { MenuSelect } from "./MenuSelect";
import { ConfirmDialog, type ConfirmRequest } from "./ConfirmDialog";
import { StaffIconButton } from "../staff/StaffHeader";
import { StaffTotal } from "../staff/StaffTotal";
import { CariIcon } from "../ui/CariIcon";
import { GmContabilidadSkeleton } from "../ui/Skeletons";

type Segment = "resumen" | "gastos" | "facturas" | "proveedores" | "tesoreria" | "cierres";

type FacturaWithSaldo = FacturaRow & {
  pagado_usd: number;
  saldo_usd: number;
};

const fieldCls =
  "h-11 w-full border border-white/15 bg-black/40 px-2.5 text-base text-white placeholder:text-white/45 focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-9 sm:text-[13px]";

const labelCls = "mb-1 block text-[11px] uppercase tracking-wider text-white/65";

function fmtUsd(n: number): string {
  const sign = n < 0 ? "-" : "";
  return `${sign}${formatPrice(Math.abs(n))}`;
}

function fechaVe(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : iso;
}

function estadoTone(estado: FacturaEstado): "green" | "orange" | "red" | "neutral" {
  if (estado === "pagada") return "green";
  if (estado === "parcial") return "orange";
  if (estado === "anulada") return "neutral";
  return "red";
}

export function ContabilidadPanel({
  supabase,
  success,
  error: toastError,
}: {
  supabase: SupabaseClient<Database>;
  success: (msg: string) => void;
  error: (msg: string) => void;
}) {
  const [segment, setSegment] = useState<Segment>("resumen");
  const [vista, setVista] = useState<VistaPeriodo>("mes");
  const [fecha, setFecha] = useState<string>(() => caracasToday());
  const [libroDesde, setLibroDesde] = useState<string>(() => `${caracasToday().slice(0, 7)}-01`);
  const [libroHasta, setLibroHasta] = useState<string>(() => caracasToday());

  const [resumen, setResumen] = useState<ResumenContable | null>(null);
  const [gastos, setGastos] = useState<GastoRow[]>([]);
  const [categorias, setCategorias] = useState<CategoriaGastoRow[]>([]);
  const [facturas, setFacturas] = useState<FacturaWithSaldo[]>([]);
  const [proveedores, setProveedores] = useState<ProveedorRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

  const usdVes = useUsdVesRate();
  const brand = useBrand();
  const [exporting, setExporting] = useState<"excel" | "pdf" | null>(null);

  // Gasto form state
  const [gFecha, setGFecha] = useState<string>(() => caracasToday());
  const [gCategoria, setGCategoria] = useState("insumos");
  const [gConcepto, setGConcepto] = useState("");
  const [gMoneda, setGMoneda] = useState<Moneda>("USD");
  const [gMonto, setGMonto] = useState("");
  const [gTasa, setGTasa] = useState("");
  const [gMetodo, setGMetodo] = useState<MetodoPagoLibro>("efectivo_usd");
  const [gReferencia, setGReferencia] = useState("");
  const [gProveedorId, setGProveedorId] = useState("");
  const [gFacturaId, setGFacturaId] = useState("");
  const [catNueva, setCatNueva] = useState("");
  const [catsOpen, setCatsOpen] = useState(false);

  // Gasto inline edit state
  const [editingGastoId, setEditingGastoId] = useState<string | null>(null);
  const [egFecha, setEgFecha] = useState("");
  const [egCategoria, setEgCategoria] = useState("");
  const [egConcepto, setEgConcepto] = useState("");
  const [egMetodo, setEgMetodo] = useState<MetodoPagoLibro>("efectivo_usd");
  const [egReferencia, setEgReferencia] = useState("");

  // Factura inline edit state
  const [editingFacturaId, setEditingFacturaId] = useState<string | null>(null);
  const [efCategoria, setEfCategoria] = useState("");
  const [efNumeroControl, setEfNumeroControl] = useState("");
  const [efVencimiento, setEfVencimiento] = useState("");
  const [efNotas, setEfNotas] = useState("");

  // Factura form state
  const [fProveedorId, setFProveedorId] = useState("");
  const [fNumero, setFNumero] = useState("");
  const [fFecha, setFFecha] = useState<string>(() => caracasToday());
  const [fVencimiento, setFVencimiento] = useState("");
  const [fCategoria, setFCategoria] = useState("insumos");
  const [fMoneda, setFMoneda] = useState<Moneda>("USD");
  const [fMonto, setFMonto] = useState("");
  const [fTasa, setFTasa] = useState("");
  const [fNumeroControl, setFNumeroControl] = useState("");
  const [fIvaPct, setFIvaPct] = useState("");
  const [fIvaUsd, setFIvaUsd] = useState("");
  const [fExentoUsd, setFExentoUsd] = useState("");
  const [fRetIvaUsd, setFRetIvaUsd] = useState("");
  const [fRetIslrUsd, setFRetIslrUsd] = useState("");
  const [fNotas, setFNotas] = useState("");

  // Proveedor form state
  const [editingProveedorId, setEditingProveedorId] = useState<string | null>(null);
  const [pNombre, setPNombre] = useState("");
  const [pRif, setPRif] = useState("");
  const [pTelefono, setPTelefono] = useState("");
  const [pEmail, setPEmail] = useState("");
  const [pDireccion, setPDireccion] = useState("");
  const [pNota, setPNota] = useState("");

  useEffect(() => {
    if (usdVes && usdVes > 0) {
      setGTasa((prev) => prev || String(usdVes));
      setFTasa((prev) => prev || String(usdVes));
    }
  }, [usdVes]);

  const getToken = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  }, [supabase]);

  const loadResumen = useCallback(
    async (v: VistaPeriodo, f: string) => {
      const token = await getToken();
      if (!token) return;
      const res = await fetch(
        `/api/gm/contabilidad/resumen?vista=${encodeURIComponent(v)}&fecha=${encodeURIComponent(f)}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        resumen?: ResumenContable;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok || !json.resumen) {
        setError(json?.error || "No pudimos cargar el resumen");
      } else {
        setResumen(json.resumen);
      }
    },
    [getToken],
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      if (!token) {
        setError("Sesión expirada. Recargá la página.");
        return;
      }
      const headers = { Authorization: `Bearer ${token}` };
      const [rRes, gRes, fRes, pRes] = await Promise.all([
        fetch(`/api/gm/contabilidad/resumen?vista=${vista}&fecha=${fecha}`, { headers }),
        fetch(
          `/api/gm/contabilidad/gastos?desde=${encodeURIComponent(libroDesde)}&hasta=${encodeURIComponent(libroHasta)}`,
          { headers },
        ),
        fetch(
          `/api/gm/contabilidad/facturas?desde=${encodeURIComponent(libroDesde)}&hasta=${encodeURIComponent(libroHasta)}`,
          { headers },
        ),
        fetch("/api/gm/contabilidad/proveedores", { headers }),
      ]);

      const [rJson, gJson, fJson, pJson] = await Promise.all([
        rRes.json().catch(() => null),
        gRes.json().catch(() => null),
        fRes.json().catch(() => null),
        pRes.json().catch(() => null),
      ]);

      if (rRes.ok && rJson?.ok) setResumen(rJson.resumen);
      else if (rJson?.error) setError(rJson.error);
      if (gRes.ok && gJson?.ok) {
        setGastos(gJson.gastos ?? []);
        setCategorias(gJson.categorias ?? []);
      }
      if (fRes.ok && fJson?.ok) setFacturas(fJson.facturas ?? []);
      if (pRes.ok && pJson?.ok) setProveedores(pJson.proveedores ?? []);
    } catch {
      setError("Error de red al cargar el libro contable");
    } finally {
      setLoading(false);
    }
  }, [getToken, vista, fecha, libroDesde, libroHasta]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const proveedorById = useMemo(
    () => new Map(proveedores.map((p) => [p.id, p.nombre])),
    [proveedores],
  );
  const categoriaById = useMemo(
    () => new Map(categorias.map((c) => [c.id, c.nombre])),
    [categorias],
  );
  const facturasAbiertas = useMemo(
    () => facturas.filter((f) => f.estado === "pendiente" || f.estado === "parcial"),
    [facturas],
  );
  const proveedoresActivos = useMemo(
    () => proveedores.filter((p) => p.activo),
    [proveedores],
  );

  async function loadContabilidadPayload(): Promise<{ payload: ContabilidadWorkbookInput; resumen: ResumenContable }> {
    const token = await getToken();
    if (!token) throw new Error("Sesión expirada. Recargá la página.");
    const res = await fetch(
      `/api/gm/contabilidad/resumen?vista=${encodeURIComponent(vista)}&fecha=${encodeURIComponent(fecha)}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    const json = (await res.json().catch(() => null)) as {
      ok?: boolean;
      resumen?: ResumenContable;
      error?: string;
    } | null;
    if (!res.ok || !json?.ok || !json.resumen) {
      throw new Error(json?.error || "No pudimos cargar el resumen");
    }
    const actual = json.resumen;
    const range = { desde: actual.periodo.startDate, hasta: actual.periodo.endDate };
    const [allGastos, allFacturas, allProveedores, pagos] = await Promise.all([
      fetchPaginasReporte<GastoRow & { categoria_nombre?: string }>(
        "/api/gm/contabilidad/gastos", range, token, "gastos",
      ),
      fetchPaginasReporte<FacturaWithSaldo & { proveedor_nombre?: string | null }>(
        "/api/gm/contabilidad/facturas", range, token, "facturas",
      ),
      fetchPaginasReporte<ProveedorRow>("/api/gm/contabilidad/proveedores", {}, token, "proveedores"),
      fetchPaginasReporte<ReportePago>(
        "/api/gm/reportes/ventas", { ...range, detalle: "pagos" }, token, "pagos",
      ),
    ]);

    verificarDetallePagos(pagos, { total_usd: actual.ingresos_usd });
    const activeGastos = allGastos.filter((g) => !g.anulado);
    const gastosCents = activeGastos.reduce((sum, g) => sum + Math.round(Number(g.monto_usd || 0) * 100), 0);
    if (
      activeGastos.length !== actual.egresos_count ||
      Math.abs(gastosCents - Math.round(actual.egresos_usd * 100)) > 1
    ) {
      throw new Error("Los gastos cambiaron durante la exportación. Volvé a exportar el reporte.");
    }

    const gastosPorCategoria: Record<string, number> = {};
    for (const c of actual.por_categoria) {
      const label = c.nombre || c.categoria_id;
      gastosPorCategoria[label] = (gastosPorCategoria[label] || 0) + c.total_usd;
    }
    const proveedoresMap = new Map(allProveedores.map((p) => [p.id, p.nombre]));

    const payload: ContabilidadWorkbookInput = {
      brand,
      periodoLabel: `${fechaVe(actual.periodo.startDate)} al ${fechaVe(actual.periodo.endDate)}`,
      ingresosUsd: actual.ingresos_usd,
      ingresosPedidos: actual.ingresos_count,
      gastosUsd: actual.egresos_usd,
      egresosCount: actual.egresos_count,
      resultadoNetoUsd: actual.resultado_usd,
      porPagarUsd: actual.por_pagar_usd,
      porPagarFacturas: actual.facturas_por_pagar.length,
      gastosPorCategoria,
      porMetodo: actual.por_metodo,
      pagos,
      conciliacion: actual.conciliacion,
      gastos: activeGastos.map((g) => ({
        fecha: g.fecha,
        categoria: g.categoria_nombre || categoriaById.get(g.categoria_id) || g.categoria_id,
        concepto: g.concepto,
        moneda: g.moneda,
        monto_original: Number(g.monto || 0),
        tasa_ves: g.tasa != null ? Number(g.tasa) : null,
        monto_usd: Number(g.monto_usd || 0),
        metodo_pago: labelMetodoPago(g.metodo_pago),
        referencia: g.referencia,
        notas: null,
      })),
      facturas: allFacturas.map((f) => ({
        numero: f.numero,
        fecha_emision: f.fecha,
        fecha_vencimiento: f.vencimiento,
        monto_usd: Number(f.monto_usd || 0),
        monto_pagado_usd: Number(f.pagado_usd || 0),
        estado: FACTURA_ESTADO_LABELS[f.estado] || f.estado,
        proveedores: { nombre: f.proveedor_nombre || proveedoresMap.get(f.proveedor_id) || "Proveedor" },
      })),
      proveedores: allProveedores.map((p) => ({
        nombre: p.nombre,
        rif: p.rif ?? null,
        telefono: p.telefono,
        categoria: p.activo ? "Activo" : "Inactivo",
        notas: p.nota,
      })),
    };
    return { payload, resumen: actual };
  }

  async function exportContabilidad(format: "excel" | "pdf") {
    setExporting(format);
    setError(null);
    try {
      const { payload, resumen: actual } = await loadContabilidadPayload();
      setResumen(actual);
      if (format === "excel") {
        const wb = await buildContabilidadWorkbook(payload);
        await downloadWorkbook(
          wb,
          `contabilidad-${actual.periodo.startDate}_a_${actual.periodo.endDate}.xlsx`,
        );
      } else {
        printExecutiveReport(buildContabilidadReportHtml(payload));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error exportando contabilidad");
    } finally {
      setExporting(null);
    }
  }

  async function exportLibroCsv(kind: "compras" | "ventas") {
    setExporting("excel");
    setError(null);
    try {
      const token = await getToken();
      if (!token) throw new Error("Sesión expirada. Recargá el panel.");
      const res = await fetch(
        `/api/gm/contabilidad/resumen?vista=${encodeURIComponent(vista)}&fecha=${encodeURIComponent(fecha)}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        resumen?: ResumenContable;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok || !json.resumen) {
        throw new Error(json?.error || "No pudimos cargar el resumen");
      }
      const actual = json.resumen;
      const range = { desde: actual.periodo.startDate, hasta: actual.periodo.endDate };
      if (kind === "compras") {
        const [allFacturas, allProveedores] = await Promise.all([
          fetchPaginasReporte<FacturaWithSaldo & { proveedor_nombre?: string | null }>(
            "/api/gm/contabilidad/facturas", range, token, "facturas",
          ),
          fetchPaginasReporte<ProveedorRow>("/api/gm/contabilidad/proveedores", {}, token, "proveedores"),
        ]);
        downloadCsv(
          `libro-compras-${range.desde}_a_${range.hasta}.csv`,
          LIBRO_COMPRAS_HEADERS,
          buildLibroComprasRows(allFacturas, allProveedores),
        );
        success("Libro de Compras (CSV) descargado");
      } else {
        const pagos = await fetchPaginasReporte<ReportePago>(
          "/api/gm/reportes/ventas", { ...range, detalle: "pagos" }, token, "pagos",
        );
        downloadCsv(
          `libro-ventas-${range.desde}_a_${range.hasta}.csv`,
          LIBRO_VENTAS_HEADERS,
          buildLibroVentasRows(pagos),
        );
        success("Libro de Ventas (CSV) descargado");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error exportando libro CSV");
    } finally {
      setExporting(null);
    }
  }

  const aging = useMemo(() => computeAgingFacturas(facturas, caracasToday()), [facturas]);

  async function onSelectFacturaEnGasto(facturaId: string) {
    setGFacturaId(facturaId);
    if (!facturaId) return;
    const fac = facturas.find((f) => f.id === facturaId);
    if (!fac) return;
    setGProveedorId(fac.proveedor_id);
    setGCategoria(fac.categoria_id);
    if (!gConcepto.trim()) {
      setGConcepto(`Pago factura ${fac.numero}`);
    }
    if (!gMonto.trim() && fac.saldo_usd > 0) {
      setGMoneda("USD");
      setGMonto(String(fac.saldo_usd));
    }
  }

  async function submitCategoriaNueva() {
    const nombre = catNueva.trim();
    if (nombre.length < 2) return;
    setBusy(true);
    const token = await getToken();
    if (!token) {
      setBusy(false);
      return;
    }
    const res = await fetch("/api/gm/contabilidad/categorias", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ nombre }),
    });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; categoria?: CategoriaGastoRow; error?: string } | null;
    setBusy(false);
    if (!res.ok || !json?.ok || !json.categoria) {
      toastError(json?.error || "No pudimos crear la categoría");
      return;
    }
    setCategorias((prev) => [...prev, json.categoria!]);
    setCatNueva("");
    success("Categoría creada");
  }

  async function toggleCategoria(c: CategoriaGastoRow) {
    setBusy(true);
    const token = await getToken();
    if (!token) {
      setBusy(false);
      return;
    }
    const res = await fetch("/api/gm/contabilidad/categorias", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ id: c.id, activa: !c.activa }),
    });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    setBusy(false);
    if (!res.ok || !json?.ok) {
      toastError(json?.error || "No pudimos actualizar la categoría");
      return;
    }
    setCategorias((prev) => prev.map((x) => (x.id === c.id ? { ...x, activa: !c.activa } : x)));
  }

  async function submitGasto(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    const montoNum = Number.parseFloat(gMonto);
    const tasaNum = gMoneda === "VES" ? Number.parseFloat(gTasa) : null;
    if (!Number.isFinite(montoNum) || montoNum <= 0) {
      setError("Indicá un monto válido mayor a 0.");
      return;
    }
    if (gMoneda === "VES" && (!tasaNum || !Number.isFinite(tasaNum) || tasaNum <= 0)) {
      setError("Para gastos en bolívares indicá una tasa mayor a 0.");
      return;
    }
    setBusy(true);
    setError(null);
    const token = await getToken();
    if (!token) {
      setError("Sesión expirada");
      setBusy(false);
      return;
    }
    const res = await fetch("/api/gm/contabilidad/gastos", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        fecha: gFecha,
        categoria_id: gCategoria,
        concepto: gConcepto.trim(),
        moneda: gMoneda,
        monto: montoNum,
        tasa: tasaNum,
        metodo_pago: gMetodo,
        referencia: gReferencia.trim() || null,
        proveedor_id: gProveedorId || null,
        factura_id: gFacturaId || null,
      }),
    });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    setBusy(false);
    if (!res.ok || !json?.ok) {
      setError(json?.error || "No pudimos registrar el gasto");
      toastError(json?.error || "No pudimos registrar el gasto");
      return;
    }
    setGConcepto("");
    setGMonto("");
    setGReferencia("");
    setGFacturaId("");
    success("Gasto registrado");
    await loadAll();
  }

  function startEditGasto(g: GastoRow) {
    setEditingGastoId(g.id);
    setEgFecha(g.fecha);
    setEgCategoria(g.categoria_id);
    setEgConcepto(g.concepto);
    setEgMetodo((METODOS_PAGO_LIBRO.includes(g.metodo_pago as MetodoPagoLibro) ? g.metodo_pago : "otro") as MetodoPagoLibro);
    setEgReferencia(g.referencia ?? "");
    setError(null);
  }

  async function saveEditGasto(id: string) {
    if (!egConcepto.trim()) {
      setError("Indicá el concepto del gasto.");
      return;
    }
    setBusy(true);
    setError(null);
    const token = await getToken();
    if (!token) {
      setBusy(false);
      setError("Sesión expirada");
      return;
    }
    const res = await fetch("/api/gm/contabilidad/gastos", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        id,
        fecha: egFecha,
        categoria_id: egCategoria,
        concepto: egConcepto.trim(),
        metodo_pago: egMetodo,
        referencia: egReferencia.trim() || null,
      }),
    });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    setBusy(false);
    if (!res.ok || !json?.ok) {
      const msg = json?.error || "No pudimos actualizar el gasto";
      setError(msg);
      toastError(msg);
      return;
    }
    setEditingGastoId(null);
    success("Gasto actualizado");
    await loadAll();
  }

  function startEditFactura(f: FacturaWithSaldo) {
    setEditingFacturaId(f.id);
    setEfCategoria(f.categoria_id);
    setEfNumeroControl(f.numero_control ?? "");
    setEfVencimiento(f.vencimiento ?? "");
    setEfNotas(f.notas ?? "");
    setError(null);
  }

  async function saveEditFactura(id: string) {
    setBusy(true);
    setError(null);
    const token = await getToken();
    if (!token) {
      setBusy(false);
      setError("Sesión expirada");
      return;
    }
    const res = await fetch("/api/gm/contabilidad/facturas", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        id,
        categoria_id: efCategoria,
        numero_control: efNumeroControl.trim() || null,
        vencimiento: efVencimiento || null,
        notas: efNotas.trim() || null,
      }),
    });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    setBusy(false);
    if (!res.ok || !json?.ok) {
      const msg = json?.error || "No pudimos actualizar la factura";
      setError(msg);
      toastError(msg);
      return;
    }
    setEditingFacturaId(null);
    success("Factura actualizada");
    await loadAll();
  }

  function askAnularGasto(id: string) {
    setConfirmReq({
      title: "Anular gasto",
      message: "¿Anular este gasto? El movimiento queda en el libro como anulado.",
      confirmLabel: "Anular",
      danger: true,
      onConfirm: () => anularGasto(id),
    });
  }

  async function anularGasto(id: string) {
    setBusy(true);
    setError(null);
    const token = await getToken();
    if (!token) {
      setBusy(false);
      setError("Sesión expirada");
      throw new Error("confirm-failed");
    }
    const res = await fetch("/api/gm/contabilidad/gastos", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ id, anulado: true }),
    });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    setBusy(false);
    if (!res.ok || !json?.ok) {
      setError(json?.error || "No pudimos anular el gasto");
      toastError(json?.error || "No pudimos anular el gasto");
      throw new Error("confirm-failed");
    }
    success("Gasto anulado");
    await loadAll();
  }

  async function submitFactura(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    const montoNum = Number.parseFloat(fMonto);
    const tasaNum = fMoneda === "VES" ? Number.parseFloat(fTasa) : null;
    if (!fProveedorId) {
      setError("Seleccioná un proveedor.");
      return;
    }
    if (!Number.isFinite(montoNum) || montoNum <= 0) {
      setError("Indicá un monto válido mayor a 0.");
      return;
    }
    setBusy(true);
    setError(null);
    const token = await getToken();
    if (!token) {
      setError("Sesión expirada");
      setBusy(false);
      return;
    }
    const res = await fetch("/api/gm/contabilidad/facturas", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        proveedor_id: fProveedorId,
        numero: fNumero.trim(),
        fecha: fFecha,
        vencimiento: fVencimiento || null,
        categoria_id: fCategoria,
        moneda: fMoneda,
        monto: montoNum,
        tasa: tasaNum,
        numero_control: fNumeroControl.trim() || null,
        iva_pct: fIvaPct.trim() ? Number.parseFloat(fIvaPct) || 0 : 0,
        iva_usd: fIvaUsd.trim() ? Number.parseFloat(fIvaUsd) || 0 : 0,
        exento_usd: fExentoUsd.trim() ? Number.parseFloat(fExentoUsd) || 0 : 0,
        retencion_iva_usd: fRetIvaUsd.trim() ? Number.parseFloat(fRetIvaUsd) || 0 : 0,
        retencion_islr_usd: fRetIslrUsd.trim() ? Number.parseFloat(fRetIslrUsd) || 0 : 0,
        notas: fNotas.trim() || null,
      }),
    });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    setBusy(false);
    if (!res.ok || !json?.ok) {
      setError(json?.error || "No pudimos registrar la factura");
      toastError(json?.error || "No pudimos registrar la factura");
      return;
    }
    setFNumero("");
    setFMonto("");
    setFVencimiento("");
    setFNumeroControl("");
    setFIvaPct("");
    setFIvaUsd("");
    setFExentoUsd("");
    setFRetIvaUsd("");
    setFRetIslrUsd("");
    setFNotas("");
    success("Factura registrada");
    await loadAll();
  }

  function askAnularFactura(id: string) {
    setConfirmReq({
      title: "Anular factura",
      message: "¿Anular esta factura? Solo se puede anular si no tiene pagos activos.",
      confirmLabel: "Anular",
      danger: true,
      onConfirm: () => anularFactura(id),
    });
  }

  async function anularFactura(id: string) {
    setBusy(true);
    setError(null);
    const token = await getToken();
    if (!token) {
      setBusy(false);
      setError("Sesión expirada");
      throw new Error("confirm-failed");
    }
    const res = await fetch("/api/gm/contabilidad/facturas", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ id, anulada: true }),
    });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    setBusy(false);
    if (!res.ok || !json?.ok) {
      setError(json?.error || "No pudimos anular la factura");
      toastError(json?.error || "No pudimos anular la factura");
      throw new Error("confirm-failed");
    }
    success("Factura anulada");
    await loadAll();
  }

  function resetProveedorForm() {
    setEditingProveedorId(null);
    setPNombre("");
    setPRif("");
    setPTelefono("");
    setPEmail("");
    setPDireccion("");
    setPNota("");
  }

  function startEditProveedor(p: ProveedorRow) {
    setEditingProveedorId(p.id);
    setPNombre(p.nombre);
    setPRif(p.rif ?? "");
    setPTelefono(p.telefono ?? "");
    setPEmail(p.email ?? "");
    setPDireccion(p.direccion ?? "");
    setPNota(p.nota ?? "");
    setError(null);
  }

  async function submitProveedor(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!pNombre.trim()) {
      setError("Indicá el nombre del proveedor.");
      return;
    }
    setBusy(true);
    setError(null);
    const token = await getToken();
    if (!token) {
      setError("Sesión expirada");
      setBusy(false);
      return;
    }
    const isEdit = Boolean(editingProveedorId);
    const res = await fetch("/api/gm/contabilidad/proveedores", {
      method: isEdit ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        ...(isEdit ? { id: editingProveedorId } : {}),
        nombre: pNombre.trim(),
        rif: pRif.trim() || null,
        telefono: pTelefono.trim() || null,
        email: pEmail.trim() || null,
        direccion: pDireccion.trim() || null,
        nota: pNota.trim() || null,
      }),
    });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    setBusy(false);
    if (!res.ok || !json?.ok) {
      const msg = json?.error || (isEdit ? "No pudimos actualizar el proveedor" : "No pudimos crear el proveedor");
      setError(msg);
      toastError(msg);
      return;
    }
    resetProveedorForm();
    success(isEdit ? "Proveedor actualizado" : "Proveedor creado");
    await loadAll();
  }

  async function toggleProveedor(p: ProveedorRow) {
    setBusy(true);
    setError(null);
    const token = await getToken();
    if (!token) {
      setBusy(false);
      return;
    }
    const res = await fetch("/api/gm/contabilidad/proveedores", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ id: p.id, activo: !p.activo }),
    });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    setBusy(false);
    if (!res.ok || !json?.ok) {
      setError(json?.error || "No pudimos actualizar el proveedor");
      toastError(json?.error || "No pudimos actualizar el proveedor");
      return;
    }
    await loadAll();
  }

  const segments: { id: Segment; label: string; count?: number }[] = [
    { id: "resumen", label: "Resumen" },
    { id: "gastos", label: "Gastos", count: gastos.filter((g) => !g.anulado).length },
    { id: "facturas", label: "Facturas", count: facturasAbiertas.length },
    { id: "proveedores", label: "Proveedores", count: proveedoresActivos.length },
    { id: "tesoreria", label: "Tesorería" },
    { id: "cierres", label: "Cierres" },
  ];

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
        <div className="flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto">
          {segments.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setSegment(s.id);
                setError(null);
              }}
              className={`inline-flex h-8 items-center gap-1.5 border px-3 text-[12px] font-medium transition-colors ${
                segment === s.id
                  ? "border-[var(--color-orange)]/70 bg-[var(--color-orange)]/15 text-white"
                  : "border-white/10 bg-black/30 text-white/60 hover:text-white"
              }`}
            >
              <span>{s.label}</span>
              {s.count !== undefined && (
                <span className="tabular-nums text-[11px] text-white/45">{s.count}</span>
              )}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(segment === "gastos" || segment === "facturas") && (
            <>
              <input
                type="date"
                value={libroDesde}
                onChange={(e) => setLibroDesde(e.target.value)}
                aria-label="Desde"
                className="h-8 border border-white/10 bg-black/40 px-2 text-[12px] text-white"
              />
              <span className="text-white/55">a</span>
              <input
                type="date"
                value={libroHasta}
                onChange={(e) => setLibroHasta(e.target.value)}
                aria-label="Hasta"
                className="h-8 border border-white/10 bg-black/40 px-2 text-[12px] text-white"
              />
              <span className="text-[11px] tabular-nums text-white/55">
                {fechaVe(libroDesde)} – {fechaVe(libroHasta)}
              </span>
            </>
          )}
          {segment === "resumen" && (
            <>
              <div className="flex border border-white/10 bg-black/30">
                {(["dia", "mes", "ano"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => {
                      setVista(v);
                      void loadResumen(v, fecha);
                    }}
                    className={`h-8 px-2.5 text-[11px] uppercase tracking-wider ${
                      vista === v ? "bg-white/10 text-white" : "text-white/50 hover:text-white"
                    }`}
                  >
                    {v === "dia" ? "Día" : v === "mes" ? "Mes" : "Año"}
                  </button>
                ))}
              </div>
              <input
                type="date"
                value={fecha}
                onChange={(e) => {
                  const next = e.target.value;
                  setFecha(next);
                  if (next) void loadResumen(vista, next);
                }}
                aria-label="Fecha de corte"
                className="h-8 border border-white/10 bg-black/40 px-2 text-[12px] text-white focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
              />
              {fecha && (
                <span className="text-[11px] tabular-nums text-white/55">{fechaVe(fecha)}</span>
              )}
            </>
          )}
          <button
            type="button"
            disabled={loading || exporting !== null}
            onClick={() => void exportContabilidad("excel")}
            className="inline-flex h-8 items-center gap-1.5 border border-[var(--color-orange)]/50 bg-[var(--color-orange)]/15 px-2.5 text-[11px] font-semibold text-white transition hover:bg-[var(--color-orange)]/25 disabled:opacity-40"
          >
            {exporting === "excel" ? <Spinner /> : null}
            Excel (.xlsx)
          </button>
          <button
            type="button"
            disabled={loading || exporting !== null}
            onClick={() => void exportContabilidad("pdf")}
            className="inline-flex h-8 items-center gap-1.5 border border-white/15 bg-white/[0.04] px-2.5 text-[11px] font-semibold text-white/85 transition hover:border-white/35 hover:text-white disabled:opacity-40"
          >
            PDF / Imprimir
          </button>
          <button
            type="button"
            disabled={loading || exporting !== null}
            onClick={() => void exportLibroCsv("compras")}
            className="inline-flex h-8 items-center gap-1.5 border border-white/15 bg-white/[0.04] px-2.5 text-[11px] font-medium text-white/80 transition hover:border-[var(--color-orange)]/60 hover:text-white disabled:opacity-40"
          >
            CSV Compras
          </button>
          <button
            type="button"
            disabled={loading || exporting !== null}
            onClick={() => void exportLibroCsv("ventas")}
            className="inline-flex h-8 items-center gap-1.5 border border-white/15 bg-white/[0.04] px-2.5 text-[11px] font-medium text-white/80 transition hover:border-[var(--color-orange)]/60 hover:text-white disabled:opacity-40"
          >
            CSV Ventas
          </button>
          <StaffIconButton label="Recargar contabilidad" disabled={loading || busy} onClick={() => void loadAll()}>
            <CariIcon name="refresh" size={16} className={loading ? "animate-spin" : undefined} />
          </StaffIconButton>
        </div>
      </header>

      {error && (
        <div className="mt-2 shrink-0 border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-[12px] text-red-200" role="alert">
          {error}
        </div>
      )}

      {!loading && ((segment === "gastos" && gastos.length >= 300) || (segment === "facturas" && facturas.length >= 300)) && (
        <p className="mt-2 shrink-0 text-[12px] text-amber-200" role="status">
          Esta lista muestra los 300 registros más recientes. Las exportaciones incluyen todos los registros del período del resumen.
        </p>
      )}

      {loading ? (
        <GmContabilidadSkeleton />
      ) : segment === "resumen" ? (
        !resumen ? (
          <div className="mt-4 flex flex-col items-center justify-center gap-3 border border-white/10 bg-[var(--color-panel)] p-8 text-center">
            <p className="text-[14px] text-white/70">No pudimos cargar el resumen del período.</p>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="min-h-10 bg-[var(--color-orange)] px-4 text-[13px] font-bold text-black transition hover:bg-[var(--color-orange-soft)]"
            >
              Reintentar
            </button>
          </div>
        ) : (
        <div className="cari-scroll-ghost mt-3 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
          <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
            <Card className="p-3">
              <p className="text-[11px] uppercase tracking-wider text-white/45">Ingresos cobrados</p>
              <div className="mt-1.5">
                <StaffTotal
                  usdAmount={resumen.ingresos_usd}
                  tasa={usdVes}
                  usdClassName="font-display text-xl leading-none text-white tabular-nums"
                  bsClassName="mt-0.5 text-[11px] text-white/45 tabular-nums"
                />
              </div>
              <p className="mt-1 text-[11px] text-white/35">
                {resumen.ingresos_count} pedidos · neto · ref. BCV actual
              </p>
            </Card>
            <Card className="p-3">
              <p className="text-[11px] uppercase tracking-wider text-white/45">Egresos pagados</p>
              <div className="mt-1.5">
                <StaffTotal
                  usdAmount={resumen.egresos_usd}
                  tasa={usdVes}
                  usdClassName="font-display text-xl leading-none text-white tabular-nums"
                  bsClassName="mt-0.5 text-[11px] text-white/45 tabular-nums"
                />
              </div>
              <p className="mt-1 text-[11px] text-white/35">{resumen.egresos_count} gastos · ref. BCV actual</p>
            </Card>
            <Card className="p-3">
              <p className="text-[11px] uppercase tracking-wider text-white/45">Resultado</p>
              <p
                className={`mt-1.5 font-display text-xl leading-none tabular-nums ${
                  resumen.resultado_usd >= 0 ? "text-emerald-300" : "text-red-300"
                }`}
              >
                {fmtUsd(resumen.resultado_usd)}
              </p>
              <p className="mt-1 text-[11px] text-white/35">
                {fechaVe(resumen.periodo.startDate)} → {fechaVe(resumen.periodo.endDate)}
              </p>
            </Card>
            <Card className="p-3">
              <p className="text-[11px] uppercase tracking-wider text-white/45">Por pagar</p>
              <p className="mt-1.5 font-display text-xl leading-none text-[var(--color-orange)] tabular-nums">
                {fmtUsd(resumen.por_pagar_usd)}
              </p>
              <p className="mt-1 text-[11px] text-white/35">
                {resumen.facturas_por_pagar.length} facturas abiertas
              </p>
            </Card>
          </div>

          {resumen.conciliacion && <ConciliacionReportePanel conciliacion={resumen.conciliacion} />}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <Card className="p-3">
              <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-1.5">
                <h3 className="font-display text-[13px] uppercase tracking-tight text-white">
                  Ingresos por método
                </h3>
                <Badge tone="neutral">{resumen.por_metodo.length}</Badge>
              </div>
              {resumen.por_metodo.length === 0 ? (
                <p className="py-4 text-[12px] text-white/40">Sin cobros en este período.</p>
              ) : (
                <ul className="space-y-1.5">
                  {resumen.por_metodo.map((m) => (
                    <li key={m.metodo} className="flex items-center justify-between text-[13px]">
                      <span className="text-white/75">
                        {labelMetodoPago(m.metodo)}
                        <span className="ml-1.5 text-[11px] text-white/35">({m.count})</span>
                      </span>
                      <span className="tabular-nums text-white">{fmtUsd(m.total_usd)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="p-3">
              <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-1.5">
                <h3 className="font-display text-[13px] uppercase tracking-tight text-white">
                  Egresos por categoría
                </h3>
                <Badge tone="neutral">{resumen.por_categoria.length}</Badge>
              </div>
              {resumen.por_categoria.length === 0 ? (
                <p className="py-4 text-[12px] text-white/40">Sin gastos en este período.</p>
              ) : (
                <ul className="space-y-1.5">
                  {resumen.por_categoria.map((c) => (
                    <li key={c.categoria_id} className="flex items-center justify-between text-[13px]">
                      <span className="text-white/75">
                        {c.nombre}
                        <span className="ml-1.5 text-[11px] text-white/35">({c.count})</span>
                      </span>
                      <span className="tabular-nums text-white">{fmtUsd(c.total_usd)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <Card className="p-3">
            <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-1.5">
              <h3 className="font-display text-[13px] uppercase tracking-tight text-white">
                Facturas por pagar
              </h3>
              <Badge tone={resumen.facturas_por_pagar.length > 0 ? "orange" : "neutral"}>
                {resumen.facturas_por_pagar.length}
              </Badge>
            </div>
            {resumen.facturas_por_pagar.length === 0 ? (
              <p className="py-3 text-[12px] text-white/40">Al día: sin saldo pendiente con proveedores.</p>
            ) : (
              <ul className="divide-y divide-white/5">
                {resumen.facturas_por_pagar.slice(0, 8).map((f) => (
                  <li key={f.id} className="flex items-center justify-between gap-2 py-2 text-[13px]">
                    <div className="min-w-0">
                      <p className="truncate text-white">
                        {proveedorById.get(f.proveedor_id) || "Proveedor"} · #{f.numero}
                      </p>
                      <p className="text-[11px] text-white/40">
                        Fecha {f.fecha}
                        {f.vencimiento ? ` · vence ${f.vencimiento}` : ""}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="tabular-nums text-[var(--color-orange)]">{fmtUsd(f.saldo_usd)}</p>
                      <p className="text-[11px] text-white/35 tabular-nums">de {fmtUsd(f.monto_usd)}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
        )
      ) : segment === "gastos" ? (
        <MobileSplitView
          listLabel="Gastos"
          formLabel="+ Nuevo gasto"
          count={gastos.length}
          className="mt-2"
          form={
            <div className="lg:cari-scroll-ghost lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:pr-1">
              <Card className="p-3">
              <h3 className="mb-2.5 border-b border-white/10 pb-1.5 font-display text-[13px] uppercase tracking-tight text-white">
                Registrar gasto
              </h3>
              <form onSubmit={submitGasto} className="space-y-2.5">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className={labelCls}>Fecha</label>
                    <input
                      type="date"
                      required
                      value={gFecha}
                      onChange={(e) => setGFecha(e.target.value)}
                      className={fieldCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Categoría</label>
                    <MenuSelect
                      label="Categoría"
                      value={gCategoria}
                      onChange={setGCategoria}
                      options={categorias.map((c) => ({ value: c.id, label: c.nombre }))}
                    />
                  </div>
                </div>

                <div>
                  <label className={labelCls}>Concepto</label>
                  <input
                    type="text"
                    required
                    placeholder="Ej. Compra de carne, hielo, alquiler"
                    value={gConcepto}
                    onChange={(e) => setGConcepto(e.target.value)}
                    className={fieldCls}
                  />
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div>
                    <label className={labelCls}>Moneda</label>
                    <MenuSelect
                      label="Moneda"
                      value={gMoneda}
                      onChange={(next) => setGMoneda(next as Moneda)}
                      options={[
                        { value: "USD", label: "USD" },
                        { value: "VES", label: "VES" },
                        { value: "USDT", label: "USDT" },
                      ]}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Monto</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={gMonto}
                      onChange={(e) => setGMonto(e.target.value)}
                      className={fieldCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Tasa Bs/$</label>
                    <input
                      type="number"
                      step="0.0001"
                      min="0.0001"
                      disabled={gMoneda !== "VES"}
                      required={gMoneda === "VES"}
                      value={gMoneda === "VES" ? gTasa : ""}
                      onChange={(e) => setGTasa(e.target.value)}
                      placeholder={gMoneda !== "VES" ? "—" : "BCV"}
                      className={`${fieldCls} disabled:opacity-40`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className={labelCls}>Método</label>
                    <MenuSelect
                      label="Método"
                      value={gMetodo}
                      onChange={(next) => setGMetodo(next as MetodoPagoLibro)}
                      options={METODOS_PAGO_LIBRO.map((m) => ({ value: m, label: labelMetodoPago(m) }))}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Referencia</label>
                    <input
                      type="text"
                      placeholder="Opcional"
                      value={gReferencia}
                      onChange={(e) => setGReferencia(e.target.value)}
                      className={fieldCls}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className={labelCls}>Factura (opcional)</label>
                    <MenuSelect
                      label="Factura (opcional)"
                      value={gFacturaId}
                      onChange={(next) => void onSelectFacturaEnGasto(next)}
                      options={[
                        { value: "", label: "Sin factura" },
                        ...facturasAbiertas.map((f) => ({
                          value: f.id,
                          label: `#${f.numero} · ${proveedorById.get(f.proveedor_id) || "Prov."} (${formatPrice(f.saldo_usd)})`,
                        })),
                      ]}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Proveedor (opcional)</label>
                    <MenuSelect
                      label="Proveedor (opcional)"
                      value={gProveedorId}
                      onChange={setGProveedorId}
                      options={[
                        { value: "", label: "Ninguno" },
                        ...proveedoresActivos.map((p) => ({ value: p.id, label: p.nombre })),
                      ]}
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-11 w-full bg-[var(--color-orange)] text-[12px] font-semibold uppercase tracking-wider text-black transition-opacity hover:opacity-90 disabled:opacity-50 sm:min-h-9"
                >
                  {busy ? "Guardando…" : "Guardar gasto"}
                </button>
              </form>
            </Card>
            <Card className="mt-3 p-3.5">
              <button
                type="button"
                onClick={() => setCatsOpen((v) => !v)}
                className="flex w-full items-center justify-between text-left text-[12px] font-semibold uppercase tracking-wider text-white/80 hover:text-white"
              >
                <span>Categorías de gasto ({categorias.length})</span>
                <span className="text-[11px] font-normal text-white/50">{catsOpen ? "Ocultar" : "Gestionar"}</span>
              </button>
              {catsOpen && (
                <div className="mt-2.5 space-y-2 border-t border-white/10 pt-2.5">
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={catNueva}
                      onChange={(e) => setCatNueva(e.target.value)}
                      placeholder="Nueva categoría (ej. Delivery)"
                      className={fieldCls}
                    />
                    <button
                      type="button"
                      disabled={busy || catNueva.trim().length < 2}
                      onClick={() => void submitCategoriaNueva()}
                      className="shrink-0 border border-white/15 px-3 text-[11px] font-medium text-white/85 hover:border-[var(--color-orange)]/60 hover:text-white disabled:opacity-40"
                    >
                      Agregar
                    </button>
                  </div>
                  <ul className="divide-y divide-white/[0.06] text-[12px]">
                    {categorias.map((c) => (
                      <li key={c.id} className="flex items-center justify-between py-1.5">
                        <span className={c.activa ? "text-white/85" : "text-white/40 line-through"}>{c.nombre}</span>
                        <Toggle
                          checked={c.activa}
                          onChange={() => void toggleCategoria(c)}
                          label={c.activa ? "Activa" : "Inactiva"}
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>
            </div>
          }
          list={
          <div className="flex flex-col lg:min-h-0 lg:overflow-hidden">
            {gastos.length === 0 ? (
              <EmptyState
                icon="bag"
                title="Sin gastos"
                description="Cuando cargues gastos o pagos a proveedores aparecen acá."
                className="min-h-0 flex-1"
              />
            ) : (
              <ul className="divide-y divide-white/10 lg:cari-scroll-ghost lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pr-1">
                {gastos.map((g) =>
                  editingGastoId === g.id ? (
                    <li key={g.id} className="space-y-2 bg-white/[0.03] p-2.5 text-[13px]">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input
                          className={fieldCls}
                          value={egConcepto}
                          onChange={(e) => setEgConcepto(e.target.value)}
                          placeholder="Concepto"
                          aria-label="Concepto del gasto"
                        />
                        <input
                          type="date"
                          className={fieldCls}
                          value={egFecha}
                          onChange={(e) => setEgFecha(e.target.value)}
                          aria-label="Fecha del gasto"
                        />
                        <select
                          className={fieldCls}
                          value={egCategoria}
                          onChange={(e) => setEgCategoria(e.target.value)}
                          aria-label="Categoría del gasto"
                        >
                          {categorias.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.nombre}
                            </option>
                          ))}
                        </select>
                        <select
                          className={fieldCls}
                          value={egMetodo}
                          onChange={(e) => setEgMetodo(e.target.value as MetodoPagoLibro)}
                          aria-label="Método de pago"
                        >
                          {METODOS_PAGO_LIBRO.map((m) => (
                            <option key={m} value={m}>
                              {labelMetodoPago(m)}
                            </option>
                          ))}
                        </select>
                        <input
                          className={`${fieldCls} sm:col-span-2`}
                          value={egReferencia}
                          onChange={(e) => setEgReferencia(e.target.value)}
                          placeholder="Referencia (opcional)"
                          aria-label="Referencia del gasto"
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setEditingGastoId(null)}
                          className="border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:text-white"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void saveEditGasto(g.id)}
                          className="border border-[var(--color-orange)]/60 bg-[var(--color-orange)]/15 px-2.5 py-1 text-[11px] text-[var(--color-orange)] hover:bg-[var(--color-orange)]/25"
                        >
                          Guardar
                        </button>
                      </div>
                    </li>
                  ) : (
                    <li
                      key={g.id}
                      className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-2.5 text-[13px] sm:flex-nowrap ${
                        g.anulado ? "opacity-45 line-through" : ""
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-white">
                          {g.concepto}
                          <span className="ml-2 text-[11px] text-white/40">
                            {categoriaById.get(g.categoria_id) || g.categoria_id}
                          </span>
                        </p>
                        <p className="text-[11px] text-white/40">
                          {g.fecha} · {labelMetodoPago(g.metodo_pago)}
                          {g.proveedor_id ? ` · ${proveedorById.get(g.proveedor_id) || ""}` : ""}
                          {g.moneda === "VES"
                            ? ` · Bs ${Number(g.monto).toFixed(2)}`
                            : g.moneda === "USDT"
                              ? ` · ${Number(g.monto).toFixed(2)} USDT`
                              : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="tabular-nums text-white">{fmtUsd(Number(g.monto_usd))}</span>
                        {!g.anulado && (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => startEditGasto(g)}
                              className="border border-white/15 px-2 py-1 text-[11px] text-white/60 hover:border-white/40 hover:text-white"
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => askAnularGasto(g.id)}
                              className="border border-white/15 px-2 py-1 text-[11px] text-white/60 hover:border-red-400/50 hover:text-red-300"
                            >
                              Anular
                            </button>
                          </>
                        )}
                      </div>
                    </li>
                  ),
                )}
              </ul>
            )}
          </div>
          }
        />
      ) : segment === "facturas" ? (
        <MobileSplitView
          listLabel="Facturas"
          formLabel="+ Nueva factura"
          count={facturas.length}
          className="mt-2"
          form={
            <div className="lg:cari-scroll-ghost lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:pr-1">
              <Card className="p-3">
              <h3 className="mb-2.5 border-b border-white/10 pb-1.5 font-display text-[13px] uppercase tracking-tight text-white">
                Nueva factura de compra
              </h3>
              <form onSubmit={submitFactura} className="space-y-2.5">
                <div>
                  <label className={labelCls}>Proveedor</label>
                  <MenuSelect
                    label="Proveedor"
                    value={fProveedorId}
                    onChange={setFProveedorId}
                    options={[
                      { value: "", label: "Seleccionar…" },
                      ...proveedoresActivos.map((p) => ({ value: p.id, label: p.nombre })),
                    ]}
                  />
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className={labelCls}>Número</label>
                    <input
                      type="text"
                      required
                      placeholder="Ej. FAC-0012"
                      value={fNumero}
                      onChange={(e) => setFNumero(e.target.value)}
                      className={fieldCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Categoría</label>
                    <MenuSelect
                      label="Categoría"
                      value={fCategoria}
                      onChange={setFCategoria}
                      options={categorias.map((c) => ({ value: c.id, label: c.nombre }))}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className={labelCls}>Fecha</label>
                    <input
                      type="date"
                      required
                      value={fFecha}
                      onChange={(e) => setFFecha(e.target.value)}
                      className={fieldCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Vencimiento</label>
                    <input
                      type="date"
                      value={fVencimiento}
                      onChange={(e) => setFVencimiento(e.target.value)}
                      className={fieldCls}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div>
                    <label className={labelCls}>Moneda</label>
                    <MenuSelect
                      label="Moneda"
                      value={fMoneda}
                      onChange={(next) => setFMoneda(next as Moneda)}
                      options={[
                        { value: "USD", label: "USD" },
                        { value: "VES", label: "VES" },
                        { value: "USDT", label: "USDT" },
                      ]}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Monto</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={fMonto}
                      onChange={(e) => setFMonto(e.target.value)}
                      className={fieldCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Tasa Bs/$</label>
                    <input
                      type="number"
                      step="0.0001"
                      min="0.0001"
                      disabled={fMoneda !== "VES"}
                      required={fMoneda === "VES"}
                      value={fMoneda === "VES" ? fTasa : ""}
                      onChange={(e) => setFTasa(e.target.value)}
                      placeholder={fMoneda !== "VES" ? "—" : "BCV"}
                      className={`${fieldCls} disabled:opacity-40`}
                    />
                  </div>
                </div>

                <details className="border border-white/10 bg-black/20 p-2">
                  <summary className="cursor-pointer text-[11px] font-medium uppercase tracking-wider text-white/60 hover:text-white">
                    Datos fiscales VE (opcional)
                  </summary>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <div className="col-span-2">
                      <label className={labelCls}>N° Control</label>
                      <input
                        type="text"
                        maxLength={60}
                        placeholder="Ej. 00-001234"
                        value={fNumeroControl}
                        onChange={(e) => setFNumeroControl(e.target.value)}
                        className={fieldCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Exento USD</label>
                      <input type="number" step="0.01" min="0" value={fExentoUsd} onChange={(e) => setFExentoUsd(e.target.value)} className={fieldCls} />
                    </div>
                    <div>
                      <label className={labelCls}>IVA %</label>
                      <input type="number" step="0.01" min="0" max="100" placeholder="16" value={fIvaPct} onChange={(e) => setFIvaPct(e.target.value)} className={fieldCls} />
                    </div>
                    <div>
                      <label className={labelCls}>IVA USD</label>
                      <input type="number" step="0.01" min="0" value={fIvaUsd} onChange={(e) => setFIvaUsd(e.target.value)} className={fieldCls} />
                    </div>
                    <div>
                      <label className={labelCls}>Ret. IVA USD</label>
                      <input type="number" step="0.01" min="0" value={fRetIvaUsd} onChange={(e) => setFRetIvaUsd(e.target.value)} className={fieldCls} />
                    </div>
                    <div className="col-span-2">
                      <label className={labelCls}>Ret. ISLR USD</label>
                      <input type="number" step="0.01" min="0" value={fRetIslrUsd} onChange={(e) => setFRetIslrUsd(e.target.value)} className={fieldCls} />
                    </div>
                  </div>
                </details>

                <div>
                  <label className={labelCls}>Notas</label>
                  <input
                    type="text"
                    placeholder="Opcional"
                    value={fNotas}
                    onChange={(e) => setFNotas(e.target.value)}
                    className={fieldCls}
                  />
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-11 w-full bg-[var(--color-orange)] text-[12px] font-semibold uppercase tracking-wider text-black transition-opacity hover:opacity-90 disabled:opacity-50 sm:min-h-9"
                >
                  {busy ? "Guardando…" : "Guardar factura"}
                </button>
              </form>
            </Card>
            </div>
          }
          list={
          <div className="flex flex-col lg:min-h-0 lg:overflow-hidden">
            {facturasAbiertas.length > 0 && (
              <div className="mb-2 grid shrink-0 grid-cols-2 gap-1.5 sm:grid-cols-4">
                <div className="border border-white/10 bg-black/25 px-2.5 py-1.5">
                  <p className="text-[10px] uppercase tracking-wider text-white/45">Al día</p>
                  <p className="text-[13px] font-semibold tabular-nums text-emerald-300">{fmtUsd(aging.al_dia.saldo_usd)}</p>
                  <p className="text-[10px] text-white/40">{aging.al_dia.count} fac.</p>
                </div>
                <div className="border border-white/10 bg-black/25 px-2.5 py-1.5">
                  <p className="text-[10px] uppercase tracking-wider text-white/45">Venc. 1-30d</p>
                  <p className="text-[13px] font-semibold tabular-nums text-amber-300">{fmtUsd(aging.vencida_1_30.saldo_usd)}</p>
                  <p className="text-[10px] text-white/40">{aging.vencida_1_30.count} fac.</p>
                </div>
                <div className="border border-white/10 bg-black/25 px-2.5 py-1.5">
                  <p className="text-[10px] uppercase tracking-wider text-white/45">Venc. 31-60d</p>
                  <p className="text-[13px] font-semibold tabular-nums text-orange-300">{fmtUsd(aging.vencida_31_60.saldo_usd)}</p>
                  <p className="text-[10px] text-white/40">{aging.vencida_31_60.count} fac.</p>
                </div>
                <div className="border border-white/10 bg-black/25 px-2.5 py-1.5">
                  <p className="text-[10px] uppercase tracking-wider text-white/45">Venc. +60d</p>
                  <p className="text-[13px] font-semibold tabular-nums text-red-300">{fmtUsd(aging.vencida_60_mas.saldo_usd)}</p>
                  <p className="text-[10px] text-white/40">{aging.vencida_60_mas.count} fac.</p>
                </div>
              </div>
            )}
            {facturas.length === 0 ? (
              <EmptyState
                icon="bag"
                title="Sin facturas"
                description="Cargá facturas de proveedores para llevar el saldo por pagar."
                className="min-h-0 flex-1"
              />
            ) : (
              <ul className="divide-y divide-white/10 lg:cari-scroll-ghost lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pr-1">
                {facturas.map((f) =>
                  editingFacturaId === f.id ? (
                    <li key={f.id} className="space-y-2 bg-white/[0.03] p-2.5 text-[13px]">
                      <p className="text-[12px] text-white/75">
                        {proveedorById.get(f.proveedor_id) || "Proveedor"} · #{f.numero}
                      </p>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <select
                          className={fieldCls}
                          value={efCategoria}
                          onChange={(e) => setEfCategoria(e.target.value)}
                          aria-label="Categoría de la factura"
                        >
                          {categorias.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.nombre}
                            </option>
                          ))}
                        </select>
                        <input
                          className={fieldCls}
                          value={efNumeroControl}
                          onChange={(e) => setEfNumeroControl(e.target.value)}
                          placeholder="N° control (opcional)"
                          aria-label="Número de control"
                        />
                        <input
                          type="date"
                          className={fieldCls}
                          value={efVencimiento}
                          onChange={(e) => setEfVencimiento(e.target.value)}
                          aria-label="Fecha de vencimiento"
                        />
                        <input
                          className={fieldCls}
                          value={efNotas}
                          onChange={(e) => setEfNotas(e.target.value)}
                          placeholder="Notas (opcional)"
                          aria-label="Notas de la factura"
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setEditingFacturaId(null)}
                          className="border border-white/15 px-2.5 py-1 text-[11px] text-white/70 hover:text-white"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void saveEditFactura(f.id)}
                          className="border border-[var(--color-orange)]/60 bg-[var(--color-orange)]/15 px-2.5 py-1 text-[11px] text-[var(--color-orange)] hover:bg-[var(--color-orange)]/25"
                        >
                          Guardar
                        </button>
                      </div>
                    </li>
                  ) : (
                    <li key={f.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-2.5 text-[13px] sm:flex-nowrap">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-white">
                            {proveedorById.get(f.proveedor_id) || "Proveedor"} · #{f.numero}
                          </span>
                          <Badge tone={estadoTone(f.estado)}>{FACTURA_ESTADO_LABELS[f.estado]}</Badge>
                        </div>
                        <p className="mt-0.5 text-[11px] text-white/40">
                          {f.fecha}
                          {f.vencimiento ? ` · vence ${f.vencimiento}` : ""}
                          {` · ${categoriaById.get(f.categoria_id) || f.categoria_id}`}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <div className="text-right tabular-nums">
                          <p className="text-white">{fmtUsd(Number(f.monto_usd))}</p>
                          {f.saldo_usd > 0 && f.estado !== "anulada" && (
                            <p className="text-[11px] text-[var(--color-orange)]">
                              saldo {fmtUsd(f.saldo_usd)}
                            </p>
                          )}
                        </div>
                        {f.estado !== "anulada" && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => startEditFactura(f)}
                            className="border border-white/15 px-2 py-1 text-[11px] text-white/60 hover:border-white/40 hover:text-white"
                          >
                            Editar
                          </button>
                        )}
                        {f.estado !== "anulada" && f.pagado_usd <= 0 && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => askAnularFactura(f.id)}
                            className="border border-white/15 px-2 py-1 text-[11px] text-white/60 hover:border-red-400/50 hover:text-red-300"
                          >
                            Anular
                          </button>
                        )}
                      </div>
                    </li>
                  ),
                )}
              </ul>
            )}
          </div>
          }
        />
      ) : segment === "tesoreria" ? (
        <TesoreriaPanel supabase={supabase} success={success} error={toastError} />
      ) : segment === "cierres" ? (
        <PeriodosContablesCard supabase={supabase} success={success} error={toastError} />
      ) : (
        <MobileSplitView
          listLabel="Proveedores"
          formLabel="+ Nuevo proveedor"
          count={proveedores.length}
          className="mt-2"
          form={
            <div className="lg:cari-scroll-ghost lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:pr-1">
              <Card className="p-3">
              <h3 className="mb-2.5 flex items-center justify-between border-b border-white/10 pb-1.5 font-display text-[13px] uppercase tracking-tight text-white">
                <span>{editingProveedorId ? "Editar proveedor" : "Nuevo proveedor"}</span>
                {editingProveedorId && (
                  <button
                    type="button"
                    onClick={resetProveedorForm}
                    className="font-sans text-[11px] font-normal normal-case tracking-normal text-white/60 hover:text-white"
                  >
                    Cancelar
                  </button>
                )}
              </h3>
              <form onSubmit={submitProveedor} className="space-y-2.5">
                <div>
                  <label className={labelCls}>Nombre</label>
                  <input
                    type="text"
                    required
                    placeholder="Ej. Distribuidora Central"
                    value={pNombre}
                    onChange={(e) => setPNombre(e.target.value)}
                    className={fieldCls}
                  />
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className={labelCls}>RIF</label>
                    <input
                      type="text"
                      placeholder="J-50123456-7"
                      value={pRif}
                      onChange={(e) => setPRif(e.target.value.toUpperCase())}
                      className={fieldCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Teléfono</label>
                    <input
                      type="text"
                      placeholder="Opcional"
                      value={pTelefono}
                      onChange={(e) => setPTelefono(e.target.value)}
                      className={fieldCls}
                    />
                  </div>
                </div>
                <div>
                  <label className={labelCls}>Email</label>
                  <input
                    type="email"
                    placeholder="compras@proveedor.com (opcional)"
                    value={pEmail}
                    onChange={(e) => setPEmail(e.target.value)}
                    className={fieldCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Dirección</label>
                  <input
                    type="text"
                    placeholder="Opcional"
                    value={pDireccion}
                    onChange={(e) => setPDireccion(e.target.value)}
                    className={fieldCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Nota</label>
                  <input
                    type="text"
                    placeholder="Rubro o datos de pago"
                    value={pNota}
                    onChange={(e) => setPNota(e.target.value)}
                    className={fieldCls}
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-11 w-full bg-[var(--color-orange)] text-[12px] font-semibold uppercase tracking-wider text-black transition-opacity hover:opacity-90 disabled:opacity-50 sm:min-h-9"
                >
                  {busy
                    ? "Guardando…"
                    : editingProveedorId
                      ? "Actualizar proveedor"
                      : "Guardar proveedor"}
                </button>
              </form>
            </Card>
            </div>
          }
          list={
          <div className="flex flex-col lg:min-h-0 lg:overflow-hidden">
            {proveedores.length === 0 ? (
              <EmptyState
                icon="bag"
                title="Sin proveedores"
                description="Agregá tus proveedores para asociar facturas y pagos."
                className="lg:min-h-0 lg:flex-1"
              />
            ) : (
              <ul className="divide-y divide-white/10 lg:cari-scroll-ghost lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pr-1">
                {proveedores.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-2.5 text-[13px] sm:flex-nowrap">
                    <div className={`min-w-0 ${p.activo ? "" : "opacity-50"}`}>
                      <p className="truncate text-white">
                        {p.nombre}
                        {p.rif ? <span className="ml-2 font-mono text-[11px] text-white/50">{p.rif}</span> : null}
                      </p>
                      <p className="truncate text-[11px] text-white/60">
                        {[p.telefono, p.email, p.direccion, p.nota].filter(Boolean).join(" · ") || "Sin datos adicionales"}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => startEditProveedor(p)}
                        className="border border-white/15 px-2 py-1 text-[11px] text-white/75 transition hover:border-[var(--color-orange)]/60 hover:text-white"
                      >
                        Editar
                      </button>
                      <Toggle
                        checked={p.activo}
                        onChange={() => void toggleProveedor(p)}
                        label={p.activo ? "Activo" : "Inactivo"}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          }
        />
      )}
      <ConfirmDialog request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}
