import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import {
  BANCOS_VE,
  METODO_PAGO_MONEDAS,
  METODO_PAGO_TIPOS,
  METODO_PAGO_TIPO_LABELS,
  defaultMonedaForTipo,
  extractCopyFields,
  type MetodoPagoDatos,
  type MetodoPagoMoneda,
  type MetodoPagoRow,
  type MetodoPagoTipo,
} from "../../lib/metodosPago";
import { formatVes } from "../../lib/money";
import { Badge, Card, EmptyState, MobileSplitView, Spinner, Toggle, type MobileSplitPane } from "./ui";
import { StaffIconButton } from "../staff/StaffHeader";
import { CariIcon } from "../ui/CariIcon";
import { SkeletonBlock } from "../ui/Skeletons";

type RateInfo = { tasa: number; fecha: string; fuente: string; stale?: boolean };

const fieldCls =
  "h-11 w-full border border-white/15 bg-black/40 px-2.5 text-base text-white placeholder:text-white/45 focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-9 sm:text-[13px]";

const labelCls = "mb-1 block text-[10.5px] font-medium uppercase tracking-[0.14em] text-white/60";

const MONEDA_TONE: Record<MetodoPagoMoneda, "blue" | "green" | "orange"> = {
  VES: "blue",
  USD: "green",
  USDT: "orange",
};

function fuenteLabel(fuente: string): string {
  if (fuente === "MANUAL") return "Manual";
  if (fuente === "BINANCE_P2P") return "Binance P2P";
  if (fuente === "DOLARAPI") return "DolarApi";
  return fuente;
}

