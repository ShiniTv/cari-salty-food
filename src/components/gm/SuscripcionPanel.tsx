import { useCallback, useEffect, useState, type SyntheticEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { descargarDatosCompletos } from "../../lib/exportarDatos";
import { ESTADO_SUSCRIPCION_LABEL, mensajeSuscripcion, type EstadoSuscripcion, type SuscripcionInfo } from "../../lib/suscripcion";
import { actionLabel, conceptLabel, formatAmount, formatDay, formatNumber, formatUsd, prettify, roleLabel, tableLabel } from "./panelLabels";
import {
  DataItem,
  dangerBtn,
  Field,
  GroupTitle,
  Notice,
  PanelSection,
  SelectField,
  panelField,
  panelHint as muted,
  primaryBtn as principal,
  rowClass,
  secondaryBtn as boton,
} from "./PanelKit";
import { Badge, Spinner } from "./ui";
import { useTeamDirectory, type TeamMember } from "./useTeamDirectory";
import { CariIcon } from "../ui/CariIcon";
import { GmSplitPanelSkeleton } from "../ui/Skeletons";

type Pago = {
  id: string;
  concepto: string;
  moneda: string;
  importe: number;
  tasa: number | null;
  monto_usd: number;
  referencia: string | null;
  fecha: string;
};
type Evento = { id: number; accion: string; actor: string; created_at: string };
type Acceso = {
  id: string;
  agente: string;
  motivo: string;
  alcance: "diagnostico" | "pedidos";
  expires_at: string;
  revocado_at: string | null;
};
type Datos = SuscripcionInfo & { pagos?: Pago[]; auditoria?: Evento[] };

const TONOS: Record<EstadoSuscripcion, "neutral" | "orange" | "green" | "red"> = {
  sin_configurar: "neutral",
  activa: "green",
  aviso: "orange",
  gracia: "orange",
  bloqueo_pedidos: "red",
  solo_lectura: "red",
  cancelada: "red",
};
const ALCANCES = [
  { value: "diagnostico", label: "Diagnóstico general" },
  { value: "pedidos", label: "Diagnóstico y últimos pedidos" },
];
const DURACIONES = [
  { value: "15", label: "15 minutos" },
  { value: "30", label: "30 minutos" },
  { value: "60", label: "1 hora" },
  { value: "240", label: "4 horas" },
  { value: "1440", label: "24 horas" },
];

function actor(raw: string, equipo: Record<string, TeamMember>): string {
  const i = raw.indexOf(":");
  if (i < 0) return prettify(raw);
  const tipo = raw.slice(0, i);
  const quien = raw.slice(i + 1).trim();
  if (tipo === "usuario") {
    const m = equipo[quien];
    const rol = m?.role ? roleLabel(m.role) : "Administrador";
    return m?.name ? `${m.name} · ${rol}` : rol;
  }
  if (tipo === "soporte") return quien ? `${quien} · Soporte` : "Soporte";
  if (tipo === "plataforma") return quien ? `${quien} · Plataforma` : "Plataforma";
  return prettify(tipo);
}

function fecha(value?: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("es-VE", { timeZone: "America/Caracas", dateStyle: "medium", timeStyle: "short" });
}
function precio(value: number | null | undefined): string {
  return value == null ? "Por definir" : formatUsd(value);
}

export function SuscripcionPanel({ supabase }: { supabase: SupabaseClient<Database> }) {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [accesos, setAccesos] = useState<Acceso[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportando, setExportando] = useState(false);
  const [progreso, setProgreso] = useState("");
  const [agente, setAgente] = useState("");
  const [motivo, setMotivo] = useState("");
  const [alcance, setAlcance] = useState<"diagnostico" | "pedidos">("diagnostico");
  const [minutos, setMinutos] = useState(60);
  const [tokenNuevo, setTokenNuevo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const equipo = useTeamDirectory(supabase);

  const sesion = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error("Sesión expirada. Volvé a entrar.");
    return token;
  }, [supabase]);

  const pedir = useCallback(async (url: string, init: RequestInit = {}) => {
    const token = await sesion();
    const res = await fetch(url, {
      ...init,
      cache: "no-store",
      headers: { Authorization: `Bearer ${token}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.ok) throw new Error(body?.error || "No pudimos completar la solicitud");
    return body;
  }, [sesion]);

  const cargar = useCallback(async () => {
    try {
      const [s, a] = await Promise.all([pedir("/api/suscripcion"), pedir("/api/gm/soporte")]);
      setDatos(s as Datos);
      setAccesos((a.accesos ?? []) as Acceso[]);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No pudimos cargar la suscripción");
    } finally {
      setLoading(false);
    }
  }, [pedir]);

  useEffect(() => { void cargar(); }, [cargar]);

  async function exportar() {
    setExportando(true);
    setError(null);
    setProgreso("Preparando exportación…");
    try {
      const result = await descargarDatosCompletos(await sesion(), (tabla, filas) => {
        setProgreso(`Exportando ${tableLabel(tabla).toLowerCase()}: ${filas} registros`);
      });
      const blob = new Blob([JSON.stringify(result, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `datos-negocio-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      const total = Object.values(result.conteos).reduce((a, b) => a + b, 0);
      setProgreso(`Exportación descargada: ${total} registros.`);
      void cargar();
    } catch (err) {
      setProgreso("");
      setError(err instanceof Error ? err.message : "No pudimos exportar los datos");
    } finally {
      setExportando(false);
    }
  }

  async function otorgar(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = await pedir("/api/gm/soporte", {
        method: "POST",
        body: JSON.stringify({ accion: "otorgar", agente, motivo, alcance, minutos }),
      });
      setTokenNuevo(body.token as string);
      setCopiado(false);
      setAgente("");
      setMotivo("");
      await cargar();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No pudimos otorgar el acceso");
    } finally {
      setBusy(false);
    }
  }

  async function revocar(id: string) {
    setBusy(true);
    try {
      await pedir("/api/gm/soporte", { method: "POST", body: JSON.stringify({ accion: "revocar", id }) });
      setTokenNuevo(null);
      await cargar();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No pudimos revocar el acceso");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div role="status" aria-label="Cargando suscripción" className="flex min-h-0 flex-1 flex-col">
        <GmSplitPanelSkeleton />
      </div>
    );
  }
  const s = datos?.suscripcion;
  const aviso = datos ? mensajeSuscripcion(datos.estado) : "";
  const vacio = "border border-dashed border-white/12 px-3 py-4 text-center text-[12px] text-white/55";

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden text-white">
      {error && (
        <Notice tone="error" role="alert" className="mb-3 mr-2 flex flex-wrap items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" className={boton} onClick={() => void cargar()}>Reintentar</button>
        </Notice>
      )}

      <div className="cari-scroll-ghost min-h-0 flex-1 overflow-y-auto overscroll-contain pr-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="grid items-start gap-3 lg:grid-cols-2">
          <div className="min-w-0 space-y-3">
            <PanelSection
              title="Suscripción"
              aside={datos ? <Badge tone={TONOS[datos.estado] ?? "neutral"}>{ESTADO_SUSCRIPCION_LABEL[datos.estado]}</Badge> : undefined}
            >
              {datos && (
                <>
                  {aviso && <Notice tone="warning">{aviso}</Notice>}
                  {!datos.configurada && (
                    <p className="text-[13px] leading-relaxed text-white/80">
                      Esta instalación funciona sin una suscripción configurada. El restaurante opera con normalidad.
                    </p>
                  )}
                  {s && (
                    <dl className="grid gap-1.5 min-[420px]:grid-cols-2">
                      <DataItem label="Vencimiento">{fecha(s.vencimiento)}</DataItem>
                      <DataItem label="Mensualidad">{precio(s.precio_mensual_usd)}</DataItem>
                      <DataItem label="Instalación">{precio(s.precio_instalacion_usd)}</DataItem>
                      <DataItem label="Bloqueo de pedidos nuevos">{fecha(datos.inicio_bloqueo)}</DataItem>
                      <DataItem label="Inicio de solo lectura">{fecha(datos.inicio_solo_lectura)}</DataItem>
                      <DataItem label="Conversión a bolívares">
                        {s.tasa_fuente === "manual"
                          ? `Tasa acordada: ${s.tasa_manual == null ? "—" : formatNumber(Number(s.tasa_manual), 4)} Bs/USD`
                          : "Tasa BCV de la fecha de pago"}
                      </DataItem>
                      <DataItem label="Versión">{s.version}</DataItem>
                      <DataItem label="Piloto">{formatDay(s.piloto_inicio)} · {s.piloto_dias} días</DataItem>
                    </dl>
                  )}
                  <p className={muted}>
                    Para renovar, cancelar o cambiar la suscripción, contactá al proveedor de la plataforma.
                  </p>
                </>
              )}
              {datos?.pagos && datos.pagos.length > 0 && (
                <div className="space-y-2 border-t border-white/10 pt-3">
                  <GroupTitle>Pagos registrados</GroupTitle>
                  <ul className="cari-scroll-ghost max-h-72 divide-y divide-white/[0.06] overflow-y-auto pr-2">
                    {datos.pagos.map((p) => (
                      <li key={p.id} className="flex items-start justify-between gap-3 py-2">
                        <div className="min-w-0">
                          <p className="text-[13px] font-medium text-white">{conceptLabel(p.concepto)}</p>
                          <p className="mt-0.5 break-words text-[11px] text-white/55">
                            {formatDay(p.fecha)}
                            {p.referencia ? ` · Ref. ${p.referencia}` : ""}
                          </p>
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <p className="text-[13px] text-white">{formatUsd(p.monto_usd)}</p>
                          {p.moneda !== "USD" && (
                            <p className="mt-0.5 text-[11px] text-white/55">{formatAmount(p.importe, p.moneda)}</p>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </PanelSection>

            <PanelSection title="Exportar datos del negocio">
              <p className={muted}>
                Descargá un archivo con el catálogo, los clientes, los pedidos, los pagos y la contabilidad.
                Contiene datos personales: guardalo en un lugar seguro. Los archivos adjuntos quedan inventariados;
                para obtener su contenido, pedile una copia al proveedor.
              </p>
              <button type="button" className={`${principal} max-sm:w-full`} disabled={exportando} onClick={() => void exportar()}>
                {exportando ? <Spinner /> : <CariIcon name="down" size={15} />}
                {exportando ? "Exportando…" : "Descargar todos los datos"}
              </button>
              {progreso && (
                exportando ? (
                  <p role="status" className="text-[12px] tabular-nums text-white/80">{progreso}</p>
                ) : (
                  <Notice tone="success" role="status">{progreso}</Notice>
                )
              )}
            </PanelSection>
          </div>

          <div className="min-w-0 space-y-3">
            <PanelSection
              title="Acceso temporal de soporte"
              hint="Concedé acceso de solo lectura por un máximo de 24 horas. Cada consulta queda registrada y podés revocar el acceso en cualquier momento."
            >
              <form onSubmit={(e) => void otorgar(e)} className="grid gap-2.5 sm:grid-cols-2">
                <Field label="Persona de soporte">
                  <input className={panelField} required maxLength={120} value={agente} onChange={(e) => setAgente(e.target.value)} />
                </Field>
                <Field label="Motivo">
                  <input className={panelField} required maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
                </Field>
                <SelectField label="Alcance" value={alcance} options={ALCANCES} onChange={(v) => setAlcance(v as "diagnostico" | "pedidos")} />
                <SelectField label="Duración" value={String(minutos)} options={DURACIONES} onChange={(v) => setMinutos(Number(v))} />
                <div className="pt-0.5 sm:col-span-2">
                  <button type="submit" className={`${principal} max-sm:w-full`} disabled={busy}>
                    <CariIcon name="lock" size={14} />
                    Conceder acceso
                  </button>
                </div>
              </form>

              {tokenNuevo && (
                <Notice tone="warning" role="status" className="space-y-2.5">
                  <p>
                    Entregá este código a la persona de soporte por un canal privado. Se muestra una sola vez.
                    La consulta se realiza en <a className="underline" href="/soporte">/soporte</a>.
                  </p>
                  <code className="block select-all break-all border border-white/15 bg-black/40 px-2.5 py-2 font-mono text-[12px] text-white">{tokenNuevo}</code>
                  <div className="grid grid-cols-2 gap-2 sm:flex">
                    <button type="button" className={boton} onClick={() => {
                      void navigator.clipboard?.writeText(tokenNuevo).then(
                        () => setCopiado(true),
                        () => setError("No pudimos copiar el código. Copialo manualmente."),
                      );
                    }}>
                      <CariIcon name={copiado ? "check" : "copy"} size={14} />
                      {copiado ? "Copiado" : "Copiar código"}
                    </button>
                    <button type="button" className={boton} onClick={() => setTokenNuevo(null)}>Ocultar</button>
                  </div>
                </Notice>
              )}

              <div className="space-y-2 border-t border-white/10 pt-3">
                <GroupTitle>Accesos concedidos</GroupTitle>
                {accesos.length === 0 ? (
                  <p className={vacio}>Todavía no hay accesos de soporte.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {accesos.map((a) => {
                      const activo = !a.revocado_at && new Date(a.expires_at).getTime() > Date.now();
                      return (
                        <li key={a.id} className={`flex flex-wrap items-center justify-between gap-2.5 ${rowClass}`}>
                          <div className="min-w-0 flex-1 basis-48">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="break-words text-[13px] font-semibold text-white">{a.agente}</span>
                              <Badge tone={activo ? "green" : a.revocado_at ? "red" : "neutral"}>
                                {a.revocado_at ? "Revocado" : activo ? "Activo" : "Vencido"}
                              </Badge>
                            </div>
                            <p className="mt-0.5 break-words text-[12px] text-white/70">{a.motivo}</p>
                            <p className="mt-0.5 text-[11px] text-white/50">
                              {ALCANCES.find((o) => o.value === a.alcance)?.label ?? prettify(a.alcance)} · Vence: {fecha(a.expires_at)}
                            </p>
                          </div>
                          {activo && <button type="button" className={dangerBtn} disabled={busy} onClick={() => void revocar(a.id)}>Revocar</button>}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </PanelSection>
          </div>

          <PanelSection title="Historial" className="lg:col-span-2">
            {historial()}
          </PanelSection>
        </div>
      </div>
    </div>
  );

  function historial() {
    if (!datos?.auditoria?.length) return <p className={vacio}>Sin registros.</p>;
    return (
      <ul className="cari-scroll-ghost -my-2 grid max-h-80 overflow-y-auto pr-2 lg:grid-cols-2 lg:gap-x-8">
        {datos.auditoria.map((a) => (
          <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-white/[0.06] py-2">
            <div className="min-w-0">
              <p className="text-[13px] text-white/90">{actionLabel(a.accion)}</p>
              <p className="break-words text-[11px] text-white/55" title={a.actor}>{actor(a.actor ?? "", equipo)}</p>
            </div>
            <span className="text-[11px] tabular-nums text-white/50">{fecha(a.created_at)}</span>
          </li>
        ))}
      </ul>
    );
  }
}
