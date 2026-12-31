import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";

export type TeamMember = { name: string | null; role: string | null };

/** Best-effort lookup of staff names and roles for display. Falls back to an empty map. */
export function useTeamDirectory(supabase: SupabaseClient<Database>): Record<string, TeamMember> {
  const [team, setTeam] = useState<Record<string, TeamMember>>({});
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const { data, error } = await supabase.from("profiles").select("user_id, display_name, role").limit(500);
        if (cancelled || error || !data) return;
        setTeam(
          Object.fromEntries(
            data.filter((p) => p.user_id).map((p) => [p.user_id, { name: p.display_name ?? null, role: p.role ?? null }]),
          ),
        );
      } catch {
        /* Names and roles are optional context. */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [supabase]);
  return team;
}
