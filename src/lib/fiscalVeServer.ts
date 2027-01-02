import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./supabase/database.types";
import { computeFiscalBreakdown, esMetodoDivisa } from "./fiscalVe";
import { logError } from "./observability";

export interface FiscalConfig {
  ivaPct: number;
  igtfPct: number;
}

export async function loadFiscalConfig(supabase: SupabaseClient<Database>): Promise<FiscalConfig> {
  try {
    const { data } = await supabase
      .from("site_content")
      .select("field_key, value_text")
      .eq("section_key", "brand")
      .in("field_key", ["iva_pct", "igtf_pct"]);
    const map = new Map((data ?? []).map((r) => [r.field_key, r.value_text]));
    const ivaRaw = Number(map.get("iva_pct"));
    const igtfRaw = Number(map.get("igtf_pct"));
    const ivaPct = Number.isFinite(ivaRaw) && ivaRaw > 0 && ivaRaw <= 30 ? Math.round(ivaRaw * 100) / 100 : 0;
    const igtfPct = Number.isFinite(igtfRaw) && igtfRaw > 0 && igtfRaw <= 10 ? Math.round(igtfRaw * 100) / 100 : 0;
    return { ivaPct, igtfPct };
  } catch {
    return { ivaPct: 0, igtfPct: 0 };
  }
}

/**
 * Persists the VE fiscal snapshot (exento, base imponible, IVA, IGTF) on a paid order.
 * Fails softly so historical columns never block an active checkout/payment.
 */
export async function guardarFiscalPedidoSafe(
  supabase: SupabaseClient<Database>,
  params: {
    pedidoId: string;
    totalUsd: number;
    metodoPago: string;
    partes?: { metodo_pago: string; monto_usd: number }[];
    config: FiscalConfig;
  },
): Promise<void> {
  try {
    const hasPartes = Boolean(params.partes && params.partes.length > 0);
    const montoDivisaUsd = hasPartes
      ? params.partes!.reduce(
          (sum, p) => sum + (esMetodoDivisa(p.metodo_pago) && p.monto_usd > 0 ? p.monto_usd : 0),
          0,
        )
      : undefined;
    const aplicaIgtf = hasPartes
      ? (montoDivisaUsd ?? 0) > 0
      : esMetodoDivisa(params.metodoPago);

    const fiscal = computeFiscalBreakdown({
      totalUsd: params.totalUsd,
      ivaPct: params.config.ivaPct,
      igtfPct: params.config.igtfPct,
      aplicaIgtf,
      montoDivisaUsd,
      ivaIncluido: true,
    });

    const db = supabase as any;
    const { error } = await db
      .from("pedidos")
      .update({
        fiscal_exento_usd: fiscal.exento_usd,
        fiscal_base_imponible_usd: fiscal.base_imponible_usd,
        fiscal_iva_pct: fiscal.iva_pct,
        fiscal_iva_usd: fiscal.iva_usd,
        fiscal_igtf_pct: fiscal.igtf_pct,
        fiscal_igtf_usd: fiscal.igtf_usd,
      })
      .eq("id", params.pedidoId);

    if (error && !/fiscal_/i.test(error.message ?? "")) {
      logError("fiscal.guardar", error, { pedido_id: params.pedidoId });
    }
  } catch (err) {
    logError("fiscal.guardar.exception", err, { pedido_id: params.pedidoId });
  }
}
