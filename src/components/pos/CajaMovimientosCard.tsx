import { useCallback, useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { cajaAuthHeaders } from "../../lib/cajaPinClient";
import { Badge, inputClass } from "../gm/ui";

type MovimientoCaja = {
  id: string;
  turno_id: string;
  tipo: "ingreso" | "egreso" | "retiro";
  moneda: "USD" | "VES";
  monto: number;
  concepto: string;
  usuario_nombre: string | null;
  created_at: string;
};

const TIPO_LABEL: Record<MovimientoCaja["tipo"], string> = {
  ingreso: "Ingreso",
  egreso: "Egreso",
  retiro: "Retiro",
};

export function CajaMovimientosCard({
  supabase,
  turnoId,
}: {
  supabase: SupabaseClient<Database>;
  turnoId: string;
}) {
  const [movs, setMovs] = useState<MovimientoCaja[]>([]);
  const [migrated, setMigrated] = useState(true);
  const [tipo, setTipo] = useState<MovimientoCaja["tipo"]>("egreso");
  const [moneda, setMoneda] = useState<MovimientoCaja["moneda"]>("USD");
  const [monto, setMonto] = useState("");
  const [concepto, setConcepto] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    try {
      const res = await fetch(`/api/pos/caja-movimientos?turno_id=${encodeURIComponent(turnoId)}`, {
        headers: cajaAuthHeaders(token),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        migrated?: boolean;
        movimientos?: MovimientoCaja[];
        error?: string;
      } | null;
      if (!res.ok || !json?.ok) {
        setError(json?.error || "No pudimos leer caja chica.");
        return;
      }
      setMigrated(json.migrated !== false);
      setMovs(json.movimientos ?? []);
      setError(null);
    } catch {
      setError("Sin conexión al leer caja chica.");
    }
  }, [supabase, turnoId]);

  useEffect(() => {
    void load();
  }, [load]);

  const neto = useMemo(() => {
    let usd = 0;
    let ves = 0;
    for (const m of movs) {
      const sign = m.tipo === "ingreso" ? 1 : -1;
      if (m.moneda === "USD") usd += sign * Number(m.monto || 0);
      else ves += sign * Number(m.monto || 0);
    }
    return { usd: Math.round(usd * 100) / 100, ves: Math.round(ves * 100) / 100 };
  }, [movs]);

  async function submit(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    const montoNum = Number(monto.replace(",", "."));
    if (!Number.isFinite(montoNum) || montoNum <= 0) {
      setError("Indicá un monto mayor a 0.");
      return;
    }
    if (concepto.trim().length < 2) {
      setError("Indicá un concepto breve.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return;
      const res = await fetch("/api/pos/caja-movimientos", {
        method: "POST",
        headers: cajaAuthHeaders(token, true),
        body: JSON.stringify({
          turno_id: turnoId,
          tipo,
          moneda,
          monto: montoNum,
          concepto: concepto.trim(),
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        movimiento?: MovimientoCaja;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok || !json.movimiento) {
        setError(json?.error || "No pudimos registrar el movimiento.");
        return;
      }
      setMovs((prev) => [json.movimiento!, ...prev]);
      setMonto("");
      setConcepto("");
    } catch {
      setError("Sin conexión al guardar el movimiento.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-2.5 border border-white/[0.08] bg-black/20 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[12px] font-semibold uppercase tracking-wider text-white/75">
          Caja chica del turno
        </h3>
        <div className="flex items-center gap-2 text-[11px] tabular-nums">
          <span className={neto.usd >= 0 ? "text-emerald-300/85" : "text-red-300"}>
            USD {neto.usd >= 0 ? "+" : ""}{neto.usd.toFixed(2)}
          </span>
          {neto.ves !== 0 && (
            <span className={neto.ves >= 0 ? "text-emerald-300/85" : "text-red-300"}>
              Bs {neto.ves >= 0 ? "+" : ""}{neto.ves.toFixed(2)}
            </span>
          )}
        </div>
      </div>

      {!migrated ? (
        <p className="text-[11px] text-amber-200/85">
          Aplicá la migración <code>20270101000051_caja_movimientos.sql</code> para activar caja chica.
        </p>
      ) : (
        <form onSubmit={submit} className="grid grid-cols-2 gap-2 sm:grid-cols-[110px_80px_100px_1fr_auto]">
          <select
            value={tipo}
            onChange={(e) => setTipo(e.target.value as MovimientoCaja["tipo"])}
            aria-label="Tipo de movimiento"
            className={inputClass}
          >
            <option value="egreso">Egreso</option>
            <option value="retiro">Retiro</option>
            <option value="ingreso">Ingreso</option>
          </select>
          <select
            value={moneda}
            onChange={(e) => setMoneda(e.target.value as MovimientoCaja["moneda"])}
            aria-label="Moneda"
            className={inputClass}
          >
            <option value="USD">USD</option>
            <option value="VES">VES</option>
          </select>
          <input
            type="text"
            inputMode="decimal"
            placeholder="Monto"
            value={monto}
            onChange={(e) => setMonto(e.target.value)}
            aria-label="Monto"
            className={inputClass}
          />
          <input
            type="text"
            maxLength={160}
            placeholder="Ej: hielo, pago motorizado, sencillo"
            value={concepto}
            onChange={(e) => setConcepto(e.target.value)}
            aria-label="Concepto"
            className={`${inputClass} col-span-2 sm:col-span-1`}
          />
          <button
            type="submit"
            disabled={busy}
            className="col-span-2 min-h-10 bg-[var(--color-orange)] px-3 text-[12px] font-bold text-black disabled:opacity-45 sm:col-span-1"
          >
            {busy ? "…" : "Registrar"}
          </button>
        </form>
      )}

      {error && (
        <p role="alert" className="text-[12px] text-red-200">
          {error}
        </p>
      )}

      {movs.length > 0 && (
        <ul className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
          {movs.slice(0, 10).map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-2 py-1.5 text-[12px]">
              <div className="flex min-w-0 items-center gap-2">
                <Badge tone={m.tipo === "ingreso" ? "green" : m.tipo === "retiro" ? "orange" : "neutral"}>
                  {TIPO_LABEL[m.tipo]}
                </Badge>
                <span className="truncate text-white/80">{m.concepto}</span>
              </div>
              <span className={`shrink-0 tabular-nums font-medium ${m.tipo === "ingreso" ? "text-emerald-300" : "text-red-300"}`}>
                {m.tipo === "ingreso" ? "+" : "-"}
                {m.moneda === "VES" ? `Bs ${Number(m.monto).toFixed(2)}` : `$${Number(m.monto).toFixed(2)}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
