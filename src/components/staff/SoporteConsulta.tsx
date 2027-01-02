import { useEffect, useId, useState, type SyntheticEvent } from "react";
import { ESTADO_SUSCRIPCION_LABEL, type EstadoSuscripcion } from "../../lib/suscripcion";
import { MenuSelect } from "../gm/MenuSelect";
import { enumLabel, fieldLabel, formatDateTime, formatValue, isRecord, stateLabel } from "../gm/panelLabels";
import { Notice, PanelSection, ValueView } from "../gm/PanelKit";
import { Badge, Card, EmptyState, Spinner } from "../gm/ui";
import { CariIcon } from "../ui/CariIcon";
import { StaffHeader } from "./StaffHeader";

type Recurso = "diagnostico" | "pedidos";

const RECURSOS: { value: Recurso; label: string }[] = [
  { value: "diagnostico", label: "Diagnóstico general" },
  { value: "pedidos", label: "Últimos pedidos" },
];

/* Controls follow the staff sign-in screen. */
const focus =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]";
const gateField = `h-12 w-full min-w-0 rounded-none border border-white/15 bg-black/50 px-4 text-white transition focus:border-[var(--color-orange)]/70 focus:outline-none ${focus}`;
const gateLabel = "text-[13px] font-medium text-white/80";
const gatePrimary = `flex min-h-12 w-full items-center justify-center gap-2 bg-[var(--color-orange)] px-5 text-[14px] font-semibold text-black transition duration-[var(--duration-fast)] hover:bg-[var(--color-orange-soft)] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40 ${focus}`;
const gateSecondary = `inline-flex min-h-11 w-full items-center justify-center gap-2 border border-white/15 bg-white/[0.04] px-5 text-[13px] font-medium text-white/80 transition hover:bg-white/10 hover:text-white ${focus}`;

const METRICAS = ["suscripcion", "cajas_abiertas", "productos", "ultima_tasa"];
const COLUMNAS = ["codigo", "estado", "tipo", "canal", "total_estimado", "created_at", "pagado_at", "entregado_at"];
const ENCABEZADOS: Record<string, string> = { codigo: "Pedido", pagado_at: "Cobrado", tipo: "Entrega" };

function tono(estado: unknown): "neutral" | "orange" | "green" | "red" | "blue" {
  if (estado === "entregado" || estado === "pagado" || estado === "listo") return "green";
  if (estado === "cancelado" || estado === "no_disponible") return "red";
  if (estado === "en_preparacion" || estado === "en_camino") return "blue";
  return "orange";
}

function metrica(key: string, value: unknown): string | null {
  if (key === "suscripcion" && isRecord(value) && typeof value.estado === "string" && Object.keys(value).length === 1) {
    return ESTADO_SUSCRIPCION_LABEL[value.estado as EstadoSuscripcion] ?? stateLabel(value.estado);
  }
  if (value !== null && typeof value === "object") return null;
  if (key === "ultima_tasa" && value == null) return "Sin tasa";
  return formatValue(key, value);
}

