import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./supabase/database.types";
import { logError } from "./observability";

/**
 * Triggers idempotent recipe ingredient deduction for a paid order.
 * Fails softly if migration 54.0 has not been applied yet so payments are never blocked.
 */
export async function descontarRecetaPedidoSafe(
  supabase: SupabaseClient<Database>,
  pedidoId: string,
): Promise<void> {
  try {
    const db = supabase as any;
    const { error } = await db.rpc("descontar_receta_pedido", { p_pedido_id: pedidoId });
    if (error) {
      if (error.code === "PGRST202" || /descontar_receta_pedido/i.test(error.message ?? "")) {
        return;
      }
      logError("recetas.descontar", error, { pedido_id: pedidoId });
    }
  } catch (err) {
    logError("recetas.descontar.exception", err, { pedido_id: pedidoId });
  }
}
