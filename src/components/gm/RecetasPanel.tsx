import { useCallback, useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import {
  computeMargenBruto,
  computeRecetaCosto,
  UNIDADES_INSUMO,
  type UnidadInsumo,
} from "../../lib/foodCost";
import { Badge, Card, Spinner } from "./ui";
import { ConfirmDialog, type ConfirmRequest } from "./ConfirmDialog";
import { CariIcon } from "../ui/CariIcon";

type InsumoRow = {
  id: string;
  nombre: string;
  unidad: UnidadInsumo;
  costo_unitario_usd: number;
  stock_actual: number;
  stock_minimo: number;
  activo: boolean;
};

type RecetaItemRow = {
  id: string;
  item_id: string;
  insumo_id: string;
  cantidad: number;
};

type MenuItemLite = {
  id: string;
  titulo: string;
  precio: number;
  categoria: string;
};

const fieldCls =
  "w-full min-w-0 border border-white/15 bg-[var(--color-bg)]/40 px-3 py-2 text-[13px] text-white placeholder:text-white/45 transition focus:border-[var(--color-orange)]/60 focus:outline-none";

const labelCls = "mb-1 block text-[11px] font-medium uppercase tracking-wider text-white/55";

function fmtUsd(n: number): string {
  return `$${Number(n || 0).toFixed(2)}`;
}

function estadoTone(estado: "saludable" | "atencion" | "critico"): "green" | "orange" | "neutral" {
  if (estado === "saludable") return "green";
  if (estado === "atencion") return "orange";
  return "neutral";
}

function estadoLabel(estado: "saludable" | "atencion" | "critico"): string {
  if (estado === "saludable") return "Saludable";
  if (estado === "atencion") return "Atención";
  return "Alto";
}

export function RecetasPanel({
  supabase,
  items,
  success,
  error: notifyError,
}: {
  supabase: SupabaseClient<Database>;
  items: MenuItemLite[];
  success: (msg: string) => void;
  error: (msg: string) => void;
}) {
  const [subTab, setSubTab] = useState<"recetas" | "insumos">("recetas");
  const [insumos, setInsumos] = useState<InsumoRow[]>([]);
  const [recetas, setRecetas] = useState<RecetaItemRow[]>([]);
  const [migrated, setMigrated] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

  // Selected product & draft lines for recipe editor
  const [selectedItemId, setSelectedItemId] = useState<string>(() => items[0]?.id ?? "");
  const [itemSearch, setItemSearch] = useState("");
  const [draftLines, setDraftLines] = useState<{ insumo_id: string; cantidad: string }[]>([]);
  const [addInsumoId, setAddInsumoId] = useState("");
  const [addCantidad, setAddCantidad] = useState("");

  // Insumo form
  const [iNombre, setINombre] = useState("");
  const [iUnidad, setIUnidad] = useState<UnidadInsumo>("kg");
  const [iCosto, setICosto] = useState("");
  const [iStock, setIStock] = useState("0");
  const [iMin, setIMin] = useState("0");
  const [editingInsumoId, setEditingInsumoId] = useState<string | null>(null);

  const getToken = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  }, [supabase]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const token = await getToken();
      if (!token) return;
      const [insRes, recRes] = await Promise.all([
        fetch("/api/gm/insumos", { headers: { Authorization: `Bearer ${token}` } }),
        fetch("/api/gm/recetas", { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      const insJson = (await insRes.json().catch(() => null)) as {
        ok?: boolean;
        migrated?: boolean;
        insumos?: InsumoRow[];
        error?: string;
      } | null;
      const recJson = (await recRes.json().catch(() => null)) as {
        ok?: boolean;
        migrated?: boolean;
        receta_items?: RecetaItemRow[];
        error?: string;
      } | null;

      if (!insRes.ok || !insJson?.ok) {
        notifyError(insJson?.error || "No pudimos cargar los insumos.");
        return;
      }
      if (!recRes.ok || !recJson?.ok) {
        notifyError(recJson?.error || "No pudimos cargar las recetas.");
        return;
      }
      setMigrated(insJson.migrated !== false && recJson.migrated !== false);
      setInsumos(insJson.insumos ?? []);
      setRecetas(recJson.receta_items ?? []);
    } catch {
      notifyError("Sin conexión al cargar insumos y recetas.");
    } finally {
      setLoading(false);
    }
  }, [getToken, notifyError]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!selectedItemId && items.length > 0) setSelectedItemId(items[0].id);
  }, [items, selectedItemId]);

  const insumoById = useMemo(() => new Map(insumos.map((i) => [i.id, i])), [insumos]);

  useEffect(() => {
    const rows = recetas.filter((r) => r.item_id === selectedItemId);
    setDraftLines(rows.map((r) => ({ insumo_id: r.insumo_id, cantidad: String(r.cantidad) })));
  }, [recetas, selectedItemId]);

  const filteredItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) => i.titulo.toLowerCase().includes(q) || i.categoria.toLowerCase().includes(q),
    );
  }, [items, itemSearch]);

  const selectedItem = useMemo(
    () => items.find((i) => i.id === selectedItemId) ?? null,
    [items, selectedItemId],
  );

  const costoPorItem = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of items) {
      const lines = recetas
        .filter((r) => r.item_id === item.id)
        .map((r) => ({
          cantidad: Number(r.cantidad || 0),
          costo_unitario_usd: Number(insumoById.get(r.insumo_id)?.costo_unitario_usd ?? 0),
        }));
      if (lines.length > 0) map.set(item.id, computeRecetaCosto(lines));
    }
    return map;
  }, [items, recetas, insumoById]);

  const draftResumen = useMemo(() => {
    if (!selectedItem) return null;
    const costLines = draftLines.map((l) => ({
      cantidad: Number(l.cantidad.replace(",", ".")) || 0,
      costo_unitario_usd: Number(insumoById.get(l.insumo_id)?.costo_unitario_usd ?? 0),
    }));
    const costo = computeRecetaCosto(costLines);
    return computeMargenBruto(Number(selectedItem.precio || 0), costo);
  }, [selectedItem, draftLines, insumoById]);

  function resetInsumoForm() {
    setEditingInsumoId(null);
    setINombre("");
    setIUnidad("kg");
    setICosto("");
    setIStock("0");
    setIMin("0");
  }

  function startEditInsumo(row: InsumoRow) {
    setEditingInsumoId(row.id);
    setINombre(row.nombre);
    setIUnidad(row.unidad);
    setICosto(String(row.costo_unitario_usd));
    setIStock(String(row.stock_actual));
    setIMin(String(row.stock_minimo));
  }

  async function submitInsumo(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    const costoNum = Number(iCosto.replace(",", "."));
    const stockNum = Number(iStock.replace(",", "."));
    const minNum = Number(iMin.replace(",", "."));
    if (!Number.isFinite(costoNum) || costoNum < 0) {
      notifyError("Indicá un costo unitario válido.");
      return;
    }
    setBusy(true);
    try {
      const token = await getToken();
      if (!token) return;
      const isEdit = Boolean(editingInsumoId);
      const res = await fetch("/api/gm/insumos", {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          ...(isEdit ? { id: editingInsumoId } : {}),
          nombre: iNombre.trim(),
          unidad: iUnidad,
          costo_unitario_usd: costoNum,
          stock_actual: Number.isFinite(stockNum) ? stockNum : 0,
          stock_minimo: Number.isFinite(minNum) && minNum >= 0 ? minNum : 0,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        insumo?: InsumoRow;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok || !json.insumo) {
        notifyError(json?.error || "No pudimos guardar el insumo.");
        return;
      }
      setInsumos((prev) =>
        isEdit
          ? prev.map((r) => (r.id === json.insumo!.id ? json.insumo! : r))
          : [...prev, json.insumo!].sort((a, b) => a.nombre.localeCompare(b.nombre)),
      );
      resetInsumoForm();
      success(isEdit ? "Insumo actualizado." : "Insumo creado.");
    } finally {
      setBusy(false);
    }
  }

  function askDeleteInsumo(row: InsumoRow) {
    setConfirmReq({
      title: `Eliminar insumo «${row.nombre}»`,
      message: "Si el insumo está usado en alguna receta, no se podrá eliminar hasta quitarlo.",
      confirmLabel: "Eliminar",
      danger: true,
      onConfirm: async () => {
        const token = await getToken();
        if (!token) return;
        const res = await fetch("/api/gm/insumos", {
          method: "DELETE",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ id: row.id }),
        });
        const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
        if (!res.ok || !json?.ok) {
          notifyError(json?.error || "No pudimos eliminar el insumo.");
          throw new Error("delete-insumo-failed");
        }
        setInsumos((prev) => prev.filter((r) => r.id !== row.id));
        success(`Insumo «${row.nombre}» eliminado.`);
      },
    });
  }

  function addLineToDraft() {
    if (!addInsumoId) return;
    const qty = Number(addCantidad.replace(",", "."));
    if (!Number.isFinite(qty) || qty <= 0) {
      notifyError("Indicá una cantidad mayor a 0.");
      return;
    }
    setDraftLines((prev) => {
      const idx = prev.findIndex((l) => l.insumo_id === addInsumoId);
      if (idx === -1) return [...prev, { insumo_id: addInsumoId, cantidad: String(qty) }];
      const next = [...prev];
      const sum = (Number(next[idx].cantidad.replace(",", ".")) || 0) + qty;
      next[idx] = { ...next[idx], cantidad: String(Math.round(sum * 10000) / 10000) };
      return next;
    });
    setAddInsumoId("");
    setAddCantidad("");
  }

  async function saveReceta() {
    if (!selectedItem) return;
    const parsedLines = draftLines
      .map((l) => ({
        insumo_id: l.insumo_id,
        cantidad: Number(l.cantidad.replace(",", ".")),
      }))
      .filter((l) => Number.isFinite(l.cantidad) && l.cantidad > 0);
    setBusy(true);
    try {
      const token = await getToken();
      if (!token) return;
      const res = await fetch("/api/gm/recetas", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ item_id: selectedItem.id, lineas: parsedLines }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        receta_items?: RecetaItemRow[];
        error?: string;
      } | null;
      if (!res.ok || !json?.ok) {
        notifyError(json?.error || "No pudimos guardar la receta.");
        return;
      }
      setRecetas((prev) => [
        ...prev.filter((r) => r.item_id !== selectedItem.id),
        ...(json.receta_items ?? []),
      ]);
      success(`Receta de «${selectedItem.titulo}» guardada.`);
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12 text-white/60">
        <Spinner />
        <span className="ml-2 text-[13px]">Cargando recetas e insumos…</span>
      </div>
    );
  }

  const activosInsumos = insumos.filter((i) => i.activo);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col gap-3 overflow-hidden">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
        <div className="flex items-center gap-1" role="tablist" aria-label="Recetas y costos">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "recetas"}
            onClick={() => setSubTab("recetas")}
            className={`min-h-9 border px-3 text-[12px] font-semibold transition ${
              subTab === "recetas"
                ? "border-[var(--color-orange)]/70 bg-[var(--color-orange)]/15 text-white"
                : "border-white/10 text-white/60 hover:text-white"
            }`}
          >
            Recetas y Food Cost ({items.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "insumos"}
            onClick={() => setSubTab("insumos")}
            className={`min-h-9 border px-3 text-[12px] font-semibold transition ${
              subTab === "insumos"
                ? "border-[var(--color-orange)]/70 bg-[var(--color-orange)]/15 text-white"
                : "border-white/10 text-white/60 hover:text-white"
            }`}
          >
            Insumos ({insumos.length})
          </button>
        </div>
        {!migrated && (
          <Badge tone="orange">Falta migración 52.0</Badge>
        )}
      </div>

      {subTab === "insumos" ? (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[320px_minmax(0,1fr)]">
          <Card className="h-fit p-3.5">
            <h2 className="mb-2.5 border-b border-white/10 pb-1.5 font-display text-[13px] uppercase tracking-tight text-white">
              {editingInsumoId ? "Editar insumo" : "Nuevo insumo"}
            </h2>
            <form onSubmit={submitInsumo} className="space-y-2.5">
              <div>
                <label className={labelCls}>Nombre</label>
                <input
                  type="text"
                  required
                  placeholder="Ej. Carne molida"
                  value={iNombre}
                  onChange={(e) => setINombre(e.target.value)}
                  className={fieldCls}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={labelCls}>Unidad</label>
                  <select
                    value={iUnidad}
                    onChange={(e) => setIUnidad(e.target.value as UnidadInsumo)}
                    className={fieldCls}
                  >
                    {UNIDADES_INSUMO.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Costo USD / u.</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    placeholder="8.50"
                    value={iCosto}
                    onChange={(e) => setICosto(e.target.value)}
                    className={fieldCls}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={labelCls}>Stock actual</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={iStock}
                    onChange={(e) => setIStock(e.target.value)}
                    className={fieldCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Stock mínimo</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={iMin}
                    onChange={(e) => setIMin(e.target.value)}
                    className={fieldCls}
                  />
                </div>
              </div>
              <div className="flex gap-2 pt-1">
                {editingInsumoId && (
                  <button
                    type="button"
                    onClick={resetInsumoForm}
                    className="h-9 border border-white/20 px-3 text-[12px] text-white/75"
                  >
                    Cancelar
                  </button>
                )}
                <button
                  type="submit"
                  disabled={busy || !migrated}
                  className="h-9 flex-1 bg-[var(--color-orange)] text-[12px] font-semibold uppercase tracking-wider text-black disabled:opacity-45"
                >
                  {editingInsumoId ? "Guardar cambios" : "Crear insumo"}
                </button>
              </div>
            </form>
          </Card>

          <Card className="flex min-h-0 flex-col p-3.5">
            <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-1.5">
              <h2 className="font-display text-[13px] uppercase tracking-tight text-white">
                Lista de insumos
              </h2>
              <Badge tone="neutral">{insumos.length}</Badge>
            </div>
            {insumos.length === 0 ? (
              <p className="py-8 text-[12px] text-white/45">
                Todavía no cargaste insumos. Creá el primero para armar recetas y calcular tu margen bruto.
              </p>
            ) : (
              <div className="cari-scroll-ghost flex-1 overflow-y-auto pr-1">
                <ul className="divide-y divide-white/[0.06]">
                  {insumos.map((row) => {
                    const bajo = row.stock_minimo > 0 && row.stock_actual <= row.stock_minimo;
                    return (
                      <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-[13px] font-semibold text-white">
                              {row.nombre}
                            </span>
                            {bajo && <Badge tone="orange">Stock bajo</Badge>}
                          </div>
                          <p className="text-[11px] tabular-nums text-white/50">
                            {fmtUsd(row.costo_unitario_usd)} / {row.unidad} · Stock: {row.stock_actual} {row.unidad}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => startEditInsumo(row)}
                            className="h-8 border border-white/15 px-2.5 text-[11px] text-white/80 hover:border-[var(--color-orange)]/60"
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => askDeleteInsumo(row)}
                            className="h-8 border border-white/15 px-2.5 text-[11px] text-white/60 hover:border-red-400/50 hover:text-red-300"
                          >
                            Eliminar
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </Card>
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[290px_minmax(0,1fr)]">
          {/* Lista de productos */}
          <Card className="flex min-h-0 flex-col p-3">
            <input
              type="search"
              placeholder="Buscar producto…"
              value={itemSearch}
              onChange={(e) => setItemSearch(e.target.value)}
              className={`${fieldCls} mb-2`}
            />
            <ul className="cari-scroll-ghost flex-1 space-y-1.5 overflow-y-auto pr-1">
              {filteredItems.map((item) => {
                const active = item.id === selectedItemId;
                const costo = costoPorItem.get(item.id);
                const fc =
                  costo != null && item.precio > 0
                    ? Math.round((costo / item.precio) * 1000) / 10
                    : null;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedItemId(item.id)}
                      className={`w-full border px-2.5 py-2 text-left transition ${
                        active
                          ? "border-[var(--color-orange)]/70 bg-[var(--color-orange)]/10 text-white"
                          : "border-white/10 bg-white/[0.02] text-white/75 hover:border-white/25"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13px] font-medium">{item.titulo}</span>
                        <span className="shrink-0 text-[12px] tabular-nums text-[var(--color-orange)]">
                          {fmtUsd(item.precio)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between text-[11px] text-white/45">
                        <span className="truncate">{item.categoria}</span>
                        <span className="tabular-nums">
                          {fc != null ? `FC ${fc}%` : "Sin receta"}
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>

          {/* Editor de escandallo / Food Cost */}
          {selectedItem && draftResumen ? (
            <Card className="flex min-h-0 flex-col p-3.5 sm:p-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-3">
                <div>
                  <h2 className="font-display text-[17px] uppercase tracking-tight text-white">
                    {selectedItem.titulo}
                  </h2>
                  <p className="text-[12px] text-white/50">{selectedItem.categoria}</p>
                </div>
                <button
                  type="button"
                  disabled={busy || !migrated}
                  onClick={() => void saveReceta()}
                  className="inline-flex h-9 items-center gap-1.5 bg-[var(--color-orange)] px-4 text-[12px] font-semibold text-black disabled:opacity-45"
                >
                  {busy && <Spinner />}
                  Guardar receta
                </button>
              </div>

              {/* KPIs de margen */}
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="border border-white/[0.08] bg-black/25 p-2.5">
                  <p className="text-[10px] uppercase tracking-wider text-white/45">Precio venta</p>
                  <p className="mt-1 font-display text-[16px] tabular-nums text-white">
                    {fmtUsd(draftResumen.precio_venta_usd)}
                  </p>
                </div>
                <div className="border border-white/[0.08] bg-black/25 p-2.5">
                  <p className="text-[10px] uppercase tracking-wider text-white/45">Costo receta</p>
                  <p className="mt-1 font-display text-[16px] tabular-nums text-white">
                    {fmtUsd(draftResumen.costo_usd)}
                  </p>
                </div>
                <div className="border border-white/[0.08] bg-black/25 p-2.5">
                  <p className="text-[10px] uppercase tracking-wider text-white/45">Utilidad bruta</p>
                  <p
                    className={`mt-1 font-display text-[16px] tabular-nums ${
                      draftResumen.utilidad_usd >= 0 ? "text-emerald-300" : "text-red-300"
                    }`}
                  >
                    {fmtUsd(draftResumen.utilidad_usd)}
                  </p>
                </div>
                <div className="border border-white/[0.08] bg-black/25 p-2.5">
                  <p className="text-[10px] uppercase tracking-wider text-white/45">Food Cost</p>
                  <div className="mt-1 flex items-center gap-2">
                    <span className="font-display text-[16px] tabular-nums text-white">
                      {draftResumen.food_cost_pct}%
                    </span>
                    <Badge tone={estadoTone(draftResumen.estado)}>
                      {estadoLabel(draftResumen.estado)}
                    </Badge>
                  </div>
                </div>
              </div>

              {/* Agregar ingrediente */}
              <div className="mt-3 grid grid-cols-1 gap-2 border border-white/[0.08] bg-white/[0.02] p-2.5 sm:grid-cols-[minmax(0,1fr)_120px_auto]">
                <select
                  value={addInsumoId}
                  onChange={(e) => setAddInsumoId(e.target.value)}
                  className={fieldCls}
                  aria-label="Seleccionar insumo"
                >
                  <option value="">Elegir insumo…</option>
                  {activosInsumos.map((ins) => (
                    <option key={ins.id} value={ins.id}>
                      {ins.nombre} ({fmtUsd(ins.costo_unitario_usd)}/{ins.unidad})
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="Cantidad"
                  value={addCantidad}
                  onChange={(e) => setAddCantidad(e.target.value)}
                  className={fieldCls}
                />
                <button
                  type="button"
                  onClick={addLineToDraft}
                  disabled={!addInsumoId}
                  className="inline-flex h-9 items-center justify-center gap-1 border border-white/20 px-3 text-[12px] font-medium text-white disabled:opacity-40"
                >
                  <CariIcon name="plus" size={14} />
                  Agregar
                </button>
              </div>

              {/* Líneas de la receta */}
              <div className="cari-scroll-ghost mt-3 flex-1 overflow-y-auto pr-1">
                {draftLines.length === 0 ? (
                  <p className="py-6 text-[12px] text-white/45">
                    Este producto aún no tiene ingredientes asignados. Agregá insumos arriba para calcular su costo real.
                  </p>
                ) : (
                  <ul className="divide-y divide-white/[0.06] border border-white/[0.08]">
                    {draftLines.map((line, index) => {
                      const ins = insumoById.get(line.insumo_id);
                      const qty = Number(line.cantidad.replace(",", ".")) || 0;
                      const subtotal = ins ? Math.round(qty * ins.costo_unitario_usd * 100) / 100 : 0;
                      return (
                        <li key={line.insumo_id} className="grid grid-cols-[minmax(0,1fr)_100px_80px_auto] items-center gap-2 px-3 py-2 text-[12px]">
                          <div className="min-w-0">
                            <p className="truncate font-medium text-white">{ins?.nombre ?? "Insumo"}</p>
                            <p className="text-[11px] text-white/45">
                              {ins ? `${fmtUsd(ins.costo_unitario_usd)} / ${ins.unidad}` : "—"}
                            </p>
                          </div>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={line.cantidad}
                            onChange={(e) =>
                              setDraftLines((prev) =>
                                prev.map((l, i) => (i === index ? { ...l, cantidad: e.target.value } : l)),
                              )
                            }
                            aria-label={`Cantidad ${ins?.nombre ?? ""}`}
                            className={`${fieldCls} py-1 text-right tabular-nums`}
                          />
                          <span className="text-right font-semibold tabular-nums text-white">
                            {fmtUsd(subtotal)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setDraftLines((prev) => prev.filter((_, i) => i !== index))
                            }
                            className="h-8 border border-white/15 px-2 text-[11px] text-white/60 hover:border-red-400/50 hover:text-red-300"
                          >
                            Quitar
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </Card>
          ) : (
            <Card className="flex items-center justify-center p-6 text-[13px] text-white/50">
              Seleccioná un producto del menú para configurar su receta.
            </Card>
          )}
        </div>
      )}

      <ConfirmDialog request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}
