import { useMemo, useState } from "react";
import { formatVes, resolveBsTotal } from "../../lib/money";
import { vueltoEfectivo } from "../../lib/pedidoCobro";
import { isMetodoEfectivo, labelMetodoPago, type MetodoPago } from "../../lib/pos";
import { MetodoPagoPicker } from "./MetodoPagoPicker";
import { usd } from "./types";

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
  onConfirm: (metodo: MetodoPago) => void;
  onCancel: () => void;
}) {
  const [metodo, setMetodo] = useState<MetodoPago | null>(null);
  const [recibido, setRecibido] = useState("");
  const bs = resolveBsTotal(totalUsd, tasa, totalBs);

  const vuelto = useMemo(() => {
    if (!metodo || !isMetodoEfectivo(metodo)) return null;
    const amount = Number(recibido.replace(",", "."));
    return vueltoEfectivo({ metodo, totalUsd, totalBs: bs, recibido: amount });
  }, [metodo, recibido, totalUsd, bs]);

  const cash = metodo ? isMetodoEfectivo(metodo) : false;
  const canConfirm = Boolean(metodo) && (!cash || (vuelto?.ok ?? false));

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