export function MetodosPagoPanel({
  supabase,
  success,
  error: notifyError,
}: {
  supabase: SupabaseClient<Database>;
  success: (msg: string) => void;
  error: (msg: string) => void;
}) {
  const [metodos, setMetodos] = useState<MetodoPagoRow[]>([]);
  const [bcv, setBcv] = useState<RateInfo | null>(null);
  const [usdt, setUsdt] = useState<RateInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [rateBusy, setRateBusy] = useState(false);
  const [pane, setPane] = useState<MobileSplitPane>("list");
  const [manualUsdtInput, setManualUsdtInput] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Form state (create / edit)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [tipo, setTipo] = useState<MetodoPagoTipo>("pago_movil");
  const [nombre, setNombre] = useState("");
  const [moneda, setMoneda] = useState<MetodoPagoMoneda>("VES");
  const [codigoBanco, setCodigoBanco] = useState("0134");
  const [banco, setBanco] = useState("Banesco");
  const [cedula, setCedula] = useState("");
  const [telefono, setTelefono] = useState("");
  const [cuenta, setCuenta] = useState("");
  const [tipoCuenta, setTipoCuenta] = useState("Corriente");
  const [titular, setTitular] = useState("");
  const [binanceId, setBinanceId] = useState("");
  const [correo, setCorreo] = useState("");
  const [datoExtra, setDatoExtra] = useState("");
  const [instrucciones, setInstrucciones] = useState("");
  const [orden, setOrden] = useState("0");
  const [activo, setActivo] = useState(true);

  const getToken = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  }, [supabase]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    const token = await getToken();
    if (!token) {
      setLoading(false);
      return;
    }
    try {
      const [mRes, rRes] = await Promise.all([
        fetch("/api/gm/metodos-pago", { headers: { Authorization: `Bearer ${token}` } }),
        fetch("/api/gm/tasa-usdt", { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      const mJson = (await mRes.json().catch(() => null)) as {
        ok?: boolean;
        metodos?: MetodoPagoRow[];
        error?: string;
      } | null;
      const rJson = (await rRes.json().catch(() => null)) as {
        ok?: boolean;
        bcv?: RateInfo | null;
        usdt?: RateInfo | null;
      } | null;

      if (!mRes.ok || !mJson?.ok) {
        notifyError(mJson?.error || "No pudimos cargar los métodos de pago");
      } else {
        setMetodos(mJson.metodos ?? []);
      }

      if (rRes.ok && rJson?.ok) {
        setBcv(rJson.bcv ?? null);
        setUsdt(rJson.usdt ?? null);
        if (rJson.usdt?.tasa) setManualUsdtInput(String(rJson.usdt.tasa));
      }
    } catch {
      notifyError("Error de red cargando métodos de pago");
    } finally {
      setLoading(false);
    }
  }, [getToken, notifyError]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  function resetForm(nextTipo: MetodoPagoTipo = "pago_movil") {
    setEditingId(null);
    setTipo(nextTipo);
    setNombre("");
    setMoneda(defaultMonedaForTipo(nextTipo));
    setCodigoBanco("0134");
    setBanco("Banesco");
    setCedula("");
    setTelefono("");
    setCuenta("");
    setTipoCuenta("Corriente");
    setTitular("");
    setBinanceId("");
    setCorreo("");
    setDatoExtra("");
    setInstrucciones("");
    setOrden(String(metodos.length));
    setActivo(true);
  }

  function handleTipoChange(next: MetodoPagoTipo) {
    setTipo(next);
    setMoneda(defaultMonedaForTipo(next));
  }

  function handleBancoSelect(code: string) {
    setCodigoBanco(code);
    const found = BANCOS_VE.find((b) => b.code === code);
    if (found) setBanco(found.name);
  }

  function startEdit(row: MetodoPagoRow) {
    const d = (row.datos_json || {}) as MetodoPagoDatos;
    setEditingId(row.id);
    setTipo(row.tipo);
    setNombre(row.nombre);
    setMoneda(row.moneda);
    setCodigoBanco(d.codigo_banco || "");
    setBanco(d.banco || "");
    setCedula(d.cedula || "");
    setTelefono(d.telefono || "");
    setCuenta(d.cuenta || "");
    setTipoCuenta(d.tipo_cuenta || "Corriente");
    setTitular(d.titular || "");
    setBinanceId(d.binance_id || "");
    setCorreo(d.correo || "");
    setDatoExtra(d.dato_extra || "");
    setInstrucciones(row.instrucciones || "");
    setOrden(String(row.orden ?? 0));
    setActivo(row.activo);
  }

  function buildDatosJson(): MetodoPagoDatos {
    if (tipo === "pago_movil") {
      return {
        codigo_banco: codigoBanco.trim() || undefined,
        banco: banco.trim() || undefined,
        cedula: cedula.trim() || undefined,
        telefono: telefono.trim() || undefined,
        titular: titular.trim() || undefined,
      };
    }
    if (tipo === "transferencia") {
      return {
        codigo_banco: codigoBanco.trim() || undefined,
        banco: banco.trim() || undefined,
        cuenta: cuenta.trim() || undefined,
        tipo_cuenta: tipoCuenta.trim() || undefined,
        cedula: cedula.trim() || undefined,
        titular: titular.trim() || undefined,
      };
    }
    if (tipo === "binance") {
      return {
        binance_id: binanceId.trim() || undefined,
        correo: correo.trim() || undefined,
        titular: titular.trim() || undefined,
      };
    }
    if (tipo === "zelle") {
      return {
        correo: correo.trim() || undefined,
        telefono: telefono.trim() || undefined,
        titular: titular.trim() || undefined,
      };
    }
    return {
      dato_extra: datoExtra.trim() || undefined,
      titular: titular.trim() || undefined,
    };
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const token = await getToken();
    if (!token) return;

    setBusy(true);
    try {
      const payload = {
        ...(editingId ? { id: editingId } : {}),
        tipo,
        nombre: nombre.trim() || METODO_PAGO_TIPO_LABELS[tipo],
        moneda,
        datos_json: buildDatosJson(),
        instrucciones: instrucciones.trim() || null,
        activo,
        orden: Math.max(0, Number.parseInt(orden, 10) || 0),
      };

      const res = await fetch("/api/gm/metodos-pago", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        metodo?: MetodoPagoRow;
        error?: string;
      } | null;

      if (!res.ok || !json?.ok || !json.metodo) {
        notifyError(json?.error || "No pudimos guardar el método");
        return;
      }

      success(editingId ? "Método actualizado" : "Método creado");
      await loadAll();
      resetForm(tipo);
    } catch {
      notifyError("Error de red al guardar");
    } finally {
      setBusy(false);
    }
  }

  async function toggleActivo(row: MetodoPagoRow) {
    const token = await getToken();
    if (!token) return;
    setBusy(true);
    try {
      const res = await fetch("/api/gm/metodos-pago", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id: row.id, activo: !row.activo }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !json?.ok) {
        notifyError(json?.error || "No pudimos actualizar el estado");
        return;
      }
      setMetodos((prev) => prev.map((m) => (m.id === row.id ? { ...m, activo: !row.activo } : m)));
      success(!row.activo ? `${row.nombre} activado` : `${row.nombre} desactivado`);
    } finally {
      setBusy(false);
    }
  }

  async function removeMetodo(id: string) {
    const token = await getToken();
    if (!token) return;
    setBusy(true);
    try {
      const res = await fetch("/api/gm/metodos-pago", {
        method: "DELETE",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !json?.ok) {
        notifyError(json?.error || "No pudimos eliminar");
        return;
      }
      setConfirmDeleteId(null);
      if (editingId === id) resetForm();
      setMetodos((prev) => prev.filter((m) => m.id !== id));
      success("Método eliminado");
    } finally {
      setBusy(false);
    }
  }

  async function updateUsdtRate(body: { mode: "manual"; tasa: number } | { mode: "auto" | "refresh" }) {
    const token = await getToken();
    if (!token) return;
    setRateBusy(true);
    try {
      const res = await fetch("/api/gm/tasa-usdt", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        bcv?: RateInfo | null;
        usdt?: RateInfo | null;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok) {
        notifyError(json?.error || "No pudimos actualizar la tasa");
        return;
      }
      if (json.bcv !== undefined) setBcv(json.bcv);
      if (json.usdt !== undefined) {
        setUsdt(json.usdt);
        if (json.usdt?.tasa) setManualUsdtInput(String(json.usdt.tasa));
      }
      success(
        body.mode === "manual"
          ? "Tasa USDT manual guardada"
          : body.mode === "auto"
            ? "Tasa USDT en modo automático"
            : "Tasas actualizadas",
      );
    } catch {
      notifyError("Error de red actualizando tasas");
    } finally {
      setRateBusy(false);
    }
  }

  function submitManualRate(e: FormEvent) {
    e.preventDefault();
    const num = Number(manualUsdtInput.replace(",", "."));
    if (!Number.isFinite(num) || num <= 0) {
      notifyError("Ingresá una tasa USDT válida mayor a 0");
      return;
    }
    void updateUsdtRate({ mode: "manual", tasa: num });
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      {/* Rates bar */}
      <Card className="shrink-0 p-2.5 sm:p-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px]">
            <div>
              <span className="block text-[10px] uppercase tracking-[0.14em] text-white/40">Tasa BCV (USD)</span>
              <span className="font-display text-sm tabular-nums text-white sm:text-base">
                {loading && !bcv ? (
                  <SkeletonBlock className="mt-1 inline-block h-4 w-20" />
                ) : bcv ? (
                  `Bs ${formatVes(bcv.tasa)}`
                ) : (
                  "Sin datos"
                )}
              </span>
              {bcv && <span className="ml-1.5 text-[11px] text-white/40">{bcv.fecha}</span>}
            </div>
            <div className="sm:border-l sm:border-white/10 sm:pl-4">
              <span className="block text-[10px] uppercase tracking-[0.14em] text-white/40">
                Tasa USDT/VES
                {usdt && (
                  <span className="ml-1.5 text-[var(--color-orange)]">· {fuenteLabel(usdt.fuente)}</span>
                )}
              </span>
              <span className="font-display text-sm tabular-nums text-white sm:text-base">
                {usdt ? `Bs ${formatVes(usdt.tasa)}` : "Sin datos"}
              </span>
              {usdt && <span className="ml-1.5 text-[11px] text-white/40">{usdt.fecha}</span>}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <form onSubmit={submitManualRate} className="flex items-center gap-1.5">
              <input
                type="text"
                inputMode="decimal"
                value={manualUsdtInput}
                onChange={(e) => setManualUsdtInput(e.target.value)}
                placeholder="Tasa USDT"
                aria-label="Fijar tasa USDT manual en bolívares"
                className="h-10 w-28 border border-white/15 bg-black/40 px-2.5 text-base tabular-nums text-white placeholder:text-white/45 focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-8 sm:w-28 sm:text-[12px]"
              />
              <button
                type="submit"
                disabled={rateBusy}
                className="h-10 border border-[var(--color-orange)]/60 bg-[var(--color-orange)]/15 px-3 text-[11px] font-semibold uppercase tracking-wider text-white transition hover:bg-[var(--color-orange)] hover:text-black disabled:opacity-50 sm:h-8 sm:px-2.5"
              >
                Fijar
              </button>
            </form>
            {usdt?.fuente === "MANUAL" && (
              <button
                type="button"
                disabled={rateBusy}
                onClick={() => void updateUsdtRate({ mode: "auto" })}
                className="h-10 border border-white/15 px-2.5 text-[11px] text-white/75 transition hover:text-white disabled:opacity-50 sm:h-8"
              >
                Auto
              </button>
            )}
            <StaffIconButton
              label="Actualizar tasas ahora"
              disabled={rateBusy}
              onClick={() => void updateUsdtRate({ mode: "refresh" })}
            >
              <CariIcon name="refresh" size={16} className={rateBusy ? "animate-spin" : undefined} />
            </StaffIconButton>
          </div>
        </div>
        <p className="mt-1.5 hidden text-[11px] text-white/55 sm:block">
          Al pagar en USDT, el cliente abona <span className="text-white/80">Total Bs (BCV) ÷ Tasa USDT</span>.
        </p>
      </Card>

      {/* Main split: form + list */}
      <MobileSplitView
        wide
        pane={pane}
        onPaneChange={setPane}
        listLabel="Cuentas"
        formLabel={editingId ? "Editando" : "+ Nueva cuenta"}
        count={metodos.length}
        className="mt-2"
        form={
          <div className="md:cari-scroll-ghost md:min-h-0 md:overflow-y-auto md:overscroll-contain md:pr-1">
            <Card className="p-3">
            <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-white/10 pb-2">
              <h2 className="font-display text-[13px] uppercase tracking-tight text-white">
                {editingId ? "Editar método de pago" : "Nuevo método de pago"}
              </h2>
              {editingId && (
                <button
                  type="button"
                  onClick={() => resetForm()}
                  className="text-[11px] text-white/50 hover:text-white"
                >
                  Cancelar
                </button>
              )}
            </div>

            <form onSubmit={onSubmit} className="space-y-2.5">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label className={labelCls}>Tipo</label>
                  <select
                    value={tipo}
                    onChange={(e) => handleTipoChange(e.target.value as MetodoPagoTipo)}
                    className={fieldCls}
                  >
                    {METODO_PAGO_TIPOS.map((t) => (
                      <option key={t} value={t} className="bg-neutral-950">
                        {METODO_PAGO_TIPO_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Moneda de cobro</label>
                  <select
                    value={moneda}
                    onChange={(e) => setMoneda(e.target.value as MetodoPagoMoneda)}
                    className={fieldCls}
                  >
                    {METODO_PAGO_MONEDAS.map((m) => (
                      <option key={m} value={m} className="bg-neutral-950">
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className={labelCls}>Nombre visible para el cliente</label>
                <input
                  type="text"
                  required
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  placeholder={
                    tipo === "pago_movil"
                      ? "Ej. Pago Móvil Banesco"
                      : tipo === "transferencia"
                        ? "Ej. Transferencia BDV"
                        : tipo === "binance"
                          ? "Ej. Binance Pay (USDT)"
                          : tipo === "zelle"
                            ? "Ej. Zelle"
                            : "Nombre del método"
                  }
                  className={fieldCls}
                />
              </div>

              {(tipo === "pago_movil" || tipo === "transferencia") && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className={labelCls}>Banco</label>
                    <select
                      value={BANCOS_VE.some((b) => b.code === codigoBanco) ? codigoBanco : ""}
                      onChange={(e) => handleBancoSelect(e.target.value)}
                      className={fieldCls}
                    >
                      <option value="" className="bg-neutral-950">
                        Seleccionar banco…
                      </option>
                      {BANCOS_VE.map((b) => (
                        <option key={b.code} value={b.code} className="bg-neutral-950">
                          {b.code} · {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>Cédula / RIF</label>
                    <input
                      type="text"
                      required
                      value={cedula}
                      onChange={(e) => setCedula(e.target.value)}
                      placeholder="Ej. V-24123456 o J-501234567"
                      className={fieldCls}
                    />
                  </div>
                </div>
              )}

              {tipo === "pago_movil" && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className={labelCls}>Teléfono Pago Móvil</label>
                    <input
                      type="tel"
                      required
                      value={telefono}
                      onChange={(e) => setTelefono(e.target.value)}
                      placeholder="Ej. 0414-1234567"
                      className={fieldCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Titular (opcional)</label>
                    <input
                      type="text"
                      value={titular}
                      onChange={(e) => setTitular(e.target.value)}
                      placeholder="Nombre o razón social"
                      className={fieldCls}
                    />
                  </div>
                </div>
              )}

              {tipo === "transferencia" && (
                <>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div>
                      <label className={labelCls}>Nº de cuenta (20 dígitos)</label>
                      <input
                        type="text"
                        required
                        value={cuenta}
                        onChange={(e) => setCuenta(e.target.value)}
                        placeholder="01340000000000000000"
                        className={fieldCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Tipo de cuenta</label>
                      <select
                        value={tipoCuenta}
                        onChange={(e) => setTipoCuenta(e.target.value)}
                        className={fieldCls}
                      >
                        <option value="Corriente" className="bg-neutral-950">
                          Corriente
                        </option>
                        <option value="Ahorro" className="bg-neutral-950">
                          Ahorro
                        </option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className={labelCls}>Titular</label>
                    <input
                      type="text"
                      value={titular}
                      onChange={(e) => setTitular(e.target.value)}
                      placeholder="Nombre o razón social"
                      className={fieldCls}
                    />
                  </div>
                </>
              )}

              {tipo === "binance" && (
                <>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div>
                      <label className={labelCls}>Binance Pay ID</label>
                      <input
                        type="text"
                        value={binanceId}
                        onChange={(e) => setBinanceId(e.target.value)}
                        placeholder="Ej. 123456789"
                        className={fieldCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Correo Binance (opcional)</label>
                      <input
                        type="email"
                        value={correo}
                        onChange={(e) => setCorreo(e.target.value)}
                        placeholder="pagos@ejemplo.com"
                        className={fieldCls}
                      />
                    </div>
                  </div>
                  <div>
                    <label className={labelCls}>Titular / Alias (opcional)</label>
                    <input
                      type="text"
                      value={titular}
                      onChange={(e) => setTitular(e.target.value)}
                      placeholder="Cari Salty Food"
                      className={fieldCls}
                    />
                  </div>
                </>
              )}

              {tipo === "zelle" && (
                <>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div>
                      <label className={labelCls}>Correo Zelle</label>
                      <input
                        type="email"
                        value={correo}
                        onChange={(e) => setCorreo(e.target.value)}
                        placeholder="pagos@ejemplo.com"
                        className={fieldCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Teléfono Zelle (opcional)</label>
                      <input
                        type="tel"
                        value={telefono}
                        onChange={(e) => setTelefono(e.target.value)}
                        placeholder="+1 ..."
                        className={fieldCls}
                      />
                    </div>
                  </div>
                  <div>
                    <label className={labelCls}>Nombre exacto del titular</label>
                    <input
                      type="text"
                      value={titular}
                      onChange={(e) => setTitular(e.target.value)}
                      placeholder="Nombre como aparece en Zelle"
                      className={fieldCls}
                    />
                  </div>
                </>
              )}

              {(tipo === "efectivo_usd" || tipo === "efectivo_ves" || tipo === "otro") && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className={labelCls}>Dato / Alias (opcional)</label>
                    <input
                      type="text"
                      value={datoExtra}
                      onChange={(e) => setDatoExtra(e.target.value)}
                      placeholder="Ej. Pagar exacto al repartidor"
                      className={fieldCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Titular (opcional)</label>
                    <input
                      type="text"
                      value={titular}
                      onChange={(e) => setTitular(e.target.value)}
                      placeholder="Opcional"
                      className={fieldCls}
                    />
                  </div>
                </div>
              )}

              <div>
                <label className={labelCls}>Instrucciones para el cliente (opcional)</label>
                <textarea
                  rows={2}
                  value={instrucciones}
                  onChange={(e) => setInstrucciones(e.target.value)}
                  placeholder="Ej. En Zelle no colocar palabras como comida o pago en el concepto."
                  className="w-full border border-white/15 bg-black/40 px-2.5 py-2 text-base text-white placeholder:text-white/45 focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:text-[13px]"
                />
              </div>

              <div className="grid grid-cols-2 items-end gap-2">
                <div>
                  <label className={labelCls}>Orden</label>
                  <input
                    type="number"
                    min={0}
                    max={999}
                    value={orden}
                    onChange={(e) => setOrden(e.target.value)}
                    className={fieldCls}
                  />
                </div>
                <label className="flex h-11 items-center justify-between gap-2 border border-white/15 bg-black/30 px-2.5 sm:h-9">
                  <span className="text-[12px] text-white/80">{activo ? "Activo" : "Inactivo"}</span>
                  <Toggle checked={activo} label="Método activo" onChange={() => setActivo((v) => !v)} />
                </label>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="min-h-11 w-full bg-[var(--color-orange)] text-[12px] font-semibold uppercase tracking-wider text-black transition hover:bg-[var(--color-orange-soft)] disabled:opacity-50 sm:min-h-9"
              >
                {busy ? "Guardando…" : editingId ? "Actualizar método" : "Agregar método de pago"}
              </button>
            </form>
          </Card>
        </div>
        }
        list={
        <div className="flex min-w-0 flex-col md:min-h-0 md:overflow-hidden">
          <div className="mb-1.5 flex shrink-0 items-baseline justify-between gap-3">
            <h2 className="font-display text-[13px] uppercase tracking-tight text-white">
              Cuentas configuradas
              {loading && <Spinner className="ml-2 align-middle" />}
            </h2>
            <span className="text-[10.5px] uppercase tracking-[0.14em] text-white/55">
              {metodos.filter((m) => m.activo).length} activas · {metodos.length} total
            </span>
          </div>

          {!loading && metodos.length === 0 ? (
            <EmptyState
              icon="bag"
              title="Sin métodos de pago configurados"
              description="Agregá tus cuentas de Pago Móvil, transferencia, Binance Pay o Zelle en '+ Nueva cuenta'."
              className="md:min-h-0 md:flex-1"
            />
          ) : (
            <ul className="space-y-2 md:cari-scroll-ghost md:min-h-0 md:flex-1 md:overflow-y-auto md:overscroll-contain md:pr-1">
              {metodos.map((m) => {
                const fields = extractCopyFields(m);
                const confirming = confirmDeleteId === m.id;
                return (
                  <li key={m.id}>
                    <Card className={`space-y-2.5 p-3 ${m.activo ? "" : "opacity-55"}`}>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="truncate text-[14px] font-semibold text-white">{m.nombre}</p>
                            <Badge tone={MONEDA_TONE[m.moneda]}>{m.moneda}</Badge>
                            <Badge tone="neutral">{METODO_PAGO_TIPO_LABELS[m.tipo]}</Badge>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <Toggle
                            checked={m.activo}
                            label={m.activo ? `Desactivar ${m.nombre}` : `Activar ${m.nombre}`}
                            onChange={() => void toggleActivo(m)}
                          />
                        </div>
                      </div>

                      {fields.length > 0 && (
                        <dl className="grid grid-cols-1 gap-x-4 gap-y-1 border-t border-white/[0.08] pt-2 text-[12px] sm:grid-cols-2">
                          {fields.map((f) => (
                            <div key={f.key} className="min-w-0">
                              <dt className="text-[10px] uppercase tracking-wider text-white/35">{f.label}</dt>
                              <dd className="truncate font-mono text-white/80">{f.display}</dd>
                            </div>
                          ))}
                        </dl>
                      )}

                      {m.instrucciones && (
                        <p className="text-[11px] leading-snug text-white/45">{m.instrucciones}</p>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2">
                        <span className="text-[10px] uppercase tracking-wider text-white/30">
                          Orden {m.orden}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => startEdit(m)}
                            className="border border-white/15 px-2.5 py-1 text-[11px] font-medium text-white/75 transition hover:border-white/35 hover:text-white"
                          >
                            Editar
                          </button>
                          {confirming ? (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void removeMetodo(m.id)}
                                className="border border-red-400/60 bg-red-500/20 px-2.5 py-1 text-[11px] font-semibold text-red-200 hover:bg-red-500/35"
                              >
                                Sí, borrar
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 text-[11px] text-white/50 hover:text-white"
                              >
                                No
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setConfirmDeleteId(m.id)}
                              className="border border-white/15 px-2.5 py-1 text-[11px] text-white/55 transition hover:border-red-400/50 hover:text-red-300"
                            >
                              Eliminar
                            </button>
                          )}
                        </div>
                      </div>
                    </Card>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        }
      />
    </div>
  );
}
