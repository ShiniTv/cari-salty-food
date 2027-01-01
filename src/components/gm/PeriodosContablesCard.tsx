import { useCallback, useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { Badge, Card, Spinner } from "./ui";

type PeriodoRow = {
  periodo: string;
  estado: "abierto" | "cerrado";
  cerrado_at: string | null;
  cerrado_por: string | null;
  notas: string | null;
  updated_at: string;
};

function currentPeriodo(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Caracas",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year")?.value ?? "2027";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  return `${y}-${m}`;
}

export function PeriodosContablesCard({
  supabase,
  success,
  error: notifyError,
}: {
  supabase: SupabaseClient<Database>;
  success: (msg: string) => void;
  error: (msg: string) => void;
}) {
  const [periodos, setPeriodos] = useState<PeriodoRow[]>([]);
  const [periodo, setPeriodo] = useState(() => currentPeriodo());
  const [notas, setNotas] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return;
      const res = await fetch("/api/gm/contabilidad/periodos", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        periodos?: PeriodoRow[];
        error?: string;
      } | null;
      if (!res.ok || !json?.ok) {
        notifyError(json?.error || "No pudimos cargar los períodos contables.");
        return;
      }
      setPeriodos(json.periodos ?? []);
    } catch {
      notifyError("Sin conexión al cargar los períodos.");
    } finally {
      setLoading(false);
    }
  }, [supabase, notifyError]);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveEstado(targetPeriodo: string, estado: "abierto" | "cerrado", noteText?: string) {
    setBusy(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return;
      const res = await fetch("/api/gm/contabilidad/periodos", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          periodo: targetPeriodo,
          estado,
          notas: noteText?.trim() || null,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        periodo?: PeriodoRow;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok || !json.periodo) {
        notifyError(json?.error || "No pudimos actualizar el período.");
        return;
      }
      setPeriodos((prev) => {
        const rest = prev.filter((p) => p.periodo !== json.periodo!.periodo);
        return [json.periodo!, ...rest].sort((a, b) => b.periodo.localeCompare(a.periodo));
      });
      setNotas("");
      success(`Período ${targetPeriodo} marcado como ${estado}.`);
    } catch {
      notifyError("Sin conexión al actualizar el período.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="cari-scroll-ghost mt-3 grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto pr-1 lg:grid-cols-[320px_minmax(0,1fr)]">
      <Card className="h-fit p-3.5">
        <h3 className="mb-2 border-b border-white/10 pb-1.5 font-display text-[13px] uppercase tracking-tight text-white">
          Cierre mensual
        </h3>
        <p className="mb-3 text-[12px] leading-snug text-white/55">
          Registrá el estado de cada mes contable (cerrado o abierto) con observaciones de conciliación.
        </p>
        <div className="space-y-2.5">
          <label className="block">
            <span className="text-[11px] font-medium uppercase tracking-wider text-white/55">
              Mes (YYYY-MM)
            </span>
            <input
              type="month"
              value={periodo}
              onChange={(e) => setPeriodo(e.target.value)}
              className="mt-1 w-full border border-white/15 bg-black/30 px-3 py-2 text-[13px] text-white"
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-medium uppercase tracking-wider text-white/55">
              Nota de cierre (opcional)
            </span>
            <input
              type="text"
              maxLength={400}
              placeholder="Ej. Conciliado con Banesco y Binance"
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
              className="mt-1 w-full border border-white/15 bg-black/30 px-3 py-2 text-[13px] text-white placeholder:text-white/40"
            />
          </label>
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              disabled={busy || !/^\d{4}-(0[1-9]|1[0-2])$/.test(periodo)}
              onClick={() => void saveEstado(periodo, "cerrado", notas)}
              className="flex-1 bg-[var(--color-orange)] px-3 py-2 text-[12px] font-semibold uppercase tracking-wider text-black disabled:opacity-45"
            >
              Cerrar mes
            </button>
            <button
              type="button"
              disabled={busy || !/^\d{4}-(0[1-9]|1[0-2])$/.test(periodo)}
              onClick={() => void saveEstado(periodo, "abierto", notas)}
              className="border border-white/20 px-3 py-2 text-[12px] text-white/80 disabled:opacity-45"
            >
              Reabrir
            </button>
          </div>
        </div>
      </Card>

      <Card className="p-3.5">
        <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-1.5">
          <h3 className="font-display text-[13px] uppercase tracking-tight text-white">
            Historial de períodos
          </h3>
          <Badge tone="neutral">{periodos.length}</Badge>
        </div>
        {loading ? (
          <div className="flex items-center gap-2 py-8 text-[12px] text-white/55">
            <Spinner /> Cargando períodos…
          </div>
        ) : periodos.length === 0 ? (
          <p className="py-8 text-[12px] text-white/45">
            Aún no hay cierres mensuales registrados.
          </p>
        ) : (
          <ul className="divide-y divide-white/[0.06]">
            {periodos.map((row) => (
              <li key={row.periodo} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-display text-[14px] tabular-nums text-white">{row.periodo}</span>
                    <Badge tone={row.estado === "cerrado" ? "green" : "orange"}>
                      {row.estado === "cerrado" ? "Cerrado" : "Abierto"}
                    </Badge>
                  </div>
                  {row.notas && <p className="mt-0.5 text-[11px] text-white/55">{row.notas}</p>}
                  {row.cerrado_at && (
                    <p className="text-[11px] text-white/40">
                      Cerrado el {new Date(row.cerrado_at).toLocaleString("es-VE", { dateStyle: "short", timeStyle: "short" })}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void saveEstado(row.periodo, row.estado === "cerrado" ? "abierto" : "cerrado", row.notas ?? "")
                  }
                  className="border border-white/15 px-2.5 py-1 text-[11px] text-white/75 transition hover:border-[var(--color-orange)]/60 hover:text-white disabled:opacity-45"
                >
                  {row.estado === "cerrado" ? "Reabrir" : "Cerrar"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
