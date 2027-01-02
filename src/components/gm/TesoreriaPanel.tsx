import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import {
  computeSaldosPorCuenta,
  CUENTA_TIPO_LABELS,
  CUENTA_TIPOS,
  MOVIMIENTO_TIPO_LABELS,
  MOVIMIENTO_TIPOS,
  parseExtractoCsv,
  TESORERIA_MONEDAS,
  type CuentaTipo,
  type MovimientoTipo,
  type TesoreriaCuentaRow,
  type TesoreriaMoneda,
  type TesoreriaMovimientoRow,
} from "../../lib/tesoreria";
import { Badge, Card, Spinner } from "./ui";

const fieldCls =
  "w-full min-w-0 border border-white/15 bg-[var(--color-bg)]/40 px-3 py-2 text-[13px] text-white placeholder:text-white/45 transition focus:border-[var(--color-orange)]/60 focus:outline-none";

const labelCls = "mb-1 block text-[11px] font-medium uppercase tracking-wider text-white/55";

function todayVe(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Caracas",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function fmtMoney(moneda: TesoreriaMoneda, val: number): string {
  const n = Number(val || 0).toFixed(2);
  if (moneda === "VES") return `Bs ${n}`;
  if (moneda === "USDT") return `${n} USDT`;
  return `$${n}`;
}