function Diagnostico({ datos }: { datos: Record<string, unknown> }) {
  const entries = Object.entries(datos).sort(([a], [b]) => {
    const rank = (k: string) => (METRICAS.includes(k) ? METRICAS.indexOf(k) : METRICAS.length);
    return rank(a) - rank(b);
  });
  const simples = entries.filter(([k, v]) => metrica(k, v) !== null);
  const complejas = entries.filter(([k, v]) => metrica(k, v) === null);
  if (!entries.length) return <EmptyState title="Sin datos" description="La consulta no devolvió información." />;

  return (
    <div className="space-y-3">
      {simples.length > 0 && (
        <dl className="grid grid-cols-2 gap-2.5 md:grid-cols-4 xl:grid-cols-2 2xl:grid-cols-4">
          {simples.map(([k, v]) => (
            <div key={k} className="min-w-0 border border-white/10 bg-[var(--color-panel)] p-3">
              <dt className="text-[11px] uppercase tracking-wider text-white/55">{fieldLabel(k)}</dt>
              <dd className={`mt-1.5 break-words tabular-nums text-white ${typeof v === "number" ? "font-display text-xl leading-none" : "text-[14px] font-semibold"}`}>
                {metrica(k, v)}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {complejas.map(([k, v]) => {
        if (k === "pedidos_por_estado" && isRecord(v)) {
          const estados = Object.entries(v)
            .map(([estado, n]) => [estado, Number(n) || 0] as const)
            .sort((a, b) => b[1] - a[1]);
          const total = estados.reduce((sum, [, n]) => sum + n, 0);
          const max = Math.max(1, ...estados.map(([, n]) => n));
          return (
            <PanelSection key={k} title={fieldLabel(k)} aside={<Badge>{total} {total === 1 ? "pedido" : "pedidos"}</Badge>}>
              {estados.length === 0 ? (
                <p className="text-[12px] text-white/60">Todavía no hay pedidos.</p>
              ) : (
                <ul className="space-y-1">
                  {estados.map(([estado, n]) => (
                    <li key={estado}>
                      <div className="flex items-center justify-between gap-3 py-1.5 text-[13px]">
                        <span className="min-w-0 truncate text-white/80">{stateLabel(estado)}</span>
                        <span className="shrink-0 tabular-nums text-white">{n}</span>
                      </div>
                      <div className="h-px bg-white/10">
                        <div className="h-px bg-[var(--color-orange)]/70" style={{ width: `${(n / max) * 100}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </PanelSection>
          );
        }
        return (
          <PanelSection key={k} title={fieldLabel(k)}>
            <div className="text-[13px] text-white/85">
              <ValueView field={k} value={v} ctx={{ siblings: datos }} />
            </div>
          </PanelSection>
        );
      })}
    </div>
  );
}

function celda(key: string, row: Record<string, unknown>) {
  const value = row[key];
  if (key === "estado" && typeof value === "string") return <Badge tone={tono(value)}>{stateLabel(value)}</Badge>;
  if ((key === "pagado_at" || key === "entregado_at") && value == null) return <span className="text-white/40">—</span>;
  return <ValueView field={key} value={value} ctx={{ siblings: row }} />;
}

function celdaTabla(key: string, row: Record<string, unknown>, agrupar: boolean) {
  const value = row[key];
  if (agrupar && key === "tipo") {
    return (
      <>
        <span className="block whitespace-nowrap">{celda("tipo", row)}</span>
        <span className="block whitespace-nowrap text-[11px] text-white/55">{celda("canal", row)}</span>
      </>
    );
  }
  if (key.endsWith("_at") && typeof value === "string" && value) {
    const [dia, hora] = formatDateTime(value).split(", ");
    if (hora) {
      return (
        <>
          <span className="block whitespace-nowrap">{dia}</span>
          <span className="block whitespace-nowrap text-[11px] text-white/55">{hora}</span>
        </>
      );
    }
  }
  return celda(key, row);
}

function Pedidos({ filas }: { filas: Record<string, unknown>[] }) {
  if (!filas.length) return <EmptyState icon="bag" title="Sin pedidos" description="Este negocio todavía no tiene pedidos." />;
  const presentes = new Set(filas.flatMap((f) => Object.keys(f)));
  const esPedido = presentes.has("codigo");
  const extras = [...presentes].filter((k) => !COLUMNAS.includes(k) && !(esPedido && k === "id"));
  const cols = [...COLUMNAS.filter((k) => presentes.has(k)), ...extras];
  /* The table merges type and channel to keep dates on clean lines. */
  const agrupar = cols.includes("tipo") && cols.includes("canal");
  const tablaCols = agrupar ? cols.filter((k) => k !== "canal") : cols;
  const rowKey = (f: Record<string, unknown>, i: number) => (typeof f.id === "string" ? f.id : String(i));

  return (
    <PanelSection title="Últimos pedidos" aside={<Badge>{filas.length}</Badge>}>
      <div className="@container">
        <ul className="grid gap-1.5 @xl:grid-cols-2 @3xl:hidden">
          {filas.map((f, i) => (
            <li key={rowKey(f, i)} className="border border-white/10 bg-white/[0.03] px-3 py-2.5" title={typeof f.id === "string" ? f.id : undefined}>
              {esPedido && (
                <div className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-display text-[14px] uppercase tracking-tight text-white">{String(f.codigo ?? "—")}</span>
                    <span className="text-[13px] font-semibold tabular-nums text-white">{formatValue("total_estimado", f.total_estimado)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[12px] text-white/65">
                    {celda("estado", f)}
                    <span>
                      {[f.tipo ? enumLabel("tipo", String(f.tipo)) : "", f.canal ? enumLabel("canal", String(f.canal)) : ""]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </div>
                </div>
              )}
              <dl className={`space-y-0.5 text-[12px] ${esPedido ? "mt-2 border-t border-white/[0.08] pt-2" : ""}`}>
                {(esPedido ? [...cols.filter((k) => k.endsWith("_at")), ...extras.filter((k) => !k.endsWith("_at"))] : cols).map((k) => (
                  <div key={k} className="flex justify-between gap-3">
                    <dt className="text-white/55">{fieldLabel(k)}</dt>
                    <dd className="min-w-0 text-right tabular-nums text-white/85">{celda(k, f)}</dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
        <div className="cari-scroll-ghost hidden overflow-x-auto @3xl:block">
          <table className="w-full text-left text-[12px]">
            <thead className="text-[11px] uppercase tracking-wider text-white/55">
              <tr>
                {tablaCols.map((k) => (
                  <th key={k} className={`whitespace-nowrap pb-2 pr-3 font-medium last:pr-0 ${k === "total_estimado" ? "text-right" : ""}`}>
                    {agrupar && k === "tipo" ? "Entrega / canal" : (ENCABEZADOS[k] ?? fieldLabel(k))}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filas.map((f, i) => (
                <tr key={rowKey(f, i)} className="border-t border-white/[0.08] align-middle text-white/80" title={typeof f.id === "string" ? f.id : undefined}>
                  {tablaCols.map((k) => (
                    <td
                      key={k}
                      className={`py-2 pr-3 tabular-nums last:pr-0 ${k === "codigo" ? "whitespace-nowrap font-semibold text-white" : ""} ${k === "total_estimado" ? "whitespace-nowrap text-right text-white" : ""}`}
                    >
                      {celdaTabla(k, f, agrupar)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </PanelSection>
  );
}

export function SoporteConsulta() {
  const [token, setToken] = useState("");
  const [recurso, setRecurso] = useState<"diagnostico" | "pedidos">("diagnostico");
  const [datos, setDatos] = useState<unknown>(null);
  const [vence, setVence] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState(false);
  const codeId = useId();
  const queryId = useId();

  useEffect(() => {
    if (!vence) return;
    const ms = Math.max(0, new Date(vence).getTime() - Date.now());
    const timer = window.setTimeout(() => {
      setDatos(null);
      setVence(null);
      setToken("");
      setError("El acceso de soporte venció.");
    }, ms);
    return () => window.clearTimeout(timer);
  }, [vence]);

  async function consultar(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setDatos(null);
    setVence(null);
    try {
      const res = await fetch(`/api/soporte?recurso=${recurso}`, {
        headers: { Authorization: `Bearer ${token.trim()}` },
        cache: "no-store",
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) throw new Error(body?.error || "No pudimos completar la consulta");
      setDatos(body.datos);
      setVence(body.expires_at);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No pudimos completar la consulta");
    } finally {
      setBusy(false);
    }
  }

  const hasResult = datos != null;

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-[var(--color-bg)] text-white">
      <StaffHeader gateLabel="Soporte" />
      <div className="cari-scroll-ghost flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-4 pt-6 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-5">
        <div
          className={
            hasResult
              ? "mx-auto grid w-full max-w-6xl items-start gap-4 xl:grid-cols-[19rem_minmax(0,1fr)]"
              : "m-auto w-full max-w-[24rem]"
          }
        >
          <Card className="p-6 sm:p-7">
            <h1 className="font-display text-[1.85rem] uppercase leading-none tracking-[-0.03em] text-white">
              Soporte temporal
            </h1>
            <p className="mt-2.5 text-[14px] leading-relaxed text-white/65">
              Acceso de solo lectura autorizado por el administrador del negocio. Cada consulta queda registrada.
            </p>
            <form onSubmit={(e) => void consultar(e)} className="mt-6">
              <div className="space-y-4">
                <div>
                  <label htmlFor={codeId} className={gateLabel}>Código de acceso</label>
                  <div className="relative mt-2">
                    <input
                      id={codeId}
                      type={visible ? "text" : "password"}
                      autoComplete="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      required
                      className={`${gateField} block pr-12 text-[16px]`}
                      value={token}
                      onChange={(e) => setToken(e.target.value)}
                    />
                    <button
                      type="button"
                      aria-pressed={visible}
                      aria-label={visible ? "Ocultar código" : "Mostrar código"}
                      onClick={() => setVisible((v) => !v)}
                      className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-white/65 transition hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-orange)]"
                    >
                      <CariIcon name={visible ? "eyeOff" : "eye"} size={18} />
                    </button>
                  </div>
                </div>
                <div>
                  <label htmlFor={queryId} className={gateLabel}>Consulta</label>
                  <MenuSelect
                    id={queryId}
                    className="mt-2"
                    label="Consulta"
                    value={recurso}
                    options={RECURSOS}
                    onChange={(v) => setRecurso(v as Recurso)}
                    buttonClassName={`${gateField} text-[14px] hover:border-white/30`}
                  />
                </div>
              </div>
              {error && <Notice tone="error" role="alert" className="mt-4">{error}</Notice>}
              <button type="submit" disabled={busy} className={`mt-5 ${gatePrimary}`}>
                {busy && <Spinner />}
                {busy ? "Consultando…" : "Consultar"}
              </button>
              {(token || hasResult || error) && (
                <button type="button" className={`mt-2 ${gateSecondary}`} onClick={() => {
                  setToken(""); setDatos(null); setVence(null); setError(null); setVisible(false);
                }}>Cerrar consulta</button>
              )}
            </form>
          </Card>

          {hasResult && (
            <section aria-label="Resultado de la consulta" className="min-w-0 space-y-3">
              {vence && (
                <p className="flex items-center gap-1.5 text-[12px] text-white/60">
                  <CariIcon name="clock" size={14} className="shrink-0" />
                  Acceso válido hasta {formatDateTime(vence)}
                </p>
              )}
              {isRecord(datos) ? (
                <Diagnostico datos={datos} />
              ) : Array.isArray(datos) && datos.every(isRecord) ? (
                <Pedidos filas={datos} />
              ) : (
                <Card className="p-3.5 text-[13px]">
                  <ValueView field="resultado" value={datos} />
                </Card>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
