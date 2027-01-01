import { useCallback, useEffect, useMemo, useState, type SyntheticEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchIdempotente } from "../../lib/idempotenciaClient";
import type { Database } from "../../lib/supabase/client";
import {
  CAJA_METODOS,
  CAJA_METODO_LABELS,
  totalContadoUsd,
  type ArqueoResumen,
  type CajaMetodo,
  type CajaTurnoRow,
  type ContadoMap,
} from "../../lib/caja";
import { Badge, EmptyState, inputClass } from "../gm/ui";
import { StaffIconButton } from "../staff/StaffHeader";
import { CariIcon } from "../ui/CariIcon";
import { cajaAuthHeaders } from "../../lib/cajaPinClient";
import { CajaArqueoSkeleton } from "../ui/Skeletons";
import { formatPrice } from "../../data/menu";
import { printArqueoTicket } from "../../lib/printTicket";
import { useBrand } from "../../lib/useBrand";
import { CajaMovimientosCard } from "./CajaMovimientosCard";

const btnPrimary =
  "inline-flex min-h-10 items-center justify-center bg-[var(--color-orange)] px-4 text-[13px] font-bold text-black transition hover:bg-[var(--color-orange-soft)] disabled:opacity-45";
const btnGhost =
  "inline-flex min-h-10 items-center justify-center border border-white/15 bg-white/[0.03] px-3.5 text-[13px] font-medium text-white/75 transition hover:border-white/35 hover:text-white disabled:opacity-45";

type Props = {
  supabase: SupabaseClient<Database>;
};

const EMPTY_CONTADO: ContadoMap = {
  efectivo_usd: 0,
  efectivo_ves: 0,
  pago_movil: 0,
  transferencia: 0,
  tarjeta: 0,
  binance: 0,
  zelle: 0,
  otro: 0,
};

