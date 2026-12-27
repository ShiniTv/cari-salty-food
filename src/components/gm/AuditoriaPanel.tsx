import { useCallback, useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import type { CursorReporte } from "../../lib/reportes";
import { Card, Spinner } from "./ui";

type Registro = {
  id: string;
  tabla: string;
  registro_id: string | null;
  accion: string;
  usuario_id: string | null;
  usuario: string | null;
  actor_tipo: string;
  cambios: Record<string, { antes: unknown; despues: unknown }>;
  created_at: string;
};

const TABLAS: Record<string, string> = {
  pedidos: "Pedidos",
  items: "Productos",
  pagos: "Pagos",
  stock_movimientos: "Inventario",
  caja_turnos: "Caja",
  profiles: "Equipo",
  cupones: "Cupones",
  promotions: "Promociones",
};

const ACCIONES: Record<string, string> = {
  insert: "Creación",
  update: "Modificación",
  delete: "Eliminación",
};

function valor(v: unknown): string {
  if (v === null || v === undefined) return "—";
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

const control =
  "h-9 border border-white/15 bg-black/40 px-2 text-[12px] text-white disabled:opacity-40";

export function AuditoriaPanel({ supabase }: { supabase: SupabaseClient<Database> }) {
  const [tabla, setTabla] = useState("");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [cursors, setCursors] = useState<(CursorReporte | null)[]>([null]);
  const [registros, setRegistros] = useState<Registro[]>([]);
  const [next, setNext] = useState<CursorReporte | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  const reset = useCallback(() => setCursors([null]), []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token) throw new Error("Sesión expirada. Recargá el panel.");
        const qs = new URLSearchParams();
        if (tabla) qs.set("tabla", tabla);
        if (desde) qs.set("desde", desde);
        if (hasta) qs.set("hasta", hasta);
        const cursor = cursors[cursors.length - 1];
        if (cursor) qs.set("cursor", JSON.stringify(cursor));
        const res = await fetch(`/api/gm/auditoria?${qs.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          registros?: Registro[];
          next?: CursorReporte | null;
          error?: string;
        } | null;
        if (!res.ok || !json?.ok) throw new Error(json?.error || "No pudimos cargar la auditoría");
        if (cancelled) return;
        setRegistros(json.registros ?? []);
        setNext(json.next ?? null);
      } catch (err) {
        if (cancelled) return;
        setRegistros([]);
        setNext(null);
        setError(err instanceof Error ? err.message : "No pudimos cargar la auditoría");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [supabase, tabla, desde, hasta, cursors, reload]);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col gap-3 overflow-hidden text-white">
      <header className="flex shrink-0 flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="font-display text-lg uppercase tracking-tight">Auditoría</h2>
          <p className="text-[12px] text-white/55">Cambios registrados en pedidos, pagos, inventario y configuración.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Tipo de registro"
            className={control}
            value={tabla}
            onChange={(e) => {
              setTabla(e.target.value);
              reset();
            }}
          >
            <option value="">Todos los registros</option>
            {Object.entries(TABLAS).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
          <input
            type="date"
            aria-label="Desde"
            className={control}
            value={desde}
            onChange={(e) => {
              setDesde(e.target.value);
              reset();
            }}
          />
          <input
            type="date"
            aria-label="Hasta"
            className={control}
            value={hasta}
            onChange={(e) => {
              setHasta(e.target.value);
              reset();
            }}
          />
          <button
            type="button"
            className={control}
            disabled={loading}
            onClick={() => {
              reset();
              setReload((n) => n + 1);
            }}
          >
            Recargar
          </button>
        </div>
      </header>

      {error && (
        <div role="alert" className="border border-red-400/35 bg-red-500/10 px-3 py-2 text-[12px] text-red-200">
          {error}
        </div>
      )}

      <Card className="min-h-0 flex-1 overflow-auto">
        {loading ? (
          <div className="flex items-center justify-center p-8">
            <Spinner />
          </div>
        ) : registros.length === 0 ? (
          <p className="p-8 text-center text-[13px] text-white/55">
            {error ? "No se pudo mostrar el registro." : "No hay cambios registrados con estos filtros."}
          </p>
        ) : (
          <ul className="divide-y divide-white/10">
            {registros.map((r) => (
              <li key={r.id}>
                <details className="px-3 py-2.5 text-[12px]">
                  <summary className="cursor-pointer">
                    <span className="inline-flex flex-wrap gap-x-3 gap-y-1 align-middle">
                      <span className="tabular-nums text-white/55">
                        {new Intl.DateTimeFormat("es-VE", {
                          timeZone: "America/Caracas",
                          dateStyle: "short",
                          timeStyle: "medium",
                        }).format(new Date(r.created_at))}
                      </span>
                      <span className="font-semibold">{TABLAS[r.tabla] || r.tabla}</span>
                      <span>{ACCIONES[r.accion] || r.accion}</span>
                      <span className="text-white/65">{r.usuario || r.usuario_id || r.actor_tipo}</span>
                      <span className="text-white/45">{Object.keys(r.cambios ?? {}).join(", ")}</span>
                    </span>
                  </summary>
                  <div className="mt-2 overflow-x-auto">
                    <p className="mb-1 break-all text-[11px] text-white/45">Registro: {r.registro_id || "—"}</p>
                    <table className="w-full text-left">
                      <thead className="text-white/55">
                        <tr>
                          <th className="py-1 pr-3 font-medium">Campo</th>
                          <th className="py-1 pr-3 font-medium">Antes</th>
                          <th className="py-1 font-medium">Después</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(r.cambios ?? {}).map(([campo, cambio]) => (
                          <tr key={campo} className="border-t border-white/10 align-top">
                            <td className="py-1 pr-3 text-white/80">{campo}</td>
                            <td className="max-w-xs break-all py-1 pr-3 text-white/60">{valor(cambio?.antes)}</td>
                            <td className="max-w-xs break-all py-1 text-white/85">{valor(cambio?.despues)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <footer className="flex shrink-0 items-center justify-end gap-2 text-[12px]">
        <button
          type="button"
          className={control}
          disabled={loading || cursors.length <= 1}
          onClick={() => setCursors((c) => c.slice(0, -1))}
        >
          Anterior
        </button>
        <span className="text-white/55">Página {cursors.length}</span>
        <button
          type="button"
          className={control}
          disabled={loading || !next}
          onClick={() => {
            if (next) setCursors((c) => [...c, next]);
          }}
        >
          Siguiente
        </button>
      </footer>
    </div>
  );
}
