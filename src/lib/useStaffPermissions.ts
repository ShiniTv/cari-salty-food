import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./supabase/database.types";

/**
 * Loads the current staff user's effective permissions from `GET /api/staff/permisos`.
 * Returns `null` while loading or if the lookup fails so the UI doesn't break;
 * server API routes always enforce permissions independently.
 */
export function useStaffPermissions(supabase: SupabaseClient<Database>): Set<string> | null {
  const [permisos, setPermisos] = useState<Set<string> | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token) return;
        const res = await fetch("/api/staff/permisos", {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const body = (await res.json()) as { ok?: boolean; permisos?: unknown };
        if (!active || !body.ok || !Array.isArray(body.permisos)) return;
        setPermisos(new Set(body.permisos.filter((p): p is string => typeof p === "string")));
      } catch {
        // Non-blocking: server API enforces permissions regardless of UI state.
      }
    })();
    return () => {
      active = false;
    };
  }, [supabase]);

  return permisos;
}
