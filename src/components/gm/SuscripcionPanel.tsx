import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { descargarDatosCompletos } from "../../lib/exportarDatos";
import { ESTADO_SUSCRIPCION_LABEL, mensajeSuscripcion, type SuscripcionInfo } from "../../lib/suscripcion";
import { Card, inputClass, labelClass, Spinner } from "./ui";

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

const boton =
  "inline-flex h-11 items-center justify-center border border-white/15 px-4 text-[12px] font-semibold text-white transition hover:border-white/30 hover:bg-white/5 disabled:opacity-40 sm:h-9";
const principal =
  "inline-flex h-11 items-center justify-center bg-[var(--color-orange)] px-4 text-[12px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)] disabled:opacity-40 sm:h-9";
const muted = "text-[13px] leading-relaxed text-white/60";

function fecha(value?: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("es-VE", { timeZone: "America/Caracas", dateStyle: "medium", timeStyle: "short" });
}
function precio(value: number | null | undefined): string {
  return value == null ? "Por definir" : `USD ${Number(value).toFixed(2)}`;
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
        setProgreso(`Exportando ${tabla}: ${filas} registros`);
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

  async function otorgar(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = await pedir("/api/gm/soporte", {
        method: "POST",
        body: JSON.stringify({ accion: "otorgar", agente, motivo, alcance, minutos }),
      });
      setTokenNuevo(body.token as string);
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

  if (loading) return <Spinner />;
  const s = datos?.suscripcion;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pb-6 text-white">
      <div>
        <h1 className="font-display text-xl uppercase tracking-tight text-white">Suscripción y datos</h1>
        <p className={`mt-1 ${muted}`}>
          Consultá el estado de la instalación, descargá una copia de los datos y concedé acceso temporal de soporte.
        </p>
      </div>

      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-3 border border-[var(--color-orange)]/40 bg-[var(--color-orange)]/10 p-3 text-[13px]">
          <span>{error}</span>
          <button type="button" className={boton} onClick={() => void cargar()}>Reintentar</button>
        </div>
      )}

      <Card className="space-y-3 p-4 sm:p-5">
        <h2 className="font-display text-[15px] uppercase tracking-tight text-white">Suscripción</h2>
        {datos && (
          <>
            <p className="text-[15px] font-semibold text-white">{ESTADO_SUSCRIPCION_LABEL[datos.estado]}</p>
            {mensajeSuscripcion(datos.estado) && (
              <p className="text-[13px] text-[var(--color-orange)]">{mensajeSuscripcion(datos.estado)}</p>
            )}
            {!datos.configurada && (
              <p className={muted}>
                Esta instalación funciona sin una suscripción configurada. El restaurante opera con normalidad.
              </p>
            )}
            {s && (
              <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div><dt className={labelClass}>Vencimiento</dt><dd className="mt-1 text-[13px]">{fecha(s.vencimiento)}</dd></div>
                <div><dt className={labelClass}>Mensualidad</dt><dd className="mt-1 text-[13px]">{precio(s.precio_mensual_usd)}</dd></div>
                <div><dt className={labelClass}>Instalación</dt><dd className="mt-1 text-[13px]">{precio(s.precio_instalacion_usd)}</dd></div>
                <div><dt className={labelClass}>Bloqueo de pedidos nuevos</dt><dd className="mt-1 text-[13px]">{fecha(datos.inicio_bloqueo)}</dd></div>
                <div><dt className={labelClass}>Inicio de solo lectura</dt><dd className="mt-1 text-[13px]">{fecha(datos.inicio_solo_lectura)}</dd></div>
                <div>
                  <dt className={labelClass}>Conversión a bolívares</dt>
                  <dd className="mt-1 text-[13px]">{s.tasa_fuente === "manual" ? `Tasa acordada: ${s.tasa_manual} Bs/USD` : "Tasa BCV de la fecha de pago"}</dd>
                </div>
                <div><dt className={labelClass}>Versión</dt><dd className="mt-1 text-[13px]">{s.version}</dd></div>
                <div><dt className={labelClass}>Piloto</dt><dd className="mt-1 text-[13px]">{s.piloto_inicio} · {s.piloto_dias} días</dd></div>
              </dl>
            )}
            <p className={muted}>
              Para renovar, cancelar o cambiar la suscripción, contactá al proveedor de la plataforma.
            </p>
          </>
        )}
        {datos?.pagos && datos.pagos.length > 0 && (
          <div className="overflow-x-auto">
            <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-[0.12em] text-white/60">Pagos registrados</h3>
            <table className="w-full text-left text-[13px]">
              <thead><tr className="text-white/60">
                <th className="py-2 pr-3 font-medium">Fecha</th><th className="py-2 pr-3 font-medium">Concepto</th>
                <th className="py-2 pr-3 font-medium">Importe</th><th className="py-2 pr-3 font-medium">USD</th>
                <th className="py-2 font-medium">Referencia</th>
              </tr></thead>
              <tbody>
                {datos.pagos.map((p) => (
                  <tr key={p.id} className="border-t border-white/10">
                    <td className="py-2 pr-3">{p.fecha}</td>
                    <td className="py-2 pr-3">{p.concepto}</td>
                    <td className="py-2 pr-3">{p.moneda} {Number(p.importe).toFixed(2)}</td>
                    <td className="py-2 pr-3">{Number(p.monto_usd).toFixed(2)}</td>
                    <td className="py-2">{p.referencia || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="space-y-3 p-4 sm:p-5">
        <h2 className="font-display text-[15px] uppercase tracking-tight text-white">Exportar datos del negocio</h2>
        <p className={muted}>
          Descargá un archivo con el catálogo, los clientes, los pedidos, los pagos y la contabilidad.
          Contiene datos personales: guardalo en un lugar seguro. Los archivos adjuntos quedan inventariados;
          para obtener su contenido, pedile una copia al proveedor.
        </p>
        <button type="button" className={principal} disabled={exportando} onClick={() => void exportar()}>
          {exportando ? "Exportando…" : "Descargar todos los datos"}
        </button>
        {progreso && <p role="status" className="text-[13px] text-white">{progreso}</p>}
      </Card>

      <Card className="space-y-3 p-4 sm:p-5">
        <h2 className="font-display text-[15px] uppercase tracking-tight text-white">Acceso temporal de soporte</h2>
        <p className={muted}>
          Concedé acceso de solo lectura por un máximo de 24 horas. Cada consulta queda registrada y podés revocar el acceso en cualquier momento.
        </p>
        <form onSubmit={(e) => void otorgar(e)} className="grid gap-3 sm:grid-cols-2">
          <label className="block min-w-0">
            <span className={labelClass}>Persona de soporte</span>
            <input className={`${inputClass} mt-1`} required maxLength={120} value={agente} onChange={(e) => setAgente(e.target.value)} />
          </label>
          <label className="block min-w-0">
            <span className={labelClass}>Motivo</span>
            <input className={`${inputClass} mt-1`} required maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          </label>
          <label className="block min-w-0">
            <span className={labelClass}>Alcance</span>
            <select className={`${inputClass} mt-1`} value={alcance} onChange={(e) => setAlcance(e.target.value as "diagnostico" | "pedidos")}>
              <option value="diagnostico">Diagnóstico general</option>
              <option value="pedidos">Diagnóstico y últimos pedidos</option>
            </select>
          </label>
          <label className="block min-w-0">
            <span className={labelClass}>Duración</span>
            <select className={`${inputClass} mt-1`} value={minutos} onChange={(e) => setMinutos(Number(e.target.value))}>
              <option value={15}>15 minutos</option>
              <option value={30}>30 minutos</option>
              <option value={60}>1 hora</option>
              <option value={240}>4 horas</option>
              <option value={1440}>24 horas</option>
            </select>
          </label>
          <div className="sm:col-span-2">
            <button type="submit" className={principal} disabled={busy}>Conceder acceso</button>
          </div>
        </form>

        {tokenNuevo && (
          <div className="border border-[var(--color-orange)]/40 bg-[var(--color-orange)]/10 p-3" role="status">
            <p className="text-[13px]">
              Entregá este código a la persona de soporte por un canal privado. Se muestra una sola vez.
              La consulta se realiza en <a className="underline" href="/soporte">/soporte</a>.
            </p>
            <code className="my-2 block break-all text-[13px]">{tokenNuevo}</code>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={boton} onClick={() => {
                void navigator.clipboard?.writeText(tokenNuevo).catch(() => setError("No pudimos copiar el código. Copialo manualmente."));
              }}>Copiar código</button>
              <button type="button" className={boton} onClick={() => setTokenNuevo(null)}>Ocultar</button>
            </div>
          </div>
        )}

        <ul className="grid gap-2">
          {accesos.length === 0 && <li className={muted}>Todavía no hay accesos de soporte.</li>}
          {accesos.map((a) => {
            const activo = !a.revocado_at && new Date(a.expires_at).getTime() > Date.now();
            return (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 py-2 text-[13px]">
                <div>
                  <p className="font-semibold">{a.agente} · {a.revocado_at ? "Revocado" : activo ? "Activo" : "Vencido"}</p>
                  <p className="text-white/60">{a.motivo} · Vence: {fecha(a.expires_at)}</p>
                </div>
                {activo && <button type="button" className={boton} disabled={busy} onClick={() => void revocar(a.id)}>Revocar</button>}
              </li>
            );
          })}
        </ul>
      </Card>

      <Card className="space-y-3 p-4 sm:p-5">
        <h2 className="font-display text-[15px] uppercase tracking-tight text-white">Historial</h2>
        {datos?.auditoria?.length ? (
          <ul className="grid gap-2 text-[13px]">
            {datos.auditoria.map((a) => (
              <li key={a.id} className="border-t border-white/10 py-2">
                <span>{fecha(a.created_at)}</span> · <span>{a.accion}</span> · <span className="text-white/60">{a.actor}</span>
              </li>
            ))}
          </ul>
        ) : <p className={muted}>Sin registros.</p>}
      </Card>
    </div>
  );
}
