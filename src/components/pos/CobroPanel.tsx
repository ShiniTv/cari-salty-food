import { useMemo, useState } from "react";
import { formatVes, resolveBsTotal } from "../../lib/money";
import { vueltoEfectivo } from "../../lib/pedidoCobro";
import { isMetodoEfectivo, labelMetodoPago, METODOS_PAGO, type MetodoPago } from "../../lib/pos";

export type PartePago = { metodo_pago: MetodoPago; monto_usd: number; referencia?: string };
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
  onConfirm: (metodo: MetodoPago, partes?: PartePago[]) => void;
  onCancel: () => void;
}) {
  const [metodo, setMetodo] = useState<MetodoPago | null>(null);
  const [recibido, setRecibido] = useState("");
  const [mixto, setMixto] = useState(false);
  const [partes, setPartes] = useState<{ metodo: MetodoPago; monto: string }[]>([
    { metodo: "efectivo_usd", monto: "" },
    { metodo: "pago_movil", monto: "" },
  ]);
  const partesNormalizadas = partes.map((p) => ({
    metodo_pago: p.metodo,
    monto_usd: Math.round(Number(p.monto.replace(",", ".")) * 100) / 100,
  }));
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
    return (
      <div className="space-y-2 border border-white/10 bg-black/25 p-2.5">
        <p className="text-[12px] text-white/70">Pago mixto · {usd(totalUsd)}</p>
        {partes.map((parte, index) => (
          <div key={index} className="grid grid-cols-2 gap-2">
            <select
              aria-label={`${ariaPrefix} método ${index + 1}`}
              value={parte.metodo}
              disabled={busy}
              onChange={(e) =>
                setPartes((prev) => prev.map((p, i) => (i === index ? { ...p, metodo: e.target.value as MetodoPago } : p)))
              }
              className="h-11 border border-white/15 bg-black/40 px-2 text-[13px] text-white"
            >
              {METODOS_PAGO.filter((m) => m !== "efectivo").map((m) => (
                <option key={m} value={m}>{labelMetodoPago(m)}</option>
              ))}
            </select>
            <input
              type="text"
              inputMode="decimal"
              aria-label={`${ariaPrefix} importe USD ${index + 1}`}
              placeholder="USD"
              value={parte.monto}
              disabled={busy}
              onChange={(e) =>
                setPartes((prev) => prev.map((p, i) => (i === index ? { ...p, monto: e.target.value } : p)))
              }
              className="h-11 border border-white/15 bg-black/40 px-3 text-base text-white"
            />
          </div>
        ))}
        <p className="text-[12px] text-white/60" role="status">
          Registrado {usd(sumaPartes)} · Restante {usd(Math.round((totalUsd - sumaPartes) * 100) / 100)}
        </p>
        <div className="flex gap-2">
          {partes.length < 8 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setPartes((prev) => [...prev, { metodo: "otro", monto: "" }])}
              className="min-h-10 text-[12px] text-white/60"
            >
              Agregar pago
            </button>
          )}
          {partes.length > 2 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setPartes((prev) => prev.slice(0, -1))}
              className="min-h-10 text-[12px] text-white/60"
            >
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
        <button type="button" disabled={busy} onClick={() => setMixto(false)} className="min-h-10 w-full text-[13px] text-white/40">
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
        <button
          type="button"
          disabled={busy}
          onClick={() => setMixto(true)}
          className="min-h-10 w-full border border-white/12 text-[13px] text-white/70 transition hover:text-white"
        >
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