function fmtDateTime(iso: string | null): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("es-VE", {
    timeZone: "America/Caracas",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

function diffTone(diff: number): "green" | "orange" | "red" {
  if (Math.abs(diff) < 0.01) return "green";
  return diff > 0 ? "orange" : "red";
}

function diffLabel(diff: number): string {
  if (Math.abs(diff) < 0.01) return "Cuadrado";
  return diff > 0 ? `Sobrante +${formatPrice(diff)}` : `Faltante -${formatPrice(Math.abs(diff))}`;
}

export function CajaArqueo({ supabase }: Props) {
  const brand = useBrand();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [tasaBcv, setTasaBcv] = useState<number | null>(null);
  const [turno, setTurno] = useState<CajaTurnoRow | null>(null);
  const [arqueo, setArqueo] = useState<ArqueoResumen | null>(null);
  const [historial, setHistorial] = useState<CajaTurnoRow[]>([]);

  // Open shift form
  const [fondoUsd, setFondoUsd] = useState("0");
  const [fondoVes, setFondoVes] = useState("0");
  const [openNotas, setOpenNotas] = useState("");

  // Close shift form
  const [contadoStr, setContadoStr] = useState<Record<CajaMetodo, string>>(() =>
    Object.fromEntries(CAJA_METODOS.map((m) => [m, ""])) as Record<CajaMetodo, string>,
  );
  const [closeNotas, setCloseNotas] = useState("");
  const [confirmClose, setConfirmClose] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const authHeaders = useCallback(async (): Promise<Record<string, string> | null> => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return null;
    return cajaAuthHeaders(token, true);
  }, [supabase]);

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setRefreshing(true);
      setError(null);
      try {
        const headers = await authHeaders();
        if (!headers) {
          setError("Sesión expirada. Recarga la página.");
          return;
        }
        const res = await fetch("/api/pos/caja", { headers });
        const body = await res.json().catch(() => null);
        if (!res.ok || !body?.ok) {
          setError(body?.error || "No se pudo consultar la caja");
          return;
        }
        setTasaBcv(body.tasa_bcv ?? null);
        setTurno(body.turno_abierto ?? null);
        setArqueo(body.arqueo ?? null);
        setHistorial(body.historial ?? []);
      } catch {
        setError("Error de red consultando la caja");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [authHeaders],
  );

  useEffect(() => {
    void load(true);
  }, [load]);

  const contadoNum = useMemo<ContadoMap>(() => {
    const out = { ...EMPTY_CONTADO };
    for (const m of CAJA_METODOS) {
      const n = Number(String(contadoStr[m] ?? "").replace(",", "."));
      out[m] = Number.isFinite(n) && n >= 0 ? n : 0;
    }
    return out;
  }, [contadoStr]);

  const liveContadoUsd = useMemo(
    () => totalContadoUsd(contadoNum, tasaBcv ?? turno?.tasa_bcv ?? null),
    [contadoNum, tasaBcv, turno?.tasa_bcv],
  );

  const liveDiffUsd = useMemo(() => {
    if (!arqueo) return 0;
    return Math.round((liveContadoUsd - arqueo.total_esperado_usd) * 100) / 100;
  }, [liveContadoUsd, arqueo]);

  function fillExpected() {
    if (!arqueo) return;
    const next = { ...contadoStr };
    for (const line of arqueo.lines) {
      next[line.metodo] = line.esperado > 0 ? String(line.esperado) : "0";
    }
    setContadoStr(next);
  }

  async function abrirTurno(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const headers = await authHeaders();
      if (!headers) {
        setError("Sesión expirada");
        return;
      }
      const usd = Number(fondoUsd.replace(",", ".")) || 0;
      const ves = Number(fondoVes.replace(",", ".")) || 0;
      const res = await fetch("/api/pos/caja", {
        method: "POST",
        headers,
        body: JSON.stringify({
          fondo_usd: Math.max(0, usd),
          fondo_ves: Math.max(0, ves),
          notas: openNotas.trim() || null,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) {
        setError(body?.error || "No se pudo abrir el turno");
        return;
      }
      setOpenNotas("");
      setFondoUsd("0");
      setFondoVes("0");
      setNotice("Turno de caja abierto");
      await load(true);
    } catch {
      setError("Error de red al abrir el turno de caja");
    } finally {
      setBusy(false);
    }
  }

  async function cerrarTurno() {
    if (!turno) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const headers = await authHeaders();
      if (!headers) {
        setError("Sesión expirada");
        return;
      }
      const res = await fetchIdempotente("/api/pos/caja", {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          turno_id: turno.id,
          contado: contadoNum,
          notas: closeNotas.trim() || null,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) {
        setError(body?.error || "No se pudo cerrar el turno");
        return;
      }
      setConfirmClose(false);
      setCloseNotas("");
      setContadoStr(
        Object.fromEntries(CAJA_METODOS.map((m) => [m, ""])) as Record<CajaMetodo, string>,
      );
      setNotice("Turno cerrado y arqueo guardado");
      await load(true);
    } catch {
      setError("Error de red al cerrar el turno de caja");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <CajaArqueoSkeleton />;
  }

  return (
    <div className="cari-scroll-ghost flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain pr-1">
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
        <div>
          <h2 className="font-display text-[17px] uppercase leading-none tracking-tight text-white">
            Arqueo de caja
          </h2>
          <p className="mt-1 text-[12px] text-white/45">
            {turno
              ? `Turno abierto desde ${fmtDateTime(turno.abierto_at)} por ${turno.abierto_por_nombre || "Staff"}`
              : "No hay turno abierto en este momento"}
            {tasaBcv ? ` · BCV Bs ${tasaBcv.toFixed(2)}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={turno ? "green" : "neutral"}>{turno ? "Turno abierto" : "Cerrada"}</Badge>
          {turno && arqueo && (
            <button
              type="button"
              onClick={() =>
                printArqueoTicket({
                  tipo: "X",
                  brand,
                  abiertoAt: turno.abierto_at,
                  abiertoPor: turno.abierto_por_nombre,
                  fondoUsd: Number(turno.fondo_usd || 0),
                  fondoVes: Number(turno.fondo_ves || 0),
                  ventasUsd: arqueo.ventas_usd,
                  totalPedidos: arqueo.total_pedidos,
                  totalEsperadoUsd: arqueo.total_esperado_usd,
                  totalContadoUsd: liveContadoUsd,
                  diferenciaUsd: liveDiffUsd,
                  tasaBcv,
                  notas: closeNotas.trim() || null,
                  lines: arqueo.lines.map((l) => ({
                    label: l.label,
                    moneda: l.moneda,
                    esperado: l.esperado,
                    contado: contadoNum[l.metodo],
                    count: l.count,
                  })),
                })
              }
              className="inline-flex h-9 items-center gap-1.5 border border-white/15 bg-white/[0.03] px-2.5 text-[12px] font-medium text-white/80 transition hover:border-[var(--color-orange)]/60 hover:text-white"
            >
              Corte X
            </button>
          )}
          <StaffIconButton label="Actualizar arqueo" disabled={refreshing} onClick={() => void load()}>
            <CariIcon name="refresh" size={16} className={refreshing ? "animate-spin" : undefined} />
          </StaffIconButton>
        </div>
      </div>

      {error && (
        <p className="border border-red-400/40 bg-red-500/10 px-3 py-2 text-[13px] text-red-200" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="border border-emerald-400/35 bg-emerald-500/10 px-3 py-2 text-[13px] text-emerald-200" role="status">
          {notice}
        </p>
      )}

      {/* Main section: open or close shift */}
      {!turno ? (
        <form
          onSubmit={abrirTurno}
          className="border border-white/[0.08] bg-white/[0.02] p-4 sm:p-5"
        >
          <h3 className="font-display text-[14px] uppercase tracking-wide text-white">
            Abrir turno de caja
          </h3>
          <p className="mt-1 text-[12px] text-white/50">
            Registra el fondo inicial de efectivo (sencillo/vuelto) para cuadrar el cierre al final de la jornada.
          </p>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="text-[11px] font-medium uppercase tracking-wider text-white/55">
                Fondo inicial USD ($)
              </span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={fondoUsd}
                onChange={(e) => setFondoUsd(e.target.value)}
                className={`${inputClass} mt-1`}
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-medium uppercase tracking-wider text-white/55">
                Fondo inicial Bs
              </span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={fondoVes}
                onChange={(e) => setFondoVes(e.target.value)}
                className={`${inputClass} mt-1`}
              />
            </label>
          </div>

          <label className="mt-3 block">
            <span className="text-[11px] font-medium uppercase tracking-wider text-white/55">
              Notas de apertura (opcional)
            </span>
            <input
              type="text"
              maxLength={300}
              placeholder="Ej: vuelto para la tarde"
              value={openNotas}
              onChange={(e) => setOpenNotas(e.target.value)}
              className={`${inputClass} mt-1`}
            />
          </label>

          <div className="mt-4 flex justify-end">
            <button type="submit" disabled={busy} className={btnPrimary}>
              {busy ? "Abriendo…" : "Abrir turno"}
            </button>
          </div>
        </form>
      ) : (
        <div className="space-y-4 border border-white/[0.08] bg-white/[0.02] p-4 sm:p-5">
          {/* Shift KPIs */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="border border-white/[0.06] bg-black/25 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-white/45">
                Fondo inicial
              </p>
              <p className="mt-1 font-display text-[17px] tabular-nums text-white">
                {formatPrice(Number(turno.fondo_usd || 0))}
              </p>
              {Number(turno.fondo_ves || 0) > 0 && (
                <p className="text-[11px] tabular-nums text-white/45">
                  + Bs {Number(turno.fondo_ves).toFixed(2)}
                </p>
              )}
            </div>
            <div className="border border-white/[0.06] bg-black/25 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-white/45">
                Ventas cobradas
              </p>
              <p className="mt-1 font-display text-[17px] tabular-nums text-white">
                {formatPrice(arqueo?.ventas_usd ?? 0)}
              </p>
              <p className="text-[11px] text-white/45">
                {arqueo?.total_pedidos ?? 0} pedido{(arqueo?.total_pedidos ?? 0) === 1 ? "" : "s"}
              </p>
            </div>
            <div className="border border-white/[0.06] bg-black/25 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-white/45">
                Esperado total
              </p>
              <p className="mt-1 font-display text-[17px] tabular-nums text-[var(--color-orange)]">
                {formatPrice(arqueo?.total_esperado_usd ?? 0)}
              </p>
              <p className="text-[11px] text-white/45">Fondo + cobros</p>
            </div>
            <div className="border border-white/[0.06] bg-black/25 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-white/45">
                Contado actual
              </p>
              <p className="mt-1 font-display text-[17px] tabular-nums text-white">
                {formatPrice(liveContadoUsd)}
              </p>
              <div className="mt-0.5">
                <Badge tone={diffTone(liveDiffUsd)}>{diffLabel(liveDiffUsd)}</Badge>
              </div>
            </div>
          </div>

          {/* Count table */}
          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[12px] font-semibold uppercase tracking-wider text-white/65">
                Conteo por método de pago
              </h3>
              <button
                type="button"
                onClick={fillExpected}
                className="text-[12px] font-medium text-[var(--color-orange)] hover:underline"
              >
                Rellenar con esperado
              </button>
            </div>

            <div className="divide-y divide-white/[0.06] border border-white/[0.08]">
              {arqueo?.lines.map((line) => {
                const entered = contadoNum[line.metodo];
                const diff = Math.round((entered - line.esperado) * 100) / 100;
                const isVes = line.moneda === "VES";
                const unit = isVes ? "Bs" : "$";
                return (
                  <div
                    key={line.metodo}
                    className="grid grid-cols-1 items-center gap-2 px-3 py-2.5 sm:grid-cols-[1.2fr_1fr_1fr_0.9fr]"
                  >
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-white">{line.label}</p>
                      <p className="text-[11px] text-white/40">
                        {line.count} cobro{line.count === 1 ? "" : "s"}
                        {line.metodo === "efectivo_usd" && Number(turno.fondo_usd) > 0
                          ? ` · incluye fondo ${formatPrice(Number(turno.fondo_usd))}`
                          : ""}
                        {line.metodo === "efectivo_ves" && Number(turno.fondo_ves) > 0
                          ? ` · incluye fondo Bs ${Number(turno.fondo_ves).toFixed(2)}`
                          : ""}
                      </p>
                    </div>

                    <div className="text-[12px] tabular-nums text-white/70">
                      <span className="text-white/40 sm:hidden">Esperado: </span>
                      {isVes
                        ? `Bs ${line.esperado.toFixed(2)}`
                        : formatPrice(line.esperado)}
                      {isVes && line.esperado_usd > 0 && (
                        <span className="ml-1 text-[11px] text-white/40">
                          (≈{formatPrice(line.esperado_usd)})
                        </span>
                      )}
                    </div>

                    <div>
                      <div className="relative flex items-center">
                        <span className="pointer-events-none absolute left-2.5 text-[12px] text-white/40">
                          {unit}
                        </span>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="0.00"
                          value={contadoStr[line.metodo]}
                          onChange={(e) =>
                            setContadoStr((prev) => ({ ...prev, [line.metodo]: e.target.value }))
                          }
                          className={`${inputClass} pl-8 text-right tabular-nums`}
                          aria-label={`Contado ${line.label}`}
                        />
                      </div>
                    </div>

                    <div className="text-right text-[12px] tabular-nums">
                      {contadoStr[line.metodo].trim() === "" && line.esperado > 0 ? (
                        <span className="text-white/35">Sin contar</span>
                      ) : Math.abs(diff) < 0.01 ? (
                        <span className="text-emerald-300/80">Cuadrado</span>
                      ) : (
                        <span className={diff > 0 ? "text-amber-300" : "text-red-300"}>
                          {diff > 0 ? "+" : "-"}
                          {isVes ? `Bs ${Math.abs(diff).toFixed(2)}` : formatPrice(Math.abs(diff))}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <label className="block">
            <span className="text-[11px] font-medium uppercase tracking-wider text-white/55">
              Observaciones de cierre (opcional)
            </span>
            <input
              type="text"
              maxLength={400}
              placeholder="Ej: Faltante de $1 por vuelto en efectivo / todo cuadrado"
              value={closeNotas}
              onChange={(e) => setCloseNotas(e.target.value)}
              className={`${inputClass} mt-1`}
            />
          </label>

          {/* Close confirmation */}
          <CajaMovimientosCard supabase={supabase} turnoId={turno.id} />

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-white/[0.08] pt-3">
            {!confirmClose ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmClose(true)}
                className={btnPrimary}
              >
                Cerrar turno y guardar arqueo
              </button>
            ) : (
              <>
                <span className="mr-auto text-[12px] text-amber-200">
                  ¿Confirmar cierre con diferencia de {diffLabel(liveDiffUsd)}? No se puede editar después.
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmClose(false)}
                  className={btnGhost}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void cerrarTurno()}
                  className={btnPrimary}
                >
                  {busy ? "Cerrando…" : "Sí, cerrar turno"}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* History */}
      <section className="space-y-2 pb-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-[14px] uppercase tracking-wide text-white/80">
            Cierres recientes
          </h3>
          <Badge tone="neutral">{historial.length}</Badge>
        </div>

        {historial.length === 0 ? (
          <EmptyState
            icon="bag"
            title="Sin cierres todavía"
            description="Cuando cierres tu primer turno de caja, el historial de arqueos aparece acá."
          />
        ) : (
          <ul className="divide-y divide-white/[0.06] border border-white/[0.08]">
            {historial.map((h) => {
              const diff = Number(h.diferencia_usd ?? 0);
              const open = expandedId === h.id;
              return (
                <li key={h.id} className="bg-white/[0.015]">
                  <button
                    type="button"
                    onClick={() => setExpandedId(open ? null : h.id)}
                    className="flex w-full flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-left transition-colors hover:bg-white/[0.03]"
                  >
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-white">
                        {fmtDateTime(h.abierto_at)} → {fmtDateTime(h.cerrado_at)}
                      </p>
                      <p className="text-[11px] text-white/45">
                        Abrió: {h.abierto_por_nombre || "—"} · Cerró: {h.cerrado_por_nombre || "—"}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] tabular-nums">
                      <span className="text-white/70">
                        Esp. {formatPrice(Number(h.total_esperado_usd ?? 0))}
                      </span>
                      <span className="font-medium text-white">
                        Cont. {formatPrice(Number(h.total_contado_usd ?? 0))}
                      </span>
                      <Badge tone={diffTone(diff)}>{diffLabel(diff)}</Badge>
                    </div>
                  </button>

                  {open && (
                    <div className="border-t border-white/[0.06] bg-black/30 px-3 py-2.5 text-[12px]">
                      <div className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
                        {CAJA_METODOS.map((m) => {
                          const esp = Number(h.esperado_json?.[m] ?? 0);
                          const cnt = Number(h.contado_json?.[m] ?? 0);
                          if (esp === 0 && cnt === 0) return null;
                          const unit = m === "efectivo_ves" ? "Bs " : "$";
                          return (
                            <div key={m} className="py-1">
                              <p className="text-[10px] uppercase tracking-wider text-white/40">
                                {CAJA_METODO_LABELS[m]}
                              </p>
                              <p className="tabular-nums text-white/80">
                                {unit}
                                {cnt.toFixed(2)}{" "}
                                <span className="text-white/40">/ {unit}{esp.toFixed(2)}</span>
                              </p>
                            </div>
                          );
                        })}
                      </div>
                      {h.notas && (
                        <p className="mt-2 border-t border-white/[0.06] pt-2 text-[11px] text-white/55">
                          Notas: {h.notas}
                        </p>
                      )}
                      <div className="mt-2 flex justify-end border-t border-white/[0.06] pt-2">
                        <button
                          type="button"
                          onClick={() =>
                            printArqueoTicket({
                              tipo: "Z",
                              brand,
                              abiertoAt: h.abierto_at,
                              cerradoAt: h.cerrado_at,
                              abiertoPor: h.abierto_por_nombre,
                              cerradoPor: h.cerrado_por_nombre,
                              fondoUsd: Number(h.fondo_usd || 0),
                              fondoVes: Number(h.fondo_ves || 0),
                              ventasUsd: Math.max(
                                0,
                                Math.round((Number(h.total_esperado_usd ?? 0) - Number(h.fondo_usd || 0)) * 100) / 100,
                              ),
                              totalEsperadoUsd: Number(h.total_esperado_usd ?? 0),
                              totalContadoUsd: Number(h.total_contado_usd ?? 0),
                              diferenciaUsd: diff,
                              tasaBcv: h.tasa_bcv ?? tasaBcv,
                              notas: h.notas,
                              lines: CAJA_METODOS.map((m) => ({
                                label: CAJA_METODO_LABELS[m],
                                moneda: (m === "efectivo_ves" ? "VES" : "USD") as "USD" | "VES",
                                esperado: Number(h.esperado_json?.[m] ?? 0),
                                contado: Number(h.contado_json?.[m] ?? 0),
                              })).filter((l) => l.esperado !== 0 || l.contado !== 0),
                            })
                          }
                          className="inline-flex h-8 items-center gap-1.5 border border-white/15 px-2.5 text-[11px] font-medium text-white/80 transition hover:border-[var(--color-orange)]/60 hover:text-white"
                        >
                          Reimprimir Cierre Z
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
