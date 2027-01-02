export const METODOS_DIVISA_IGTF = new Set([
  "efectivo_usd",
  "zelle",
  "binance",
  "usdt",
]);

export function esMetodoDivisa(metodo: string | null | undefined): boolean {
  if (!metodo) return false;
  return METODOS_DIVISA_IGTF.has(metodo.trim().toLowerCase());
}

export interface FiscalInput {
  /** Total base del pedido en USD antes de IGTF. */
  totalUsd: number;
  /** Alícuota IVA en porcentaje (ej. 16). Si es 0, todo el monto es exento. */
  ivaPct?: number;
  /** Alícuota IGTF en porcentaje (ej. 3). Solo aplica cuando `aplicaIgtf` es true. */
  igtfPct?: number;
  /** Indica si el pago es en divisas (efectivo USD, Zelle, Binance/USDT). */
  aplicaIgtf?: boolean;
  /** Monto efectivamente pagado en divisas (USD). Si se omite y `aplicaIgtf` es true, usa el total con IVA. */
  montoDivisaUsd?: number;
  /** Si true, `totalUsd` ya incluye IVA y se desglosa hacia atrás. */
  ivaIncluido?: boolean;
}

export interface FiscalBreakdown {
  exento_usd: number;
  base_imponible_usd: number;
  iva_pct: number;
  iva_usd: number;
  igtf_pct: number;
  igtf_usd: number;
  total_con_impuestos_usd: number;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function computeFiscalBreakdown(input: FiscalInput): FiscalBreakdown {
  const total = Math.max(0, Number.isFinite(input.totalUsd) ? input.totalUsd : 0);
  const ivaPct = Math.max(0, Math.min(100, Number.isFinite(input.ivaPct) ? Number(input.ivaPct) : 0));
  const igtfPct = input.aplicaIgtf
    ? Math.max(0, Math.min(100, Number.isFinite(input.igtfPct) ? Number(input.igtfPct) : 0))
    : 0;
  const ivaIncluido = input.ivaIncluido !== false;

  let exento = 0;
  let base = 0;
  let iva = 0;

  if (ivaPct <= 0) {
    exento = round2(total);
  } else if (ivaIncluido) {
    base = round2(total / (1 + ivaPct / 100));
    iva = round2(total - base);
  } else {
    base = round2(total);
    iva = round2(base * (ivaPct / 100));
  }

  const subtotalConIva = round2(exento + base + iva);
  const igtfBase =
    input.montoDivisaUsd !== undefined && Number.isFinite(input.montoDivisaUsd)
      ? Math.min(subtotalConIva, Math.max(0, round2(input.montoDivisaUsd)))
      : subtotalConIva;
  const igtf = igtfPct > 0 ? round2(igtfBase * (igtfPct / 100)) : 0;

  return {
    exento_usd: exento,
    base_imponible_usd: base,
    iva_pct: ivaPct,
    iva_usd: iva,
    igtf_pct: igtfPct,
    igtf_usd: igtf,
    total_con_impuestos_usd: round2(subtotalConIva + igtf),
  };
}
