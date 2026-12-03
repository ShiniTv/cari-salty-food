import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { formatPrice } from "../../data/menu";
import { ESTADO_LABELS, type PedidoEstado } from "../../lib/orders";
import { SITE } from "../../data/site";
import { buildWhatsAppUrl } from "../../lib/whatsapp";
import { cartStore } from "../../lib/cart";
import {
  activeOrderStore,
  clearJustCreatedOrder,
  clearPaymentDraft,
  isTerminalPedidoEstado,
  readJustCreatedOrder,
  readPaymentDraft,
  savePaymentDraft,
  type JustCreatedOrder,
} from "../../lib/orderPersistence";
import { resolveMediaSrc } from "../../lib/img";
import { formatVes, toVes } from "../../lib/money";
import { CariIcon, CariMorphIcon } from "../ui/CariIcon";
import { DeliveryTracker } from "./DeliveryTracker";
import { PaymentSection, type LegacyPagoInfo, type UsdtRateInfo } from "./PaymentSection";
import { PedidoPortalSkeleton } from "../ui/Skeletons";
import type { MetodoPagoPublic } from "../../lib/metodosPago";
import type { SelectedModifier } from "../../lib/modificadores";

type PortalPedido = {
  codigo: string;
  estado: PedidoEstado;
  estado_label: string;
  total_estimado: number;
  total_bs: number | null;
  tasa_usd_ves: number | null;
  tasa_usdt_ves?: number | null;
  metodo_pago?: string | null;
  metodo_pago_id?: string | null;
  nombre_cliente: string | null;
  telefono: string | null;
  tipo: string | null;
  direccion: string | null;
  notas: string | null;
  items_json: {
    id?: string;
    title?: string;
    qty: number;
    price?: number;
    notes?: string;
    image?: string | null;
    modificadores?: SelectedModifier[];
    modificadoresLabels?: string[];
  }[];
  comprobante_url: boolean;
  created_at: string;
  motivo: string | null;
};

const MACRO_PHASES = [
  {
    id: "recibido",
    label: "Recibido",
    states: ["nuevo", "disponible", "no_disponible", "ajuste_pendiente"] as PedidoEstado[],
  },
  { id: "pago", label: "Pago", states: ["esperando_pago", "pago_en_revision", "pagado"] as PedidoEstado[] },
  { id: "cocina", label: "Cocina", states: ["en_preparacion"] as PedidoEstado[] },
  { id: "listo", label: "Listo", states: ["listo", "en_camino", "entregado"] as PedidoEstado[] },
];

function macroIndex(estado: PedidoEstado): number {
  const idx = MACRO_PHASES.findIndex((p) => p.states.includes(estado));
  return idx >= 0 ? idx : 0;
}

const calmCopy: Partial<Record<PedidoEstado, string>> = {
  nuevo: "El local está revisando tu pedido. Te avisamos cuando confirmen disponibilidad.",
  disponible: "Hay stock. En un momento te mostramos cómo pagar.",
  no_disponible: "No pudimos completar este pedido.",
  ajuste_pendiente: "Algunos productos no están disponibles. Elegí qué hacer con cada uno.",
  esperando_pago: "Transferí el monto y subí el comprobante acá.",
  pago_en_revision: "Recibimos tu comprobante. El local lo está revisando.",
  pagado: "Pago confirmado. Ya preparamos tu pedido.",
  en_preparacion: "Estamos preparando tu pedido.",
  listo: "¡Listo! Podés retirar o esperá el delivery.",
  en_camino: "Tu pedido va en camino.",
  entregado: "Pedido entregado. Gracias por elegir Cari.",
  cancelado: "Este pedido fue cancelado.",
};

type PortalAjuste = {
  lineas: { index: number; id: string; titulo: string; motivo: string }[];
  asked_at: string;
  sugerencias: Record<string, { id: string; titulo: string; precio: number }[]>;
};

