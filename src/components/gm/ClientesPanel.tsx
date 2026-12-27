import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { ClienteFicha } from "../staff/ClienteFicha";

export function ClientesPanel({
  supabase,
  onOpenPedido,
}: {
  supabase: SupabaseClient<Database>;
  onOpenPedido?: (codigo: string) => void;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <ClienteFicha supabase={supabase} layout="split" onOpenPedido={onOpenPedido} />
    </div>
  );
}
