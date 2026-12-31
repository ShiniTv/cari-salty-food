import { useCallback, useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import type { CursorReporte } from "../../lib/reportes";
import { MenuSelect } from "./MenuSelect";
import {
  actionLabel,
  actorLabel,
  fieldLabel,
  formatDateTime,
  formatValue,
  isRecord,
  isUuid,
  namedId,
  recordLabel,
  roleLabel,
  shortId,
  tableLabel,
  type ValueContext,
} from "./panelLabels";
import { Disclosure, Notice, ValueView, panelField, secondaryBtn } from "./PanelKit";
import { Badge, EmptyState } from "./ui";
import { useTeamDirectory, type TeamMember } from "./useTeamDirectory";
import { CariIcon } from "../ui/CariIcon";
import { SkeletonBlock } from "../ui/Skeletons";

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

/** Tables accepted as filters by GET /api/gm/auditoria. */
const FILTROS = [
  { value: "", label: "Todos los registros" },
  ...["pedidos", "items", "pagos", "stock_movimientos", "caja_turnos", "profiles", "cupones", "promotions"].map(
    (id) => ({ value: id, label: tableLabel(id) }),
  ),
];

const TONOS: Record<string, "neutral" | "orange" | "green" | "red" | "blue"> = {
  insert: "green",
  update: "blue",
  delete: "red",
  publicar: "green",
  retirar: "red",
  limpieza_selectiva: "red",
  configurar: "blue",
};

type Cambio = { campo: string; diff: boolean; antes: unknown; despues: unknown };

/** Installation events store plain values instead of before/after pairs. */
function cambiosDe(r: Registro): Cambio[] {
  return Object.entries((r.cambios ?? {}) as Record<string, unknown>).map(([campo, c]) =>
    isRecord(c) && ("antes" in c || "despues" in c)
      ? { campo, diff: true, antes: c.antes, despues: c.despues }
      : { campo, diff: false, antes: null, despues: c },
  );
}

function actorDe(r: Registro, team: Record<string, TeamMember>): { name: string; role: string | null } {
  const member = r.usuario_id ? team[r.usuario_id] : undefined;
  const role = member?.role ? roleLabel(member.role) : null;
  const name = r.usuario?.trim() || member?.name?.trim();
  if (name) return { name, role: role ?? actorLabel(r.actor_tipo) };
  return { name: role ?? actorLabel(r.actor_tipo), role: null };
}

function titular(r: Registro, cambios: Cambio[], names: Record<string, string>): string | null {
  const direct = r.registro_id ? namedId(r.registro_id, names) : undefined;
  if (direct) return direct;
  for (const key of ["codigo", "titulo", "nombre", "pedido_id", "item_id"]) {
    const c = cambios.find((x) => x.campo === key);
    const v = c?.despues ?? c?.antes;
    if (typeof v === "string" && v) return key.endsWith("_id") ? (namedId(v, names) ?? null) : v;
  }
  return null;
}

function resumen(c: Cambio, before: ValueContext, after: ValueContext): string {
  const label = fieldLabel(c.campo);
  const simple = (v: unknown) => (typeof v !== "object" || v === null) && !c.campo.endsWith("_id");
  if (!simple(c.antes) || !simple(c.despues)) return label;
  const next = formatValue(c.campo, c.despues ?? c.antes, c.despues == null ? before : after);
  if (c.diff && c.antes != null && c.despues != null) {
    return `${label}: ${formatValue(c.campo, c.antes, before)} → ${next}`;
  }
  return `${label}: ${next}`;
}

const PRIORIDAD = ["estado", "role", "precio", "monto_usd", "delta", "total_estimado", "stock", "disponible", "valor", "descuento_pct", "activo"];
const prioridad = (campo: string) => {
  const i = PRIORIDAD.indexOf(campo);
  return i < 0 ? (campo.endsWith("_id") ? 100 : 50) : i;
};

function AuditEntry({ r, team, names }: { r: Registro; team: Record<string, TeamMember>; names: Record<string, string> }) {
  const cambios = cambiosDe(r);
  const side = (k: "antes" | "despues"): ValueContext => ({
    table: r.tabla,
    names,
    siblings: Object.fromEntries(cambios.map((c) => [c.campo, k === "antes" ? (c.antes ?? c.despues) : (c.despues ?? c.antes)])),
  });
  const before = side("antes");
  const after = side("despues");
  const actor = actorDe(r, team);
  const subject = titular(r, cambios, names);
  const preview = cambios
    .filter((c) => !(["codigo", "titulo", "nombre"].includes(c.campo) && r.accion !== "update"))
    .sort((a, b) => prioridad(a.campo) - prioridad(b.campo));
  const shown = preview.slice(0, 2);
  const compare = cambios.some((c) => c.diff) && r.accion !== "insert" && r.accion !== "delete";
  const removed = r.accion === "delete";
  const cols = compare ? "sm:grid-cols-[11rem_minmax(0,1fr)_minmax(0,1fr)]" : "sm:grid-cols-[11rem_minmax(0,1fr)]";

  return (
    <li>
      <Disclosure
        className="border border-white/10 bg-[var(--color-panel)]"
        summaryClassName="px-3.5 py-2.5"
        bodyClassName="border-t border-white/10 bg-[var(--color-bg)]/30 px-3.5 py-2.5"
        summary={
          <span className="grid gap-1 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-x-4">
            <span className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="text-[13px] font-semibold text-white">
                {recordLabel(r.tabla)}
                {subject ? ` · ${subject}` : ""}
              </span>
              <Badge tone={TONOS[r.accion] ?? "orange"}>{actionLabel(r.accion)}</Badge>
            </span>
            <span className="text-[11px] tabular-nums text-white/55 sm:col-start-2 sm:row-start-1 sm:text-right">
              {formatDateTime(r.created_at, true)}
            </span>
            {shown.length > 0 && (
              <span className="block truncate text-[12px] text-white/65">
                {shown.map((c) => resumen(c, before, after)).join("  ·  ")}
                {preview.length > shown.length ? `  ·  +${preview.length - shown.length}` : ""}
              </span>
            )}
            <span className="truncate text-[12px] text-white/55 sm:col-start-2 sm:max-w-56 sm:text-right">
              <span className="text-white/80">{actor.name}</span>
              {actor.role ? ` · ${actor.role}` : ""}
            </span>
          </span>
        }
      >
        {cambios.length === 0 ? (
          <p className="py-1 text-[12px] text-white/55">Sin campos modificados.</p>
        ) : (
          <div className="text-[12px] leading-relaxed">
            <div className={`hidden gap-4 pb-1.5 text-[11px] uppercase tracking-wider text-white/50 sm:grid ${cols}`}>
              <span>Campo</span>
              {compare ? (
                <>
                  <span>Antes</span>
                  <span>Después</span>
                </>
              ) : (
                <span>{removed ? "Valor eliminado" : "Valor"}</span>
              )}
            </div>
            <dl className="divide-y divide-white/[0.06] sm:border-t sm:border-white/10">
              {cambios.map((c) => (
                <div key={c.campo} className={`grid grid-cols-2 gap-x-4 gap-y-1 py-2 ${cols}`}>
                  <dt className="col-span-2 font-medium text-white/75 sm:col-span-1 sm:font-normal sm:text-white/60">
                    {fieldLabel(c.campo)}
                  </dt>
                  {compare && (
                    <dd className="min-w-0 break-words tabular-nums text-white/60">
                      <span className="block text-[10px] uppercase tracking-wider text-white/45 sm:hidden">Antes</span>
                      <ValueView field={c.campo} value={c.antes} ctx={before} />
                    </dd>
                  )}
                  <dd className={`min-w-0 break-words tabular-nums text-white ${compare ? "" : "col-span-2 sm:col-span-1"}`}>
                    {compare && <span className="block text-[10px] uppercase tracking-wider text-white/45 sm:hidden">Después</span>}
                    {removed && c.diff ? (
                      <ValueView field={c.campo} value={c.antes} ctx={before} />
                    ) : (
                      <ValueView field={c.campo} value={c.despues} ctx={after} />
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        {(r.registro_id || (r.usuario_id && !r.usuario && !team[r.usuario_id])) && (
          <p className="mt-1 flex flex-wrap gap-x-4 border-t border-white/[0.06] pt-2 text-[11px] text-white/45">
            {r.registro_id && <span title={r.registro_id}>Identificador {shortId(r.registro_id)}</span>}
            {r.usuario_id && !r.usuario && !team[r.usuario_id] && (
              <span title={r.usuario_id}>Usuario {shortId(r.usuario_id)}</span>
            )}
          </p>
        )}
      </Disclosure>
    </li>
  );
}

/** Resolves referenced ids to order codes, product names and tables. Optional context. */
function useReferencedNames(supabase: SupabaseClient<Database>, registros: Registro[]): Record<string, string> {
  const [names, setNames] = useState<Record<string, string>>({});

  useEffect(() => {
    const orders = new Set<string>();
    const items = new Set<string>();
    const tables = new Set<string>();
    for (const r of registros) {
      if (r.registro_id) {
        if (r.tabla === "pedidos" && isUuid(r.registro_id)) orders.add(r.registro_id);
        if (r.tabla === "items" && /^[\w-]+$/.test(r.registro_id)) items.add(r.registro_id);
      }
      for (const c of cambiosDe(r)) {
        for (const v of [c.antes, c.despues]) {
          if (typeof v !== "string") continue;
          if (c.campo === "pedido_id" && isUuid(v)) orders.add(v);
          if (c.campo === "mesa_id" && isUuid(v)) tables.add(v);
          if (c.campo === "item_id" && /^[\w-]+$/.test(v)) items.add(v);
        }
      }
    }
    let cancelled = false;
    const merge = (pairs: [string, string][]) => {
      if (!cancelled && pairs.length) setNames((prev) => ({ ...prev, ...Object.fromEntries(pairs) }));
    };
    const attempt = (job: () => Promise<void>) => void job().catch(() => undefined);
    if (orders.size) {
      attempt(async () => {
        const { data } = await supabase.from("pedidos").select("id, codigo").in("id", [...orders]);
        merge((data ?? []).map((p) => [p.id, p.codigo]));
      });
    }
    if (items.size) {
      attempt(async () => {
        const { data } = await supabase.from("items").select("id, titulo").in("id", [...items]);
        merge((data ?? []).map((i) => [i.id, i.titulo]));
      });
    }
    if (tables.size) {
      attempt(async () => {
        const { data } = await supabase.from("mesas").select("id, numero").in("id", [...tables]);
        merge((data ?? []).map((m) => [m.id, `Mesa ${m.numero}`]));
      });
    }
    return () => {
      cancelled = true;
    };
  }, [supabase, registros]);

  return names;
}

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
  const team = useTeamDirectory(supabase);
  const refs = useReferencedNames(supabase, registros);
  const names = useMemo(() => {
    const all: Record<string, string> = { ...refs };
    for (const [id, m] of Object.entries(team)) {
      all[id] = m.name?.trim() || (m.role ? `${roleLabel(m.role)} ${shortId(id)}` : shortId(id));
    }
    return all;
  }, [team, refs]);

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
    <div className="flex h-full min-h-0 flex-1 flex-col gap-2.5 overflow-hidden text-white">
      <header className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-2 pr-2 sm:flex sm:flex-wrap">
        <div className="hidden min-w-0 flex-1 self-center lg:block">
          <h2 className="font-display text-[13px] uppercase tracking-tight text-white">Auditoría</h2>
          <p className="mt-0.5 text-[12px] text-white/55">Cambios registrados en pedidos, pagos, inventario y configuración.</p>
        </div>
        <MenuSelect
          className="sm:order-1 sm:w-48 lg:ml-auto"
          label="Tipo de registro"
          value={tabla}
          options={FILTROS}
          onChange={(v) => {
            setTabla(v);
            reset();
          }}
        />
        <div className="col-span-2 row-start-2 grid grid-cols-2 gap-2 sm:contents">
          <label className="block min-w-0 sm:order-2 sm:flex sm:items-center sm:gap-1.5">
            <span className="mb-1 block text-[11px] uppercase tracking-wider text-white/65 sm:mb-0">Desde</span>
            <span className="block sm:w-36">
              <input
                type="date"
                className={panelField}
                value={desde}
                onChange={(e) => {
                  setDesde(e.target.value);
                  reset();
                }}
              />
            </span>
          </label>
          <label className="block min-w-0 sm:order-2 sm:flex sm:items-center sm:gap-1.5">
            <span className="mb-1 block text-[11px] uppercase tracking-wider text-white/65 sm:mb-0">Hasta</span>
            <span className="block sm:w-36">
              <input
                type="date"
                className={panelField}
                value={hasta}
                onChange={(e) => {
                  setHasta(e.target.value);
                  reset();
                }}
              />
            </span>
          </label>
        </div>
        <button
          type="button"
          aria-label="Recargar"
          title="Recargar"
          disabled={loading}
          onClick={() => {
            reset();
            setReload((n) => n + 1);
          }}
          className="flex h-11 w-11 shrink-0 items-center justify-center border border-white/12 bg-white/[0.03] text-white/70 transition hover:border-white/30 hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] disabled:cursor-not-allowed disabled:opacity-40 max-sm:col-start-2 max-sm:row-start-1 sm:order-3 sm:h-9 sm:w-9"
        >
          <CariIcon name="refresh" size={16} className={loading ? "animate-spin" : undefined} />
        </button>
      </header>

      {error && <Notice tone="error" role="alert" className="mr-2">{error}</Notice>}

      <div className="cari-scroll-ghost min-h-0 flex-1 overflow-y-auto overscroll-contain pr-2">
        {loading ? (
          <div className="space-y-1.5" role="status" aria-label="Cargando auditoría">
            {Array.from({ length: 6 }).map((_, i) => (
              <SkeletonBlock key={i} className="h-16 w-full" />
            ))}
          </div>
        ) : registros.length === 0 ? (
          <EmptyState
            icon={error ? "info" : "clock"}
            title={error ? "No se pudo mostrar el registro" : "Sin cambios registrados"}
            description={
              error
                ? "Revisá los filtros o tocá Recargar para volver a intentar."
                : "No hay cambios registrados con estos filtros."
            }
          />
        ) : (
          <ul className="space-y-1.5">
            {registros.map((r) => (
              <AuditEntry key={r.id} r={r} team={team} names={names} />
            ))}
          </ul>
        )}
      </div>

      <footer className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 pr-2 text-[12px] sm:flex sm:justify-end">
        <button
          type="button"
          className={secondaryBtn}
          disabled={loading || cursors.length <= 1}
          onClick={() => setCursors((c) => c.slice(0, -1))}
        >
          Anterior
        </button>
        <span className="tabular-nums text-white/60">Página {cursors.length}</span>
        <button
          type="button"
          className={secondaryBtn}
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
