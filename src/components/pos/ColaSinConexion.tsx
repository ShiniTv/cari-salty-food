import { useCallback, useEffect, useRef, useState } from "react";
import {
  esClaveCola,
  guardarPedidoCola,
  leerCola,
  leerPedidoCola,
  quitarPedidoCola,
  requiereRevision,
  sincronizarCola,
  type PedidoEnCola,
  type ResultadoEnvio,
} from "../../lib/posCola";
import { labelMetodoPago, TIPO_LABELS } from "../../lib/pos";
import { printPedidoTicket } from "../../lib/printTicket";
import { useBrand } from "../../lib/useBrand";
import { ConfirmDialog, type ConfirmRequest } from "../gm/ConfirmDialog";
import { Badge, Spinner } from "../gm/ui";
import { CariIcon } from "../ui/CariIcon";
import type { Conexion } from "../staff/EstadoConexion";
import { itemCountLabel, usd } from "./types";

const REINTENTO_MS = 20_000;

export function useColaPos({
  userId,
  conexion,
  pausada,
  enviar,
  onEnviados,
}: {
  userId: string;
  conexion: Conexion;
  pausada: boolean;
  enviar: (item: PedidoEnCola) => Promise<ResultadoEnvio>;
  onEnviados: (codigos: string[]) => void;
}) {
  const [cola, setCola] = useState<PedidoEnCola[]>(() => leerCola(userId));
  const [sincronizando, setSincronizando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const enCurso = useRef(false);
  const proximo = useRef(0);
  const activa = useRef(false);
  const callbacks = useRef({ enviar, onEnviados });
  callbacks.current = { enviar, onEnviados };

  const refrescar = useCallback(() => setCola(leerCola(userId)), [userId]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => { if (esClaveCola(e.key, userId)) refrescar(); };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [userId, refrescar]);

  useEffect(() => {
    activa.current = conexion === "online" && !pausada;
    return () => { activa.current = false; };
  }, [conexion, pausada]);

  const sincronizar = useCallback(async (manual = false) => {
    if (enCurso.current || !activa.current) return;
    if (!manual && Date.now() < proximo.current) return;
    if (!leerCola(userId).some((i) => !requiereRevision(i))) return;
    enCurso.current = true;
    setSincronizando(true);
    const run = () => sincronizarCola(userId, (item) => callbacks.current.enviar(item), {
      seguir: () => activa.current,
      onCambio: refrescar,
    });
    try {
      const resumen = navigator.locks ? await navigator.locks.request(`pos-cola:${userId}`, run) : await run();
      if (resumen.enviados.length) callbacks.current.onEnviados(resumen.enviados.map((e) => e.codigo));
      if (resumen.detenido) {
        proximo.current = Date.now() + REINTENTO_MS;
        setAviso(resumen.detenido.error);
      } else {
        proximo.current = 0;
        setAviso(null);
      }
    } finally {
      enCurso.current = false;
      setSincronizando(false);
      refrescar();
    }
  }, [userId, refrescar]);

  const hayListos = cola.some((i) => !requiereRevision(i));
  useEffect(() => {
    if (conexion !== "online" || pausada || !hayListos) return;
    void sincronizar();
    const t = window.setInterval(() => void sincronizar(), 5_000);
    return () => window.clearInterval(t);
  }, [conexion, pausada, hayListos, sincronizar]);

  const reintentar = useCallback((clave: string) => {
    const item = leerPedidoCola(userId, clave);
    if (!item) return refrescar();
    const totalActual = item.rechazo?.totalActual;
    guardarPedidoCola(userId, {
      ...item,
      rechazo: null,
      aprobado: true,
      ...(totalActual !== undefined ? { totalAceptado: totalActual } : {}),
    });
    refrescar();
    void sincronizar(true);
  }, [userId, refrescar, sincronizar]);

  const descartar = useCallback((clave: string) => {
    if (enCurso.current) return;
    quitarPedidoCola(userId, clave);
    refrescar();
  }, [userId, refrescar]);

  return { cola, sincronizando, aviso, refrescar, sincronizar, reintentar, descartar };
}

const btn =
  "inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 border border-white/15 px-2.5 text-[12px] font-semibold text-white/85 transition hover:bg-white/[0.06] hover:text-white disabled:opacity-40 sm:min-h-8";

const hora = (ms: number) => new Date(ms).toLocaleTimeString("es-VE", { hour: "2-digit", minute: "2-digit" });

export function ColaSinConexion({
  estado,
  conexion,
}: {
  estado: ReturnType<typeof useColaPos>;
  conexion: Conexion;
}) {
  const brand = useBrand();
  const [abierta, setAbierta] = useState(false);
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);
  const { cola, sincronizando, aviso } = estado;
  if (cola.length === 0) return <ConfirmDialog request={confirmReq} onClose={() => setConfirmReq(null)} />;

  const revisar = cola.filter((i) => requiereRevision(i)).length;
  const listos = cola.length - revisar;
  const online = conexion === "online";

  const imprimir = (i: PedidoEnCola) => {
    const p = i.payload as Record<string, string | boolean | null | undefined>;
    const str = (v: unknown) => (typeof v === "string" ? v : null);
    printPedidoTicket({
      brand,
      codigo: i.referencia,
      createdAt: new Date(i.creadoAt).toISOString(),
      tipo: i.tipo,
      retiroTercero: p.retiro_tercero === true,
      repartoModo: str(p.reparto_modo),
      mesa: str(p.mesa),
      cliente: str(p.nombre_cliente),
      telefono: str(p.telefono),
      direccion: str(p.direccion),
      notas: ["Pedido tomado sin conexión", str(p.notas)].filter(Boolean).join(" · "),
      lines: i.lines,
      totalUsd: i.total,
    }, "comanda");
  };

  return (
    <section aria-label="Pedidos guardados sin conexión" className="shrink-0 border border-white/12 bg-white/[0.03] text-[13px]">
      <div className="flex flex-wrap items-center gap-2 px-3 py-1.5">
        <button
          type="button"
          aria-expanded={abierta}
          onClick={() => setAbierta((v) => !v)}
          className="flex min-h-10 min-w-0 flex-1 flex-wrap items-center gap-2 text-left sm:min-h-8"
        >
          <CariIcon name="down" size={14} className={`shrink-0 text-white/55 transition ${abierta ? "rotate-180" : ""}`} />
          <span className="font-semibold" role="status">
            {cola.length === 1 ? "1 pedido sin enviar" : `${cola.length} pedidos sin enviar`}
          </span>
          {revisar > 0 && <Badge tone="red">{revisar} por revisar</Badge>}
          <span className="text-[12px] text-white/60">
            {sincronizando
              ? "Enviando…"
              : aviso && online
                ? aviso
                : listos > 0 && !online
                  ? "Se envían solos cuando vuelva la conexión."
                  : ""}
          </span>
          {sincronizando && <Spinner />}
        </button>
        {online && listos > 0 && !sincronizando && (
          <button type="button" className={btn} onClick={() => void estado.sincronizar(true)}>Enviar ahora</button>
        )}
      </div>

      {abierta && (
        <ul className="cari-scroll-ghost max-h-[32dvh] overflow-y-auto overscroll-contain border-t border-white/10 pr-2">
          {cola.map((i) => {
            const count = i.lines.reduce((s, l) => s + l.qty, 0);
            const pendienteRevision = requiereRevision(i);
            const nuevoTotal = i.rechazo?.totalActual;
            return (
              <li key={i.clave} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-white/[0.06] px-3 py-2 last:border-0">
                <div className="min-w-[12rem] flex-1">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold tabular-nums">{i.referencia}</span>
                    <span className="text-white/75">{[hora(i.creadoAt), TIPO_LABELS[i.tipo], i.destino].filter(Boolean).join(" · ")}</span>
                    <span className="font-semibold tabular-nums text-[var(--color-orange)]">{usd(i.total)}</span>
                    <Badge tone={i.cobrado ? "green" : "orange"}>{i.cobrado ? labelMetodoPago(i.metodoPago) || "Cobrado" : "Sin cobrar"}</Badge>
                  </p>
                  <p className="mt-0.5 text-[12px] text-white/60">
                    {itemCountLabel(count)}: {i.lines.map((l) => `${l.qty}× ${l.title}`).join(", ")}
                  </p>
                  {pendienteRevision && (
                    <p className="mt-1 text-[12px] text-red-300">
                      {i.rechazo
                        ? nuevoTotal !== undefined
                          ? `${i.rechazo.error}: antes ${usd(i.totalAceptado ?? i.total)}, ahora ${usd(nuevoTotal)}.${i.cobrado ? " Revisá la diferencia con lo cobrado." : ""}`
                          : i.rechazo.error
                        : "Tiene más de 12 horas. Confirmá que todavía hay que registrarlo."}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {pendienteRevision && (
                    <button type="button" disabled={!online || sincronizando} className={btn} onClick={() => estado.reintentar(i.clave)}>
                      {nuevoTotal !== undefined ? `Aceptar ${usd(nuevoTotal)}` : i.rechazo ? "Reintentar" : "Enviar"}
                    </button>
                  )}
                  <button type="button" className={btn} onClick={() => imprimir(i)}>Comanda</button>
                  <button
                    type="button"
                    disabled={sincronizando}
                    className={btn}
                    onClick={() => setConfirmReq({
                      title: `Descartar ${i.referencia}`,
                      message: [
                        i.incierto
                          ? "Este pedido pudo haberse registrado. Revisá los pedidos existentes antes de descartarlo."
                          : "El pedido se borra de este dispositivo y no llega al sistema.",
                        i.cobrado ? `Figura cobrado por ${usd(i.total)}.` : "",
                      ].filter(Boolean).join(" "),
                      confirmLabel: "Descartar",
                      danger: true,
                      onConfirm: () => estado.descartar(i.clave),
                    })}
                  >
                    Descartar
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <ConfirmDialog request={confirmReq} onClose={() => setConfirmReq(null)} />
    </section>
  );
}
