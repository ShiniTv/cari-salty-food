import { useMemo, useState } from "react";
import { formatVes, resolveBsTotal } from "../../lib/money";
import { vueltoEfectivo } from "../../lib/pedidoCobro";
import { isMetodoEfectivo, labelMetodoPago, METODOS_PAGO, type MetodoPago } from "../../lib/pos";

import { MenuSelect } from "../gm/MenuSelect";
import { CariIcon } from "../ui/CariIcon";
import { MetodoPagoPicker } from "./MetodoPagoPicker";
import { usd } from "./types";

export type PartePago = { metodo_pago: MetodoPago; monto_usd: number; referencia?: string };

const SPLIT_METHODS = METODOS_PAGO.filter((m) => m !== "efectivo").map((m) => ({ value: m as string, label: labelMetodoPago(m) }));
const splitField =
  "h-11 w-full min-w-0 rounded-none border border-white/15 bg-black/40 text-white transition focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] disabled:cursor-not-allowed disabled:opacity-40";
const splitAction =
  "inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 border border-white/12 bg-white/[0.03] px-2.5 text-[12px] font-medium text-white/75 transition hover:border-white/30 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] disabled:opacity-40";

/**
 * Method, then an explicit confirm. Cash asks for the amount received and
 * shows the change. The change is a cashier aid and is not stored.
 */
