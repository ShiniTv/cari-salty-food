import { useCallback, useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { MODULO_IDS, MODULOS, modulosActivos, nombreModulo, PLANTILLAS_MODULOS, type Modulos } from "../../lib/modulos";
import { cargarModulos, guardarModulos, useModulos } from "../../lib/useModulos";
import { ConfirmDialog, type ConfirmRequest } from "./ConfirmDialog";
import { Badge, Card, EmptyState, Spinner, Toggle, labelClass } from "./ui";

const GRUPOS = ["Ventas", "Operación", "Administración"] as const;
const iguales = (a: Modulos, b: Modulos) => MODULO_IDS.every((id) => a[id] === b[id]);

export function ModulosPanel({ supabase, success }: { supabase: SupabaseClient<Database>; success: (msg: string) => void }) {
  const guardados = useModulos();
  const [draft, setDraft] = useState<Modulos>(guardados);
  const [estado, setEstado] = useState<"cargando" | "listo" | "error">("cargando");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

  const cargar = useCallback(async () => {
    setEstado("cargando");
    const m = await cargarModulos(supabase);
    if (m) setDraft(m);
    setEstado(m ? "listo" : "error");
  }, [supabase]);

  useEffect(() => { void cargar(); }, [cargar]);

  const sucio = !iguales(draft, guardados);
  const activos = MODULO_IDS.filter((id) => draft[id]).length;

  async function guardar() {
    setGuardando(true);
    setError("");
    const err = await guardarModulos(supabase, draft);
    setGuardando(false);
    if (err) setError(`No se pudieron guardar los módulos: ${err}`);
    else success("Módulos guardados");
  }

  function pedirGuardar() {
    const apagados = MODULO_IDS.filter((id) => guardados[id] && !draft[id]);
    if (!apagados.length) return void guardar();
    setConfirmReq({
      title: "Desactivar módulos",
      message: `Se desactiva: ${apagados.map(nombreModulo).join(", ")}. Los datos se conservan y podés volver a activarlos. Terminá antes los pedidos en curso que dependan de ellos.`,
      confirmLabel: "Guardar cambios",
      onConfirm: guardar,
    });
  }

  if (estado === "cargando") {
    return <div className="flex items-center gap-2 p-4 text-[13px] text-white/60" role="status"><Spinner /> Cargando módulos…</div>;
  }
  if (estado === "error") {
    return (
      <EmptyState
        title="No pudimos cargar los módulos"
        description="Revisá la conexión y volvé a intentar."
        action={<button type="button" onClick={() => void cargar()} className="min-h-10 border border-white/15 px-4 text-[13px] font-semibold hover:bg-white/[0.06]">Reintentar</button>}
      />
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="cari-scroll-ghost min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4 pr-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[15px] font-semibold text-white">Módulos del negocio</h2>
          <Badge tone="orange">{activos} de {MODULO_IDS.length} activos</Badge>
        </div>
        <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-white/60">
          Dejá solo lo que usa el negocio. Caja, menú, pedidos, ventas, pagos y equipo siempre están activos. Desactivar un módulo no borra datos.
        </p>

        <div role="group" aria-label="Configuraciones rápidas" className="mt-3 flex flex-wrap gap-1.5">
          {PLANTILLAS_MODULOS.map((p) => {
            const valor = modulosActivos(p.apagados);
            const on = iguales(valor, draft);
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={on}
                onClick={() => setDraft(valor)}
                className={`min-h-10 border px-3 text-[12px] font-semibold transition sm:min-h-8 ${on ? "border-[var(--color-orange)] bg-[var(--color-orange)] text-black" : "border-white/15 bg-white/[0.03] text-white/75 hover:text-white"}`}
              >
                {p.nombre}
              </button>
            );
          })}
        </div>

        <div className="mt-4 grid items-start gap-3 lg:grid-cols-3">
          {GRUPOS.map((g) => (
            <section key={g} aria-label={g}>
              <Card>
                <h3 className={`${labelClass} border-b border-white/10 px-3.5 py-2.5`}>{g}</h3>
                <ul>
                  {MODULOS.filter((m) => m.grupo === g).map((m) => (
                    <li key={m.id} className="flex items-start justify-between gap-3 border-b border-white/[0.06] px-3.5 py-3 last:border-0">
                      <div className="min-w-0">
                        <p className={`text-[13px] font-semibold ${draft[m.id] ? "text-white" : "text-white/60"}`}>{m.nombre}</p>
                        <p className="mt-0.5 text-[12px] leading-relaxed text-white/55">{draft[m.id] ? m.descripcion : m.alDesactivar}</p>
                      </div>
                      <div className="pt-0.5">
                        <Toggle checked={draft[m.id]} label={m.nombre} onChange={() => setDraft((d) => ({ ...d, [m.id]: !d[m.id] }))} />
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>
            </section>
          ))}
        </div>
      </div>

      {error && <p role="alert" className="mb-2 mr-3 border border-red-400/40 bg-red-500/10 px-3 py-2 text-[13px] text-red-200">{error}</p>}
      {!draft.delivery && draft.pedidos_web && (
        <p role="status" className="mb-2 mr-3 border border-amber-400/35 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-100/90">
          Tenés <strong>Delivery</strong> desactivado con <strong>Pedidos web</strong> activo: verificá en{" "}
          <strong>Sitio → Contenido → Operación</strong> que <strong>Retiro en local (pickup)</strong> siga encendido para que los clientes puedan completar pedidos.
        </p>
      )}
      {sucio && (
        <div className="mr-3 flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-white/10 pt-3">
          <span className="mr-auto text-[12px] text-white/60" role="status">Cambios sin guardar. Se aplican en cada pantalla al volver a abrirla.</span>
          <button type="button" disabled={guardando} onClick={() => setDraft(guardados)} className="min-h-11 border border-white/15 px-4 text-[13px] font-semibold text-white/80 hover:bg-white/[0.06] sm:min-h-10">Descartar</button>
          <button type="button" disabled={guardando} onClick={pedirGuardar} className="inline-flex min-h-11 items-center gap-2 bg-[var(--color-orange)] px-5 text-[13px] font-bold text-black transition hover:bg-[var(--color-orange-soft)] disabled:opacity-50 sm:min-h-10">
            {guardando && <Spinner />} Guardar módulos
          </button>
        </div>
      )}
      <ConfirmDialog request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}
