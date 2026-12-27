import { formatPrice } from "../../data/menu";
import { formatVes, resolveBsTotal } from "../../lib/money";

/**
 * USD total plus the Bs figure the cashier reads to the customer (BCV of the day).
 */
export function StaffTotal({
  usdAmount,
  tasa,
  storedBs,
  usdClassName = "font-display text-xl leading-none text-[var(--color-orange)] tabular-nums",
  bsClassName = "mt-1 text-[13px] font-semibold tabular-nums text-white/85",
}: {
  usdAmount: number;
  tasa?: number | null;
  storedBs?: number | null;
  usdClassName?: string;
  bsClassName?: string;
}) {
  const bs = resolveBsTotal(usdAmount, tasa, storedBs);
  return (
    <div className="text-right">
      <p className={usdClassName}>{formatPrice(usdAmount)}</p>
      {bs != null && (
        <p className={bsClassName} title="Equivalente BCV del día">
          Bs {formatVes(bs)}
        </p>
      )}
    </div>
  );
}