export function TesoreriaPanel({
  supabase,
  success,
  error: notifyError,
}: {
  supabase: SupabaseClient<Database>;
  success: (msg: string) => void;
  error: (msg: string) => void;
}) {
  const [cuentas, setCuentas] = useState<TesoreriaCuentaRow[]>([]);
  const [movs, setMovs] = useState<TesoreriaMovimientoRow[]>([]);
  const [migrated, setMigrated] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Form cuenta
  const [cNombre, setCNombre] = useState("");
  const [cTipo, setCTipo] = useState<CuentaTipo>("banco");
  const [cMoneda, setCMoneda] = useState<TesoreriaMoneda>("USD");
  const [cSaldo, setCSaldo] = useState("0");

  // Form movimiento
  const [mCuenta, setMCuenta] = useState("");
  const [mDestino, setMDestino] = useState("");
  const [mFecha, setMFecha] = useState(() => todayVe());
  const [mTipo, setMTipo] = useState<MovimientoTipo>("ingreso");
  const [mMonto, setMMonto] = useState("");
  const [mTasa, setMTasa] = useState("");
  const [mRef, setMRef] = useState("");
  const [mConcepto, setMConcepto] = useState("");
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  const getToken = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  }, [supabase]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const token = await getToken();
      if (!token) return;
      const res = await fetch("/api/gm/tesoreria", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        migrated?: boolean;
        cuentas?: TesoreriaCuentaRow[];
        movimientos?: TesoreriaMovimientoRow[];
        error?: string;
      } | null;
      if (!res.ok || !json?.ok) {
        notifyError(json?.error || "No pudimos cargar tesorería.");
        return;
      }
      setMigrated(json.migrated !== false);
      setCuentas(json.cuentas ?? []);
      setMovs(json.movimientos ?? []);
      if (!mCuenta && (json.cuentas?.length ?? 0) > 0) {
        setMCuenta(json.cuentas![0].id);
      }
    } finally {
      setLoading(false);
    }
  }, [getToken, notifyError, mCuenta]);

  useEffect(() => {
    void load();
  }, [load]);

  const saldos = useMemo(() => computeSaldosPorCuenta(cuentas, movs), [cuentas, movs]);
  const cuentaById = useMemo(() => new Map(cuentas.map((c) => [c.id, c])), [cuentas]);

  async function submitCuenta(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    const saldoNum = Number(cSaldo.replace(",", ".")) || 0;
    setBusy(true);
    try {
      const token = await getToken();
      if (!token) return;
      const res = await fetch("/api/gm/tesoreria", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          kind: "cuenta",
          nombre: cNombre.trim(),
          tipo: cTipo,
          moneda: cMoneda,
          saldo_inicial: saldoNum,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        cuenta?: TesoreriaCuentaRow;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok || !json.cuenta) {
        notifyError(json?.error || "No pudimos crear la cuenta.");
        return;
      }
      setCuentas((prev) => [...prev, json.cuenta!]);
      if (!mCuenta) setMCuenta(json.cuenta.id);
      setCNombre("");
      setCSaldo("0");
      success("Cuenta de tesorería creada.");
    } finally {
      setBusy(false);
    }
  }

  async function submitMovimiento(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    const montoNum = Number(mMonto.replace(",", "."));
    const tasaNum = mTasa.trim() ? Number(mTasa.replace(",", ".")) : null;
    if (!Number.isFinite(montoNum) || montoNum <= 0) {
      notifyError("Indicá un monto mayor a 0.");
      return;
    }
    setBusy(true);
    try {
      const token = await getToken();
      if (!token) return;
      const res = await fetch("/api/gm/tesoreria", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          cuenta_id: mCuenta,
          cuenta_destino_id: mTipo === "transferencia" ? mDestino || null : null,
          fecha: mFecha,
          tipo: mTipo,
          monto: montoNum,
          tasa: tasaNum && Number.isFinite(tasaNum) && tasaNum > 0 ? tasaNum : null,
          referencia: mRef.trim() || null,
          concepto: mConcepto.trim(),
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        movimiento?: TesoreriaMovimientoRow;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok || !json.movimiento) {
        notifyError(json?.error || "No pudimos registrar el movimiento.");
        return;
      }
      setMovs((prev) => [json.movimiento!, ...prev]);
      setMMonto("");
      setMTasa("");
      setMRef("");
      setMConcepto("");
      success("Movimiento registrado.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleConciliado(row: TesoreriaMovimientoRow) {
    setBusy(true);
    try {
      const token = await getToken();
      if (!token) return;
      const res = await fetch("/api/gm/tesoreria", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id: row.id, conciliado: !row.conciliado }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        movimiento?: { id: string; conciliado: boolean; conciliado_at: string | null };
        error?: string;
      } | null;
      if (!res.ok || !json?.ok || !json.movimiento) {
        notifyError(json?.error || "No pudimos actualizar la conciliación.");
        return;
      }
      setMovs((prev) =>
        prev.map((m) =>
          m.id === row.id
            ? { ...m, conciliado: json.movimiento!.conciliado, conciliado_at: json.movimiento!.conciliado_at }
            : m,
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  async function importCsvExtracto(file: File) {
    if (!mCuenta) {
      notifyError("Creá o seleccioná una cuenta antes de importar.");
      return;
    }
    const text = await file.text();
    const parsed = parseExtractoCsv(text);
    if (parsed.length === 0) {
      notifyError("No se encontraron filas válidas (formato: fecha,concepto,monto[,referencia]).");
      return;
    }
    setBusy(true);
    let okCount = 0;
    try {
      const token = await getToken();
      if (!token) return;
      const inserted: TesoreriaMovimientoRow[] = [];
      for (const row of parsed.slice(0, 200)) {
        const res = await fetch("/api/gm/tesoreria", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            cuenta_id: mCuenta,
            fecha: row.fecha,
            tipo: row.tipo,
            monto: row.monto,
            referencia: row.referencia,
            concepto: row.concepto,
          }),
        });
        const json = (await res.json().catch(() => null)) as { ok?: boolean; movimiento?: TesoreriaMovimientoRow } | null;
        if (res.ok && json?.ok && json.movimiento) {
          inserted.push(json.movimiento);
          okCount++;
        }
      }
      if (inserted.length > 0) {
        setMovs((prev) => [...inserted, ...prev]);
        success(`Importados ${okCount} de ${parsed.length} movimientos en la cuenta seleccionada.`);
      } else {
        notifyError("No se pudo importar ningún movimiento.");
      }
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-10 text-[13px] text-white/60">
        <Spinner /> Cargando tesorería…
      </div>
    );
  }

  return (
    <div className="cari-scroll-ghost mt-3 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1.5">
      {!migrated && (
        <div role="status" className="border border-amber-400/35 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-100/90">
          Aplicá la migración <code>20270101000053_tesoreria.sql</code> en Supabase para habilitar cuentas, transferencias internas y conciliación.
        </div>
      )}

      {/* Saldos por cuenta */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {cuentas.map((c) => (
          <Card key={c.id} className="p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-[12px] font-semibold text-white">{c.nombre}</p>
              <Badge tone="neutral">{CUENTA_TIPO_LABELS[c.tipo]}</Badge>
            </div>
            <p className="mt-1.5 font-display text-[18px] leading-none tabular-nums text-[var(--color-orange)]">
              {fmtMoney(c.moneda, saldos.get(c.id) ?? 0)}
            </p>
            <p className="mt-1 text-[11px] text-white/40">
              Inicial: {fmtMoney(c.moneda, c.saldo_inicial)}
            </p>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="space-y-3">
          <Card className="p-3">
            <h3 className="mb-2 border-b border-white/10 pb-1.5 font-display text-[13px] uppercase tracking-tight text-white">
              Nueva cuenta / billetera
            </h3>
            <form onSubmit={submitCuenta} className="space-y-2">
              <div>
                <label className={labelCls}>Nombre</label>
                <input type="text" required placeholder="Ej. Banesco Pago Móvil" value={cNombre} onChange={(e) => setCNombre(e.target.value)} className={fieldCls} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={labelCls}>Tipo</label>
                  <select value={cTipo} onChange={(e) => setCTipo(e.target.value as CuentaTipo)} className={fieldCls}>
                    {CUENTA_TIPOS.map((t) => (
                      <option key={t} value={t}>{CUENTA_TIPO_LABELS[t]}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Moneda</label>
                  <select value={cMoneda} onChange={(e) => setCMoneda(e.target.value as TesoreriaMoneda)} className={fieldCls}>
                    {TESORERIA_MONEDAS.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className={labelCls}>Saldo inicial</label>
                <input type="text" inputMode="decimal" value={cSaldo} onChange={(e) => setCSaldo(e.target.value)} className={fieldCls} />
              </div>
              <button type="submit" disabled={busy || !migrated} className="h-9 w-full bg-[var(--color-orange)] text-[12px] font-semibold uppercase tracking-wider text-black disabled:opacity-45">
                Crear cuenta
              </button>
            </form>
          </Card>

          {cuentas.length > 0 && (
            <Card className="p-3">
              <h3 className="mb-2 border-b border-white/10 pb-1.5 font-display text-[13px] uppercase tracking-tight text-white">
                Registrar movimiento
              </h3>
              <form onSubmit={submitMovimiento} className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className={labelCls}>Tipo</label>
                    <select value={mTipo} onChange={(e) => setMTipo(e.target.value as MovimientoTipo)} className={fieldCls}>
                      {MOVIMIENTO_TIPOS.map((t) => (
                        <option key={t} value={t}>{MOVIMIENTO_TIPO_LABELS[t]}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>Fecha</label>
                    <input type="date" required value={mFecha} onChange={(e) => setMFecha(e.target.value)} className={fieldCls} />
                  </div>
                </div>
                <div>
                  <label className={labelCls}>{mTipo === "transferencia" ? "Cuenta origen" : "Cuenta"}</label>
                  <select required value={mCuenta} onChange={(e) => setMCuenta(e.target.value)} className={fieldCls}>
                    {cuentas.map((c) => (
                      <option key={c.id} value={c.id}>{c.nombre} ({c.moneda})</option>
                    ))}
                  </select>
                </div>
                {mTipo === "transferencia" && (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className={labelCls}>Destino</label>
                      <select required value={mDestino} onChange={(e) => setMDestino(e.target.value)} className={fieldCls}>
                        <option value="">Elegir…</option>
                        {cuentas.filter((c) => c.id !== mCuenta).map((c) => (
                          <option key={c.id} value={c.id}>{c.nombre} ({c.moneda})</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={labelCls}>Tasa conv.</label>
                      <input type="text" inputMode="decimal" placeholder="1.0" value={mTasa} onChange={(e) => setMTasa(e.target.value)} className={fieldCls} />
                    </div>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className={labelCls}>Monto</label>
                    <input type="text" inputMode="decimal" required placeholder="0.00" value={mMonto} onChange={(e) => setMMonto(e.target.value)} className={fieldCls} />
                  </div>
                  <div>
                    <label className={labelCls}>Referencia</label>
                    <input type="text" placeholder="Opcional" value={mRef} onChange={(e) => setMRef(e.target.value)} className={fieldCls} />
                  </div>
                </div>
                <div>
                  <label className={labelCls}>Concepto</label>
                  <input type="text" required placeholder="Ej. Compra de divisas / Fee" value={mConcepto} onChange={(e) => setMConcepto(e.target.value)} className={fieldCls} />
                </div>
                <button type="submit" disabled={busy || !migrated} className="h-9 w-full bg-[var(--color-orange)] text-[12px] font-semibold uppercase tracking-wider text-black disabled:opacity-45">
                  Guardar movimiento
                </button>
              </form>
            </Card>
          )}
        </div>

        <Card className="p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-1.5">
            <div className="flex items-center gap-2">
              <h3 className="font-display text-[13px] uppercase tracking-tight text-white">
                Movimientos y conciliación
              </h3>
              <Badge tone="neutral">{movs.length}</Badge>
            </div>
            {cuentas.length > 0 && migrated && (
              <>
                <input
                  ref={csvInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  className="sr-only"
                  aria-label="Importar extracto CSV"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) void importCsvExtracto(f);
                  }}
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => csvInputRef.current?.click()}
                  className="h-7 border border-white/15 px-2.5 text-[11px] text-white/80 transition hover:border-[var(--color-orange)]/60 hover:text-white disabled:opacity-45"
                >
                  Importar CSV
                </button>
              </>
            )}
          </div>
          {movs.length === 0 ? (
            <p className="py-8 text-[12px] text-white/45">Aún no hay movimientos registrados.</p>
          ) : (
            <ul className="divide-y divide-white/[0.06]">
              {movs.map((m) => {
                const cuenta = cuentaById.get(m.cuenta_id);
                const dest = m.cuenta_destino_id ? cuentaById.get(m.cuenta_destino_id) : null;
                return (
                  <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[12px]">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-white">{m.concepto}</span>
                        <Badge tone={m.conciliado ? "green" : "neutral"}>
                          {m.conciliado ? "Conciliado" : "Pendiente"}
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-[11px] text-white/50">
                        {m.fecha} · {MOVIMIENTO_TIPO_LABELS[m.tipo]} · {cuenta?.nombre ?? "Cuenta"}
                        {dest ? ` → ${dest.nombre}` : ""}
                        {m.referencia ? ` · Ref: ${m.referencia}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`font-semibold tabular-nums ${m.tipo === "ingreso" || m.tipo === "ajuste" ? "text-emerald-300" : "text-white"}`}>
                        {cuenta ? fmtMoney(cuenta.moneda, m.monto) : `$${Number(m.monto).toFixed(2)}`}
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void toggleConciliado(m)}
                        className="h-8 border border-white/15 px-2.5 text-[11px] text-white/75 hover:border-[var(--color-orange)]/60 hover:text-white disabled:opacity-45"
                      >
                        {m.conciliado ? "Desmarcar" : "Conciliar"}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
