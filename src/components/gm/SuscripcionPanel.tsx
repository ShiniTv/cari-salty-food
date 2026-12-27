import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { descargarDatosCompletos } from "../../lib/exportarDatos";
import { ESTADO_SUSCRIPCION_LABEL, mensajeSuscripcion, type SuscripcionInfo } from "../../lib/suscripcion";
import { Card, inputClass, Spinner } from "./ui";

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
  "min-h-11 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] px-[var(--space-4)] text-[var(--text-sm)] text-[var(--color-white)] disabled:opacity-40";
const principal =
  "min-h-11 rounded-[var(--radius-sm)] bg-[var(--color-orange)] px-[var(--space-4)] text-[var(--text-sm)] font-bold text-[var(--color-ink)] disabled:opacity-40";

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
    <div className="flex min-h-0 flex-1 flex-col gap-[var(--space-4)] overflow-y-auto pb-[var(--space-6)] text-[var(--color-white)]">
      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-[var(--space-3)] border border-[var(--color-orange)] p-[var(--space-3)]">
          <span>{error}</span>
          <button type="button" className={boton} onClick={() => void cargar()}>Reintentar</button>
        </div>
      )}

      <Card className="p-[var(--space-4)]">
        <h2 className="text-lg font-bold">Suscripción</h2>
        {datos && (
          <>
            <p className="mt-[var(--space-2)] font-semibold">{ESTADO_SUSCRIPCION_LABEL[datos.estado]}</p>
            {mensajeSuscripcion(datos.estado) && (
              <p className="mt-[var(--space-2)] text-[var(--color-orange)]">{mensajeSuscripcion(datos.estado)}</p>
            )}
            {!datos.configurada && (
              <p className="mt-[var(--space-2)] text-[var(--color-muted)]">
                Esta instalación funciona sin una suscripción configurada.
              </p>
            )}
            {s && (
              <dl className="mt-[var(--space-4)] grid gap-[var(--space-3)] text-[var(--text-sm)] sm:grid-cols-2 lg:grid-cols-3">
                <div><dt className="text-[var(--color-muted)]">Vencimiento</dt><dd>{fecha(s.vencimiento)}</dd></div>
                <div><dt className="text-[var(--color-muted)]">Mensualidad</dt><dd>{precio(s.precio_mensual_usd)}</dd></div>
                <div><dt className="text-[var(--color-muted)]">Instalación</dt><dd>{precio(s.precio_instalacion_usd)}</dd></div>
                <div><dt className="text-[var(--color-muted)]">Bloqueo de pedidos nuevos</dt><dd>{fecha(datos.inicio_bloqueo)}</dd></div>
                <div><dt className="text-[var(--color-muted)]">Inicio de solo lectura</dt><dd>{fecha(datos.inicio_solo_lectura)}</dd></div>
                <div>
                  <dt className="text-[var(--color-muted)]">Conversión a bolívares</dt>
                  <dd>{s.tasa_fuente === "manual" ? `Tasa acordada: ${s.tasa_manual} Bs/USD` : "Tasa BCV de la fecha de pago"}</dd>
                </div>
                <div><dt className="text-[var(--color-muted)]">Versión</dt><dd>{s.version}</dd></div>
                <div><dt className="text-[var(--color-muted)]">Piloto</dt><dd>{s.piloto_inicio} · {s.piloto_dias} días</dd></div>
              </dl>
            )}
            <p className="mt-[var(--space-4)] text-[var(--text-sm)] text-[var(--color-muted)]">
              Para renovar, cancelar o cambiar la suscripción, contactá al proveedor de la plataforma.
            </p>
          </>
        )}
        {datos?.pagos && datos.pagos.length > 0 && (
          <div className="mt-[var(--space-4)] overflow-x-auto">
            <h3 className="mb-[var(--space-2)] font-semibold">Pagos registrados</h3>
            <table className="w-full text-left text-[var(--text-sm)]">
              <thead><tr className="text-[var(--color-muted)]">
                <th className="p-[var(--space-2)]">Fecha</th><th className="p-[var(--space-2)]">Concepto</th>
                <th className="p-[var(--space-2)]">Importe</th><th className="p-[var(--space-2)]">USD</th>
                <th className="p-[var(--space-2)]">Referencia</th>
              </tr></thead>
              <tbody>
                {datos.pagos.map((p) => (
                  <tr key={p.id} className="border-t border-[var(--color-border)]">
                    <td className="p-[var(--space-2)]">{p.fecha}</td>
                    <td className="p-[var(--space-2)]">{p.concepto}</td>
                    <td className="p-[var(--space-2)]">{p.moneda} {Number(p.importe).toFixed(2)}</td>
                    <td className="p-[var(--space-2)]">{Number(p.monto_usd).toFixed(2)}</td>
                    <td className="p-[var(--space-2)]">{p.referencia || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="p-[var(--space-4)]">
        <h2 className="text-lg font-bold">Exportar datos del negocio</h2>
        <p className="my-[var(--space-3)] text-[var(--text-sm)] text-[var(--color-muted)]">
          Descargá un archivo JSON con el catálogo, los clientes, los pedidos, los pagos y la contabilidad.
          Contiene datos personales: guardalo en un lugar seguro. Los archivos adjuntos se incluyen como inventario;
          para obtener su contenido, solicitá una copia de los archivos al proveedor.
        </p>
        <button type="button" className={principal} disabled={exportando} onClick={() => void exportar()}>
          {exportando ? "Exportando…" : "Descargar todos los datos"}
        </button>
        {progreso && <p role="status" className="mt-[var(--space-2)] text-[var(--text-sm)]">{progreso}</p>}
      </Card>

      <Card className="p-[var(--space-4)]">
        <h2 className="text-lg font-bold">Acceso temporal de soporte</h2>
        <p className="my-[var(--space-3)] text-[var(--text-sm)] text-[var(--color-muted)]">
          Concedé acceso de solo lectura por un máximo de 24 horas. Cada consulta queda registrada y podés revocar el acceso en cualquier momento.
        </p>
        <form onSubmit={(e) => void otorgar(e)} className="grid gap-[var(--space-3)] sm:grid-cols-2">
          <label className="grid gap-[var(--space-1)] text-[var(--text-sm)]">Persona de soporte
            <input className={inputClass} required maxLength={120} value={agente} onChange={(e) => setAgente(e.target.value)} />
          </label>
          <label className="grid gap-[var(--space-1)] text-[var(--text-sm)]">Motivo
            <input className={inputClass} required maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          </label>
          <label className="grid gap-[var(--space-1)] text-[var(--text-sm)]">Alcance
            <select className={inputClass} value={alcance} onChange={(e) => setAlcance(e.target.value as "diagnostico" | "pedidos")}>
              <option value="diagnostico">Diagnóstico general</option>
              <option value="pedidos">Diagnóstico y últimos pedidos</option>
            </select>
          </label>
          <label className="grid gap-[var(--space-1)] text-[var(--text-sm)]">Duración
            <select className={inputClass} value={minutos} onChange={(e) => setMinutos(Number(e.target.value))}>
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
          <div className="mt-[var(--space-4)] border border-[var(--color-orange)] p-[var(--space-3)]" role="status">
            <p className="text-[var(--text-sm)]">
              Entregá este código a la persona de soporte por un canal privado. Se muestra una sola vez.
              La consulta se realiza en <a className="underline" href="/soporte">/soporte</a>.
            </p>
            <code className="my-[var(--space-2)] block break-all">{tokenNuevo}</code>
            <div className="flex flex-wrap gap-[var(--space-2)]">
              <button type="button" className={boton} onClick={() => {
                void navigator.clipboard?.writeText(tokenNuevo).catch(() => setError("No pudimos copiar el código. Copialo manualmente."));
              }}>Copiar código</button>
              <button type="button" className={boton} onClick={() => setTokenNuevo(null)}>Ocultar</button>
            </div>
          </div>
        )}

        <ul className="mt-[var(--space-4)] grid gap-[var(--space-2)]">
          {accesos.length === 0 && <li className="text-[var(--text-sm)] text-[var(--color-muted)]">Todavía no hay accesos de soporte.</li>}
          {accesos.map((a) => {
            const activo = !a.revocado_at && new Date(a.expires_at).getTime() > Date.now();
            return (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-[var(--space-2)] border-t border-[var(--color-border)] py-[var(--space-2)] text-[var(--text-sm)]">
                <div>
                  <p className="font-semibold">{a.agente} · {a.revocado_at ? "Revocado" : activo ? "Activo" : "Vencido"}</p>
                  <p className="text-[var(--color-muted)]">{a.motivo} · Vence: {fecha(a.expires_at)}</p>
                </div>
                {activo && <button type="button" className={boton} disabled={busy} onClick={() => void revocar(a.id)}>Revocar</button>}
              </li>
            );
          })}
        </ul>
      </Card>

      <Card className="p-[var(--space-4)]">
        <h2 className="text-lg font-bold">Historial de suscripción, exportaciones y soporte</h2>
        {datos?.auditoria?.length ? (
          <ul className="mt-[var(--space-3)] grid gap-[var(--space-2)] text-[var(--text-sm)]">
            {datos.auditoria.map((a) => (
              <li key={a.id} className="border-t border-[var(--color-border)] py-[var(--space-2)]">
                <span>{fecha(a.created_at)}</span> · <span>{a.accion}</span> · <span className="text-[var(--color-muted)]">{a.actor}</span>
              </li>
            ))}
          </ul>
        ) : <p className="mt-[var(--space-3)] text-[var(--text-sm)] text-[var(--color-muted)]">Sin registros.</p>}
      </Card>
    </div>
  );
}
