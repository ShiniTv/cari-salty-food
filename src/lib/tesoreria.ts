import { z } from "zod";

export const CUENTA_TIPOS = ["efectivo", "banco", "pago_movil", "zelle", "binance", "otro"] as const;
export type CuentaTipo = (typeof CUENTA_TIPOS)[number];

export const CUENTA_TIPO_LABELS: Record<CuentaTipo, string> = {
  efectivo: "Efectivo",
  banco: "Banco",
  pago_movil: "Pago Móvil",
  zelle: "Zelle",
  binance: "Binance USDT",
  otro: "Otro",
};

export const TESORERIA_MONEDAS = ["USD", "VES", "USDT"] as const;
export type TesoreriaMoneda = (typeof TESORERIA_MONEDAS)[number];

export const MOVIMIENTO_TIPOS = ["ingreso", "egreso", "transferencia", "comision", "ajuste"] as const;
export type MovimientoTipo = (typeof MOVIMIENTO_TIPOS)[number];

export const MOVIMIENTO_TIPO_LABELS: Record<MovimientoTipo, string> = {
  ingreso: "Ingreso",
  egreso: "Egreso",
  transferencia: "Transferencia interna",
  comision: "Comisión",
  ajuste: "Ajuste",
};

export interface TesoreriaCuentaRow {
  id: string;
  nombre: string;
  tipo: CuentaTipo;
  moneda: TesoreriaMoneda;
  saldo_inicial: number;
  titular: string | null;
  numero_cuenta: string | null;
  activa: boolean;
}

export interface TesoreriaMovimientoRow {
  id: string;
  cuenta_id: string;
  cuenta_destino_id: string | null;
  fecha: string;
  tipo: MovimientoTipo;
  monto: number;
  tasa: number | null;
  referencia: string | null;
  concepto: string;
  conciliado: boolean;
  conciliado_at: string | null;
  created_at: string;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Calcula el saldo actual de cada cuenta a partir de su saldo inicial y movimientos. */
export function computeSaldosPorCuenta(
  cuentas: readonly TesoreriaCuentaRow[],
  movimientos: readonly TesoreriaMovimientoRow[],
): Map<string, number> {
  const saldos = new Map<string, number>();
  for (const c of cuentas) {
    saldos.set(c.id, round2(Number(c.saldo_inicial || 0)));
  }

  for (const m of movimientos) {
    const monto = Number(m.monto || 0);
    if (!Number.isFinite(monto) || monto <= 0) continue;
    const prev = saldos.get(m.cuenta_id) ?? 0;

    if (m.tipo === "ingreso" || m.tipo === "ajuste") {
      saldos.set(m.cuenta_id, round2(prev + monto));
    } else if (m.tipo === "egreso" || m.tipo === "comision") {
      saldos.set(m.cuenta_id, round2(prev - monto));
    } else if (m.tipo === "transferencia") {
      saldos.set(m.cuenta_id, round2(prev - monto));
      if (m.cuenta_destino_id && saldos.has(m.cuenta_destino_id)) {
        const destPrev = saldos.get(m.cuenta_destino_id) ?? 0;
        const rate = m.tasa && m.tasa > 0 ? m.tasa : 1;
        saldos.set(m.cuenta_destino_id, round2(destPrev + monto * rate));
      }
    }
  }

  return saldos;
}

export const createCuentaSchema = z.object({
  nombre: z.string().trim().min(2, "Indicá el nombre de la cuenta.").max(100),
  tipo: z.enum(CUENTA_TIPOS),
  moneda: z.enum(TESORERIA_MONEDAS),
  saldo_inicial: z.number().min(-1_000_000_000).max(1_000_000_000).default(0),
  titular: z.string().trim().max(120).nullable().optional(),
  numero_cuenta: z.string().trim().max(60).nullable().optional(),
});

export const createMovimientoTesoreriaSchema = z
  .object({
    cuenta_id: z.uuid("Seleccioná una cuenta."),
    cuenta_destino_id: z.uuid().nullable().optional(),
    fecha: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida (YYYY-MM-DD)."),
    tipo: z.enum(MOVIMIENTO_TIPOS),
    monto: z.number().positive("El monto debe ser mayor a 0.").max(1_000_000_000),
    tasa: z.number().positive().max(1_000_000).nullable().optional(),
    referencia: z.string().trim().max(80).nullable().optional(),
    concepto: z.string().trim().min(2, "Indicá un concepto breve.").max(200),
  })
  .refine(
    (v) => v.tipo !== "transferencia" || (Boolean(v.cuenta_destino_id) && v.cuenta_destino_id !== v.cuenta_id),
    { message: "Para transferir elegí una cuenta destino distinta.", path: ["cuenta_destino_id"] },
  );

export const toggleConciliadoSchema = z.object({
  id: z.uuid("ID inválido."),
  conciliado: z.boolean(),
});
