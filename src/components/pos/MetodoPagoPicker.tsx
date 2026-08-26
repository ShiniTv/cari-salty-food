import { useState } from "react";
import {
  METODO_PAGO_LABELS,
  METODOS_PAGO_PICKER,
  isMetodoEfectivo,
  type MetodoPago,
} from "../../lib/pos";

const ON = "bg-white/15 text-white";
const OFF = "border border-white/12 bg-white/[0.03] text-white/55 hover:text-white";

/**
 * Payment chips for the register and open tabs.
 *
 * Cash is one cell that splits in place into USD / Bs — no modal. Cashiers
 * hit this all day; a dialog would only slow the close-out.
 */
export function MetodoPagoPicker({
  value,
  onChange,
  disabled,
  ariaPrefix,
  size = "compact",
}: {
  value: MetodoPago | null;
  /** Fires for a concrete method. Expanding cash does not call this. */
  onChange: (metodo: MetodoPago) => void;
  disabled?: boolean;
  /** e.g. `Cobrar CARI-A3F2 con` so settle buttons stay unique for tests. */
  ariaPrefix?: string;
  size?: "compact" | "settle";
}) {
  const [cashOpen, setCashOpen] = useState(size === "settle");
  const showCash = cashOpen || isMetodoEfectivo(value);
  const btn =
    size === "settle"
      ? "min-h-12 text-[13px] font-medium transition active:scale-[0.97] disabled:opacity-40"
      : "min-h-9 text-[12px] font-medium transition active:scale-[0.97] disabled:opacity-40";

  const name = (label: string) => (ariaPrefix ? `${ariaPrefix} ${label}` : label);

  return (
    <div className="grid grid-cols-2 gap-1.5">
      {showCash ? (
        <>
          <p className="col-span-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/35">
            Efectivo
          </p>
          <button
            type="button"
            disabled={disabled}
            aria-pressed={value === "efectivo_usd"}
            aria-label={name(METODO_PAGO_LABELS.efectivo_usd)}
            onClick={() => onChange("efectivo_usd")}
            className={`${btn} ${value === "efectivo_usd" ? ON : OFF}`}
          >
            USD $
          </button>
          <button
            type="button"
            disabled={disabled}
            aria-pressed={value === "efectivo_ves"}
            aria-label={name(METODO_PAGO_LABELS.efectivo_ves)}
            onClick={() => onChange("efectivo_ves")}
            className={`${btn} ${value === "efectivo_ves" ? ON : OFF}`}
          >
            Bs
          </button>
        </>
      ) : (
        <button
          type="button"
          disabled={disabled}
          aria-pressed={false}
          aria-label={name(METODO_PAGO_LABELS.efectivo)}
          onClick={() => setCashOpen(true)}
          className={`${btn} ${OFF}`}
        >
          Efectivo
        </button>
      )}
      {METODOS_PAGO_PICKER.map((m) => (
        <button
          key={m}
          type="button"
          disabled={disabled}
          aria-pressed={value === m}
          aria-label={name(METODO_PAGO_LABELS[m])}
          onClick={() => {
            setCashOpen(false);
            onChange(m);
          }}
          className={`${btn} ${value === m ? ON : OFF}`}
        >
          {METODO_PAGO_LABELS[m]}
        </button>
      ))}
    </div>
  );
}
