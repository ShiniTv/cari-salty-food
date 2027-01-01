import { useCallback, useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { PanelSection as Section } from "./PanelKit";
import { Badge, IconButton, Spinner } from "./ui";
import { CariIcon } from "../ui/CariIcon";

type HealthCheck = {
  key: string;
  label: string;
  ok: boolean;
  optional?: boolean;
  detail: string;
};

export function InstalacionSaludCard({ supabase }: { supabase: SupabaseClient<Database> }) {
  const [checks, setChecks] = useState<HealthCheck[]>([]);
  const [allOk, setAllOk] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return;
      const res = await fetch("/api/gm/instalacion-salud", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        checks?: HealthCheck[];
        allRequiredOk?: boolean;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok || !Array.isArray(json.checks)) {
        setError(json?.error || "No pudimos verificar el estado del entorno.");
        return;
      }
      setChecks(json.checks);
      setAllOk(Boolean(json.allRequiredOk));
    } catch {
      setError("Sin conexión al verificar el entorno.");
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Section
      title="Salud del entorno (post-deploy)"
      hint="Verificá que las variables obligatorias de Vercel y la tasa BCV estén listas. Nunca expone secretos."
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        {allOk == null ? (
          <Badge tone="neutral">Verificando…</Badge>
        ) : (
          <Badge tone={allOk ? "green" : "orange"}>
            {allOk ? "Entorno listo" : "Faltan configuraciones"}
          </Badge>
        )}
        <IconButton label="Verificar entorno" disabled={loading} onClick={() => void load()}>
          {loading ? <Spinner /> : <CariIcon name="refresh" size={14} />}
        </IconButton>
      </div>

      {error ? (
        <p role="alert" className="text-[12px] text-red-200">
          {error}
        </p>
      ) : (
        <ul className="divide-y divide-white/[0.06] border border-white/[0.08]">
          {checks.map((check) => (
            <li key={check.key} className="flex items-start justify-between gap-3 px-3 py-2">
              <div className="min-w-0">
                <p className="text-[12px] font-medium text-white">{check.label}</p>
                <p className="text-[11px] leading-snug text-white/50">{check.detail}</p>
              </div>
              <Badge tone={check.ok ? "green" : check.optional ? "neutral" : "orange"}>
                {check.ok ? "OK" : check.optional ? "Opcional" : "Falta"}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