export function PedidoPortal({ codigo }: { codigo: string }) {
  const [pedido, setPedido] = useState<PortalPedido | null>(null);
  const [pago, setPago] = useState<LegacyPagoInfo | null>(null);
  const [metodosPago, setMetodosPago] = useState<MetodoPagoPublic[]>([]);
  const [usdt, setUsdt] = useState<UsdtRateInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [errorKind, setErrorKind] = useState<"not_found" | "network" | "">("");
  const [uploading, setUploading] = useState(false);
  const [referencia, setReferencia] = useState("");
  const [uploadMsg, setUploadMsg] = useState("");
  const [justCreated, setJustCreated] = useState<JustCreatedOrder | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [ajuste, setAjuste] = useState<PortalAjuste | null>(null);
  const fileId = useId();

  useEffect(() => {
    const draft = readPaymentDraft(codigo);
    if (draft?.referencia) {
      setReferencia(draft.referencia);
    }
    setJustCreated(readJustCreatedOrder(codigo));
  }, [codigo]);

  const handleReferenciaChange = useCallback(
    (val: string) => {
      setReferencia(val);
      savePaymentDraft(codigo, { referencia: val });
    },
    [codigo],
  );

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/pedidos/${encodeURIComponent(codigo)}`);
      const data = await res.json();
      if (!res.ok || !data.ok) {
        if (res.status === 404) {
          activeOrderStore.clearIfMatches(codigo);
          clearPaymentDraft(codigo);
          clearJustCreatedOrder(codigo);
          setJustCreated(null);
        }
        setErrorKind(res.status === 404 ? "not_found" : "network");
        setError(data.error || (res.status === 404 ? "Pedido no encontrado" : "No se pudo consultar el pedido"));
        setPedido(null);
        return;
      }
      const loaded = data.pedido as PortalPedido;
      setPedido(loaded);
      setAjuste((data.ajuste as PortalAjuste | null) ?? null);
      setPago(data.pago);
      setMetodosPago(Array.isArray(data.metodos_pago) ? data.metodos_pago : []);
      setUsdt(data.usdt ?? null);
      setError("");
      setErrorKind("");

      if (isTerminalPedidoEstado(loaded.estado)) {
        activeOrderStore.clearIfMatches(loaded.codigo);
        clearPaymentDraft(loaded.codigo);
        clearJustCreatedOrder(loaded.codigo);
        setJustCreated(null);
      } else {
        activeOrderStore.save({
          codigo: loaded.codigo,
          estado: loaded.estado,
          estado_label: ESTADO_LABELS[loaded.estado] || loaded.estado_label,
          total: loaded.total_estimado,
        });
        if (loaded.estado !== "nuevo") {
          clearJustCreatedOrder(loaded.codigo);
          setJustCreated(null);
        }
      }
    } catch {
      setErrorKind("network");
      setError("No se pudo conectar para cargar el pedido. Revisá tu señal e intentá de nuevo.");
    } finally {
      setLoading(false);
    }
  }, [codigo]);

  const isTerminal = isTerminalPedidoEstado(pedido?.estado);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (isTerminal) return;
    const id = window.setInterval(() => {
      if (!document.hidden) void load();
    }, 12_000);
    return () => window.clearInterval(id);
  }, [load, isTerminal]);

  async function onUpload(e: FormEvent<HTMLFormElement>, metodoPagoId: string | null) {
    e.preventDefault();
    const form = e.currentTarget;
    const input = form.elements.namedItem("file") as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) {
      setUploadMsg("Elegí un archivo");
      return;
    }
    setUploading(true);
    setUploadMsg("");
    try {
      const body = new FormData();
      body.append("file", file);
      body.append("referencia", referencia);
      if (metodoPagoId) body.append("metodo_pago_id", metodoPagoId);
      const res = await fetch(`/api/pedidos/${encodeURIComponent(codigo)}/comprobante`, {
        method: "POST",
        body,
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setUploadMsg(data.error || "No se pudo subir");
      } else {
        clearPaymentDraft(codigo);
        setReferencia("");
        setUploadMsg("Comprobante enviado");
        await load();
      }
    } catch {
      setUploadMsg("Error de red al subir");
    }
    setUploading(false);
  }

  async function copyOrderCode(codeToCopy: string) {
    try {
      await navigator.clipboard.writeText(codeToCopy);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  }

  if (loading) {
    return <PedidoPortalSkeleton />;
  }

  if (error || !pedido) {
    const isNetwork = errorKind === "network";
    return (
      <div className="mx-auto w-[var(--container)] max-w-lg py-16 text-center">
        <p className="font-script text-2xl leading-none text-[var(--color-orange)]">cari</p>
        <p className="mt-6 font-display text-2xl uppercase text-white">
          {isNetwork ? "Sin conexión" : "Pedido no encontrado"}
        </p>
        <p className="mx-auto mt-3 max-w-sm text-[15px] leading-relaxed text-white/55">
          {error || "Revisá el código e intentá de nuevo."}
        </p>
        <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
          {isNetwork && (
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                void load();
              }}
              className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-cta)] bg-[var(--color-orange)] px-6 text-[14px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)]"
            >
              Reintentar
            </button>
          )}
          <a
            href="/menu"
            className={`inline-flex min-h-11 items-center justify-center rounded-[var(--radius-cta)] px-6 text-[14px] font-medium transition ${
              isNetwork
                ? "border border-white/15 text-white/80 hover:border-white/30 hover:text-white"
                : "bg-[var(--color-orange)] text-black hover:bg-[var(--color-orange-soft)]"
            }`}
          >
            Ir al menú
          </a>
          <a
            href={SITE.whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center justify-center px-4 text-[14px] font-medium text-white/60 transition hover:text-white"
          >
            Hablar con el local
          </a>
        </div>
      </div>
    );
  }

  const estado = pedido.estado;
  const canPay = estado === "esperando_pago" || estado === "pago_en_revision";
  const shareUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/pedido/${pedido.codigo}`
      : `/pedido/${pedido.codigo}`;

  return (
    <div className="mx-auto w-[var(--container)] max-w-lg pb-16">
      <header className="text-center">
        <p className="font-script text-2xl leading-none text-[var(--color-orange)]">cari</p>
        <p className="mt-3 text-[12px] font-medium uppercase tracking-[0.16em] text-white/40">Pedido</p>
        <div className="mt-2 inline-flex items-center justify-center gap-2">
          <h1 className="font-display text-[2rem] uppercase tracking-wide text-white">{pedido.codigo}</h1>
          <button
            type="button"
            onClick={() => void copyOrderCode(pedido.codigo)}
            aria-label={`Copiar código ${pedido.codigo}`}
            className="inline-flex min-h-9 items-center gap-1 rounded-[var(--radius-chip)] border border-white/15 bg-white/[0.04] px-2.5 text-[11px] font-medium text-white/70 transition hover:border-white/30 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
          >
            <CariMorphIcon from="copy" to="check" active={copiedCode} size={13} />
            {copiedCode ? "Copiado" : "Copiar"}
          </button>
        </div>
        <div>
          <p className="mt-3 inline-flex rounded-[var(--radius-cta)] bg-[var(--color-border)] px-4 py-1.5 text-[13px] font-medium text-white/80">
            {ESTADO_LABELS[estado] || pedido.estado_label}
          </p>
        </div>
        <p className="mx-auto mt-4 max-w-sm text-[15px] leading-relaxed text-white/55">
          {estado === "no_disponible" && pedido.motivo
            ? pedido.motivo
            : calmCopy[estado] || pedido.estado_label}
        </p>
      </header>

      {justCreated && (
        <section
          aria-label="Pedido confirmado"
          className="mt-6 border border-[var(--color-orange)]/35 bg-[var(--color-orange)]/10 px-4 py-3.5"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-white">Pedido enviado y guardado</p>
              <p className="mt-1 text-[12px] leading-relaxed text-white/70">
                Podés recargar o cambiar de app sin perderlo. Si querés, avisá al local por WhatsApp.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                clearJustCreatedOrder(pedido.codigo);
                setJustCreated(null);
              }}
              aria-label="Cerrar aviso de confirmación"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center text-white/60 transition hover:text-white"
            >
              <CariIcon name="x" size={14} />
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <a
              href={buildWhatsAppUrl(justCreated.items, {
                nombre: justCreated.nombre || pedido.nombre_cliente || undefined,
                telefono: justCreated.telefono || undefined,
                notas: justCreated.notas,
                tipo: justCreated.tipo,
                codigo: pedido.codigo,
                portalUrl: shareUrl,
                usdVes: pedido.tasa_usd_ves ?? undefined,
              })}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                window.dispatchEvent(
                  new CustomEvent("cari:analytics", {
                    detail: { event: "pedido_aviso_whatsapp", codigo: pedido.codigo },
                  }),
                );
              }}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-[var(--radius-cta)] bg-[var(--color-orange)] px-4 text-[13px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)]"
            >
              <CariIcon name="chat" size={14} />
              Avisar por WhatsApp
            </a>
          </div>
        </section>
      )}

      {estado !== "no_disponible" && estado !== "cancelado" && (
        <ol className="mt-8 grid grid-cols-4 gap-2" aria-label="Progreso del pedido">
          {MACRO_PHASES.map((phase, idx) => {
            const current = macroIndex(estado);
            const done = idx <= current;
            const active = idx === current;
            return (
              <li key={phase.id} className="flex flex-col items-center gap-2">
                <span
                  className={`h-1 w-full rounded-[1px] transition-colors ${
                    done ? "bg-[var(--color-orange)]" : "bg-white/10"
                  } ${active ? "ring-1 ring-[var(--color-orange)]/35" : ""}`}
                  aria-hidden="true"
                />
                <span className={`text-[10px] font-bold uppercase tracking-[0.12em] ${done ? "text-white/70" : "text-white/30"}`}>
                  {phase.label}
                </span>
              </li>
            );
          })}
        </ol>
      )}

      {estado === "en_camino" && pedido.tipo === "delivery" && (
        <div className="mt-8">
          <DeliveryTracker codigo={pedido.codigo} />
        </div>
      )}

      {estado === "ajuste_pendiente" && ajuste && (
        <AjustePanel
          codigo={pedido.codigo}
          ajuste={ajuste}
          onDone={() => void load()}
        />
      )}

      <div className="mt-10 space-y-6">
        <section>
          <div className="flex items-end justify-between gap-3 border-b border-white/[0.08] pb-3">
            <div>
              <p className="text-[12px] text-white/40">Total</p>
              <p className="mt-1 font-display text-[1.75rem] tabular-nums text-white">
                {formatPrice(pedido.total_estimado)}
              </p>
              {pedido.total_bs != null && (
                <p className="mt-0.5 text-[13px] tabular-nums text-white/55">
                  ≈ {formatVes(pedido.total_bs)} Bs
                  {pedido.tasa_usd_ves != null && (
                    <span className="ml-1 text-[11px] text-white/35">@ {formatVes(pedido.tasa_usd_ves)}</span>
                  )}
                </p>
              )}
            </div>
            <p className="pb-1 text-[12px] text-white/35">
              {pedido.tipo === "delivery" ? "Delivery" : pedido.tipo === "local" ? "En local" : "Pick-up"}
              {pedido.nombre_cliente ? ` · ${pedido.nombre_cliente}` : ""}
            </p>
          </div>
          <ul className="mt-3 divide-y divide-white/[0.06]">
            {(Array.isArray(pedido.items_json) ? pedido.items_json : []).map((line, idx) => {
              const rawImg = line.image || undefined;
              const img = resolveMediaSrc(rawImg);
              return (
                <li key={idx} className="flex items-center gap-3 py-2.5 text-[14px]">
                  {img ? (
                    <img
                      src={img}
                      alt=""
                      loading="lazy"
                        className="h-11 w-11 shrink-0 rounded-[var(--radius-sm)] object-cover bg-white/5 ring-1 ring-white/10"
                    />
                  ) : (
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-white/5 text-white/30 ring-1 ring-white/10">
                      <CariIcon name="bag" size={20} />
                    </span>
                  )}
                  <span className="flex-1 text-white/75">
                    <span className="block">{line.qty}× {line.title || "ítem"}</span>
                    {line.modificadoresLabels && line.modificadoresLabels.length > 0 && (
                      <span className="mt-0.5 block text-[12px] text-white/65">
                        {line.modificadoresLabels.join(" · ")}
                      </span>
                    )}
                    {line.notes && (
                      <span className="mt-0.5 block text-[12px] italic text-white/60">{line.notes}</span>
                    )}
                  </span>
                  {line.price != null && (
                    <span className="shrink-0 text-right">
                      <span className="block tabular-nums text-white/80">
                        {formatPrice(line.price * line.qty)}
                      </span>
                      {pedido.tasa_usd_ves != null && line.price != null && (
                        <span className="block text-[11px] tabular-nums text-white/55">
                          ≈ {formatVes(toVes(line.price * line.qty, pedido.tasa_usd_ves))} Bs
                        </span>
                      )}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          {pedido.direccion && (
            <p className="mt-3 text-[13px] text-white/65">Dir: {pedido.direccion}</p>
          )}
        </section>

        {canPay && (metodosPago.length > 0 || pago) ? (
          <PaymentSection
            codigo={pedido.codigo}
            estado={estado}
            totalUsd={pedido.total_estimado}
            totalBs={pedido.total_bs}
            tasaBcv={pedido.tasa_usd_ves}
            usdt={usdt}
            metodos={metodosPago}
            savedMetodoId={pedido.metodo_pago_id ?? null}
            legacyPago={pago}
            hasComprobante={pedido.comprobante_url}
            fileId={fileId}
            referencia={referencia}
            onReferenciaChange={handleReferenciaChange}
            uploading={uploading}
            uploadMsg={uploadMsg}
            onUpload={(e, metodoPagoId) => void onUpload(e, metodoPagoId)}
          />
        ) : canPay ? (
          <section
            aria-label="Coordinación de pago"
            className="border border-amber-400/25 bg-amber-500/5 px-4 py-5 text-center sm:px-5"
          >
            <p className="text-[14px] font-medium text-amber-100">
              Coordiná el pago directo con el local
            </p>
            <p className="mt-1.5 text-[13px] text-white/60">
              Por ahora no hay cuentas digitales publicadas. Escribinos por WhatsApp indicando tu código{" "}
              <strong className="font-mono text-white">{pedido.codigo}</strong>.
            </p>
            <a
              href={buildWhatsAppUrl([], {
                codigo: pedido.codigo,
                portalUrl: shareUrl,
                nombre: pedido.nombre_cliente || undefined,
              })}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 inline-flex min-h-11 items-center justify-center rounded-[var(--radius-cta)] bg-[var(--color-orange)] px-5 text-[14px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)]"
            >
              Pedir datos por WhatsApp
            </a>
          </section>
        ) : null}

        <div className="flex flex-col gap-2 sm:flex-row">
          {Array.isArray(pedido.items_json) && pedido.items_json.some((i) => i.id) && (
            <button
              type="button"
              onClick={() => {
                for (const line of pedido.items_json) {
                  if (!line.id) continue;
                  cartStore.add({
                    id: line.id,
                    title: line.title || line.id,
                    price: Number(line.price) || 0,
                    qty: Math.max(1, Number(line.qty) || 1),
                    notes: line.notes,
                    image: line.image || undefined,
                    modificadores: line.modificadores,
                    modificadoresLabels: line.modificadoresLabels,
                  });
                }
                window.location.href = "/menu";
              }}
              className="flex min-h-11 flex-1 items-center justify-center rounded-[var(--radius-cta)] bg-[var(--color-orange)] px-4 text-[14px] font-bold text-black transition hover:bg-[var(--color-orange-soft)]"
            >
              Repetir pedido
            </button>
          )}
          <a
            href={buildWhatsAppUrl([], {
              codigo: pedido.codigo,
              portalUrl: shareUrl,
              nombre: pedido.nombre_cliente || undefined,
              telefono: pedido.telefono || undefined,
            })}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-11 flex-1 items-center justify-center rounded-[var(--radius-cta)] border border-white/12 text-[14px] font-medium text-white/70 transition hover:text-white"
          >
            Compartir por WhatsApp
          </a>
          <a
            href={SITE.whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-11 flex-1 items-center justify-center rounded-[var(--radius-cta)] text-[14px] font-medium text-white/45 transition hover:text-white/70"
          >
            Hablar con el local
          </a>
        </div>
      </div>
    </div>
  );
}

function AjustePanel({
  codigo,
  ajuste,
  onDone,
}: {
  codigo: string;
  ajuste: PortalAjuste;
  onDone: () => void;
}) {
  type Decision =
    | { kind: "quitar" }
    | { kind: "sustituir"; id: string; titulo: string; precio: number };

  const [decisions, setDecisions] = useState<Record<number, Decision>>(() => {
    const init: Record<number, Decision> = {};
    for (const line of ajuste.lineas) init[line.index] = { kind: "quitar" };
    return init;
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  async function submit(accion: "responder" | "cancelar") {
    setBusy(true);
    setMsg("");
    try {
      let body: unknown;
      if (accion === "cancelar") {
        body = { accion: "cancelar" };
      } else {
        const quitar: number[] = [];
        const sustituir: { index: number; id: string; qty: number }[] = [];
        for (const line of ajuste.lineas) {
          const d = decisions[line.index] ?? { kind: "quitar" as const };
          if (d.kind === "quitar") quitar.push(line.index);
          else sustituir.push({ index: line.index, id: d.id, qty: 1 });
        }
        if (sustituir.length === 0) {
          body = { accion: "quitar", indices: quitar };
        } else {
          body = {
            accion: "sustituir",
            quitar: quitar.length ? quitar : undefined,
            sustituir,
          };
        }
      }

      const res = await fetch(`/api/pedidos/${encodeURIComponent(codigo)}/ajuste`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setMsg(data?.error || "No pudimos guardar tu respuesta");
        setBusy(false);
        return;
      }
      onDone();
    } catch {
      setMsg("Error de red. Reintentá.");
    }
    setBusy(false);
  }

  return (
    <section
      aria-label="Cambios pendientes"
      className="mt-8 border border-[var(--color-orange)]/30 bg-[var(--color-orange)]/[0.07] px-4 py-4"
    >
      <p className="text-[13px] font-semibold text-white">Productos a revisar</p>
      <p className="mt-1 text-[12px] leading-relaxed text-white/60">
        El local marcó estos ítems. Podés quitarlos, elegir un reemplazo o cancelar el pedido.
      </p>
      <ul className="mt-4 space-y-4">
        {ajuste.lineas.map((line) => {
          const suggestions = ajuste.sugerencias[String(line.index)] ?? [];
          const decision = decisions[line.index] ?? { kind: "quitar" as const };
          return (
            <li key={line.index} className="border-t border-white/10 pt-3 first:border-0 first:pt-0">
              <p className="text-[14px] text-white/85">{line.titulo}</p>
              <p className="mt-0.5 text-[12px] text-amber-200/80">{line.motivo}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setDecisions((prev) => ({ ...prev, [line.index]: { kind: "quitar" } }))
                  }
                  className={`min-h-9 border px-3 text-[12px] font-medium transition ${
                    decision.kind === "quitar"
                      ? "border-[var(--color-orange)] bg-[var(--color-orange)]/15 text-white"
                      : "border-white/12 text-white/55 hover:text-white"
                  }`}
                >
                  Quitar
                </button>
                {suggestions.map((s) => {
                  const active = decision.kind === "sustituir" && decision.id === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() =>
                        setDecisions((prev) => ({
                          ...prev,
                          [line.index]: {
                            kind: "sustituir",
                            id: s.id,
                            titulo: s.titulo,
                            precio: s.precio,
                          },
                        }))
                      }
                      className={`min-h-9 border px-3 text-[12px] font-medium transition ${
                        active
                          ? "border-[var(--color-orange)] bg-[var(--color-orange)]/15 text-white"
                          : "border-white/12 text-white/55 hover:text-white"
                      }`}
                    >
                      {s.titulo} · {formatPrice(s.precio)}
                    </button>
                  );
                })}
              </div>
            </li>
          );
        })}
      </ul>
      {msg && <p className="mt-3 text-[12px] text-red-300">{msg}</p>}
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          disabled={busy}
          onClick={() => void submit("responder")}
          className="flex min-h-11 flex-1 items-center justify-center rounded-[var(--radius-cta)] bg-[var(--color-orange)] text-[14px] font-bold text-black transition hover:bg-[var(--color-orange-soft)] disabled:opacity-50"
        >
          {busy ? "Guardando…" : "Confirmar cambios"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void submit("cancelar")}
          className="flex min-h-11 flex-1 items-center justify-center rounded-[var(--radius-cta)] border border-white/15 text-[14px] font-medium text-white/65 transition hover:text-white disabled:opacity-50"
        >
          Cancelar pedido
        </button>
      </div>
    </section>
  );
}