export function CobroPanel({
  totalUsd,
  totalBs,
  tasa,
  busy,
  ariaPrefix,
  confirmLabel = "Confirmar cobro",
  onConfirm,
  onCancel,
}: {
  totalUsd: number;
  totalBs: number | null;
  tasa: number | null;
  busy: boolean;
  ariaPrefix: string;
  confirmLabel?: string;
  onConfirm: (metodo: MetodoPago, partes?: PartePago[]) => void;
  onCancel: () => void;
}) {
  const [metodo, setMetodo] = useState<MetodoPago | null>(null);
  const [recibido, setRecibido] = useState("");
  const [personas, setPersonas] = useState(1);
  const [mixto, setMixto] = useState(false);
  const [partes, setPartes] = useState<{ metodo: MetodoPago; monto: string; referencia: string }[]>([
    { metodo: "efectivo_usd", monto: "", referencia: "" },
    { metodo: "pago_movil", monto: "", referencia: "" },
  ]);
  const partesNormalizadas: PartePago[] = partes.map((p) => {
    const ref = p.referencia.trim();
    return {
      metodo_pago: p.metodo,
      monto_usd: Math.round(Number(p.monto.replace(",", ".")) * 100) / 100,
      ...(ref ? { referencia: ref } : {}),
    };
  });
  const sumaPartes =
    Math.round(partesNormalizadas.reduce((sum, p) => sum + (Number.isFinite(p.monto_usd) ? p.monto_usd : 0), 0) * 100) / 100;
  const mixtoValido =
    partesNormalizadas.every((p) => Number.isFinite(p.monto_usd) && p.monto_usd > 0) &&
    Math.abs(sumaPartes - totalUsd) < 0.005;
  const bs = resolveBsTotal(totalUsd, tasa, totalBs);

  const vuelto = useMemo(() => {
    if (!metodo || !isMetodoEfectivo(metodo)) return null;
    const amount = Number(recibido.replace(",", "."));
    return vueltoEfectivo({ metodo, totalUsd, totalBs: bs, recibido: amount });
  }, [metodo, recibido, totalUsd, bs]);

  const cash = metodo ? isMetodoEfectivo(metodo) : false;
  const canConfirm = Boolean(metodo) && (!cash || (vuelto?.ok ?? false));

  if (mixto) {
    const restante = Math.round((totalUsd - sumaPartes) * 100) / 100;
    return (
      <div className="space-y-2 border border-white/10 bg-black/25 p-2.5">
        <p className="flex items-baseline justify-between gap-2 text-[12px] text-white/70">
          <span>Pago mixto</span>
          <span className="text-[13px] font-semibold tabular-nums text-white">{usd(totalUsd)}</span>
        </p>
        <div className="grid grid-cols-[minmax(0,1fr)_6.5rem] gap-2 text-[11px] uppercase tracking-[0.12em] text-white/50" aria-hidden="true">
          <span>Método</span>
          <span>USD</span>
        </div>
        {partes.map((parte, index) => (
          <div key={index} className="space-y-1">
            <div className="grid grid-cols-[minmax(0,1fr)_6.5rem] gap-2">
              <MenuSelect
                label={`${ariaPrefix} método ${index + 1}`}
                value={parte.metodo}
                disabled={busy}
                options={SPLIT_METHODS}
                onChange={(next) =>
                  setPartes((prev) => prev.map((p, i) => (i === index ? { ...p, metodo: next as MetodoPago } : p)))
                }
                buttonClassName={`${splitField} px-2.5 text-[13px] hover:border-white/30`}
              />
              <input
                type="text"
                inputMode="decimal"
                aria-label={`${ariaPrefix} importe USD ${index + 1}`}
                placeholder="0,00"
                value={parte.monto}
                disabled={busy}
                onChange={(e) =>
                  setPartes((prev) => prev.map((p, i) => (i === index ? { ...p, monto: e.target.value } : p)))
                }
                className={`${splitField} px-2.5 text-base tabular-nums placeholder:text-white/40`}
              />
            </div>
            {!isMetodoEfectivo(parte.metodo) && (
              <input
                type="text"
                maxLength={64}
                aria-label={`${ariaPrefix} referencia ${index + 1}`}
                placeholder="Referencia (opcional)"
                value={parte.referencia}
                disabled={busy}
                onChange={(e) =>
                  setPartes((prev) => prev.map((p, i) => (i === index ? { ...p, referencia: e.target.value } : p)))
                }
                className={`${splitField} h-9 px-2.5 text-[12px] placeholder:text-white/35`}
              />
            )}
          </div>
        ))}
        <p className="flex flex-wrap justify-between gap-x-3 gap-y-0.5 border-y border-white/10 py-2 text-[12px] tabular-nums text-white/65" role="status">
          <span>Registrado {usd(sumaPartes)}</span>
          <span className={`font-semibold ${mixtoValido ? "text-emerald-200" : restante < 0 ? "text-red-300" : "text-white"}`}>
            {restante < 0 ? `Sobrante ${usd(Math.abs(restante))}` : `Restante ${usd(restante)}`}
          </span>
        </p>
        <div className="flex flex-wrap gap-2">
          {partes.length < 8 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setPartes((prev) => [...prev, { metodo: "otro", monto: "", referencia: "" }])}
              className={splitAction}
            >
              <CariIcon name="plus" size={14} />
              Agregar pago
            </button>
          )}
          {partes.length > 2 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setPartes((prev) => prev.slice(0, -1))}
              className={splitAction}
            >
              <CariIcon name="minus" size={14} />
              Quitar último
            </button>
          )}
        </div>
        <button
          type="button"
          disabled={busy || !mixtoValido}
          onClick={() => onConfirm("otro", partesNormalizadas)}
          className="flex min-h-11 w-full items-center justify-center bg-[var(--color-orange)] text-[14px] font-bold text-black transition hover:bg-[var(--color-orange-soft)] disabled:opacity-40"
        >
          {confirmLabel}
        </button>
        <button type="button" disabled={busy} onClick={() => setMixto(false)} className="min-h-10 w-full text-[13px] text-white/55 transition hover:text-white disabled:opacity-40">
          Usar un solo método
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <MetodoPagoPicker
        value={metodo}
        size="settle"
        disabled={busy}
        ariaPrefix={ariaPrefix}
        onChange={(next) => {
          setMetodo(next);
          setRecibido("");
        }}
      />

      {metodo && (
        <div className="space-y-2 border border-white/10 bg-black/25 p-2.5">
          <p className="text-[12px] text-white/70">
            {labelMetodoPago(metodo)} · {usd(totalUsd)}
            {bs != null ? ` · Bs ${formatVes(bs)}` : ""}
          </p>

          {cash && (
            <label className="block">
              <span className="text-[11px] uppercase tracking-[0.12em] text-white/50">
                Monto recibido {metodo === "efectivo_ves" ? "en Bs" : "en USD"}
              </span>
              <input
                type="text"
                inputMode="decimal"
                value={recibido}
                onChange={(e) => setRecibido(e.target.value)}
                aria-label={`${ariaPrefix} monto recibido`}
                className="mt-1 h-11 w-full border border-white/15 bg-black/40 px-3 text-base text-white focus:border-[var(--color-orange)]/60 focus:outline-none"
              />
            </label>
          )}

          {cash && vuelto && !vuelto.ok && recibido.trim() !== "" && (
            <p className="text-[12px] text-amber-200" role="alert">
              {vuelto.error}
            </p>
          )}
          {cash && vuelto?.ok && vuelto.moneda && (
            <p className="text-[13px] font-semibold text-emerald-200">
              Vuelto{" "}
              {vuelto.moneda === "VES" ? `Bs ${formatVes(vuelto.vuelto)}` : usd(vuelto.vuelto)}
            </p>
          )}
          {cash && metodo === "efectivo_ves" && bs == null && (
            <p className="text-[12px] text-white/50">Sin tasa BCV: el vuelto en bolívares no se puede calcular.</p>
          )}
          {cash && metodo !== "efectivo_ves" && tasa == null && (
            <p className="text-[12px] text-white/50">Sin tasa BCV: el vuelto se muestra en dólares.</p>
          )}

          <button
            type="button"
            disabled={busy || !canConfirm}
            onClick={() => metodo && onConfirm(metodo)}
            className="flex min-h-11 w-full items-center justify-center bg-[var(--color-orange)] text-[14px] font-bold text-black transition hover:bg-[var(--color-orange-soft)] disabled:opacity-40"
          >
            {confirmLabel}
          </button>
        </div>
      )}

      {totalUsd > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border border-white/10 bg-white/[0.02] px-2.5 py-2 text-[12px]">
          <label className="flex items-center gap-2 text-white/65">
            <span>Dividir entre</span>
            <select
              aria-label="Dividir cuenta entre personas"
              value={personas}
              onChange={(e) => setPersonas(Number(e.target.value))}
              className="h-7 border border-white/15 bg-black/50 px-1.5 text-[12px] text-white"
            >
              {[1, 2, 3, 4, 5, 6, 8, 10, 12].map((n) => (
                <option key={n} value={n}>
                  {n} {n === 1 ? "persona" : "personas"}
                </option>
              ))}
            </select>
          </label>
          {personas > 1 && (
            <span className="font-semibold tabular-nums text-[var(--color-orange)]">
              {usd(totalUsd / personas)} c/u
              {bs != null ? ` · Bs ${formatVes(bs / personas)}` : ""}
            </span>
          )}
        </div>
      )}

      {totalUsd > 0 && (
        <button
          type="button"
          disabled={busy}
          onClick={() => setMixto(true)}
          className="flex min-h-10 w-full items-center justify-center gap-1.5 border border-white/12 bg-white/[0.03] px-2.5 text-[12px] font-medium text-white/75 transition hover:border-white/30 hover:text-white disabled:opacity-40"
        >
          <CariIcon name="plus" size={14} className="shrink-0" />
          Dividir en varios métodos de pago
        </button>
      )}

      <button
        type="button"
        onClick={onCancel}
        className="min-h-10 w-full text-[13px] text-white/40 transition hover:text-white"
      >
        Cancelar
      </button>
    </div>
  );
}
