import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./supabase/client";

export function periodoKeyFromDate(fecha: string): string | null {
  const m = String(fecha || "").trim().match(/^(\d{4})-(0[1-9]|1[0-2])-\d{2}$/);
  return m ? `${m[1]}-${m[2]}` : null;
}

export async function checkPeriodoAbierto(
  supabase: SupabaseClient<Database>,
  fecha: string,
): Promise<{ ok: true } | { ok: false; status: 409; error: string }> {
  const periodo = periodoKeyFromDate(fecha);
  if (!periodo) return { ok: true };

  const db = supabase as any;
  const { data, error } = await db
    .from("periodos_contables")
    .select("estado")
    .eq("periodo", periodo)
    .maybeSingle();

  // If table doesn't exist yet or row isn't created, period is considered open.
  if (error || !data) return { ok: true };
  if (data.estado === "cerrado") {
    return {
      ok: false,
      status: 409,
      error: `El período contable ${periodo} está cerrado. Reabrilo desde Contabilidad → Cierres para modificarlo.`,
    };
  }
  return { ok: true };
}
