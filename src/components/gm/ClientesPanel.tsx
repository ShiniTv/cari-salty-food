import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { ClienteFicha } from "../staff/ClienteFicha";

export function ClientesPanel({ supabase }: { supabase: SupabaseClient<Database> }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto py-3 md:pr-3">
      <ClienteFicha supabase={supabase} />
    </div>
  );
}
