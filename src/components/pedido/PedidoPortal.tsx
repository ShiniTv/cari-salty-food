import { businessName, currentInstallationBrand, isCleanInstallation } from "../../lib/installation";
import { useCallback, useEffect, useId, useRef, useState, type SyntheticEvent } from "react";
import { isPortalToken } from "../../lib/portalLinks";
import { fetchIdempotente } from "../../lib/idempotenciaClient";
import { formatPrice } from "../../data/menu";
import { ESTADO_LABELS, type PedidoEstado } from "../../lib/orders";
import { etiquetaEntrega } from "../../lib/entrega";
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
import { canClientePedirCambio } from "../../lib/pedidoCambio";
import { nextStepCopy } from "../../lib/pedidoEspera";
import { reviewRepeatOrder, type RepeatReview } from "../../lib/repetirPedido";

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
  retiro_tercero?: boolean | null;
  reparto_modo?: string | null;
  repartidor_asignado?: boolean | null;
  zona_id?: string | null;
  espera?: { min: number; max: number; texto: string } | null;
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
  nuevo: "El local está revisando tu pedido. Guardá este enlace para ver cuando confirmen.",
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
  const [upgradedToken, setUpgradedToken] = useState<string | null>(null);
  const accessKey = upgradedToken ?? (isPortalToken(codigo) ? codigo : null);
  const requestKey = useRef(codigo);
  const loadedCode = useRef<string | null>(null);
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
  const [cambioOpen, setCambioOpen] = useState(false);
  const [cambioMsg, setCambioMsg] = useState("");
  const [cambioBusy, setCambioBusy] = useState(false);
  const [cambioStatus, setCambioStatus] = useState("");
  const [shareCopied, setShareCopied] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [linkStatus, setLinkStatus] = useState("");
  const [repeatBusy, setRepeatBusy] = useState(false);
  const [repeatReview, setRepeatReview] = useState<RepeatReview | null>(null);
  const [repeatError, setRepeatError] = useState("");
  const fileId = useId();

  useEffect(() => {
    const draft = readPaymentDraft(codigo);
    if (draft?.referencia) {
      setReferencia(draft.referencia);
    }
    setJustCreated(readJustCreatedOrder(codigo));
  }, [codigo]);

  const localCode = pedido?.codigo ?? (isPortalToken(codigo) ? "" : codigo);

  const handleReferenciaChange = useCallback(
    (val: string) => {
      setReferencia(val);
      if (localCode) savePaymentDraft(localCode, { referencia: val });
    },
    [localCode],
  );

  const load = useCallback(async () => {
    try {
      let key = requestKey.current;
      if (!isPortalToken(key)) {
        const saved = activeOrderStore.getSnapshot();
        if (saved && saved.codigo === key.toUpperCase() && saved.portalToken && isPortalToken(saved.portalToken)) {
          key = saved.portalToken;
        }
      }
      const res = await fetch(`/api/pedidos/${encodeURIComponent(key)}`);
      const data = await res.json();
      if (!res.ok || !data.ok) {
        if (res.status === 404) {
          const saved = activeOrderStore.getSnapshot();
          const missing = !isPortalToken(key)
            ? key
            : saved?.portalToken === key
              ? saved.codigo
              : "";
          if (missing) {
            activeOrderStore.clearIfMatches(missing);
            clearPaymentDraft(missing);
            clearJustCreatedOrder(missing);
          }
          setJustCreated(null);
        }
        setErrorKind(res.status === 404 ? "not_found" : "network");
        setError(data.error || (res.status === 404 ? "Pedido no encontrado" : "No se pudo consultar el pedido"));
        setPedido(null);
        return;
      }
      const loaded = data.pedido as PortalPedido;
      const secureToken = isPortalToken(key)
        ? key
        : isPortalToken(data.portal_token)
          ? data.portal_token
          : null;
      if (secureToken) {
        requestKey.current = secureToken;
        setUpgradedToken(secureToken);
        if (!isPortalToken(codigo)) {
          window.history.replaceState(
            window.history.state,
            "",
            `/pedido/${secureToken}${window.location.search}${window.location.hash}`,
          );
        }
      }
      if (loadedCode.current !== loaded.codigo) {
        loadedCode.current = loaded.codigo;
        const draft = readPaymentDraft(loaded.codigo);
        if (draft?.referencia) setReferencia((current) => current || draft.referencia!);
        if (!isTerminalPedidoEstado(loaded.estado)) {
          setJustCreated(readJustCreatedOrder(loaded.codigo));
        }
      }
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
          ...(secureToken ? { portalToken: secureToken } : {}),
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

  async function onUpload(e: SyntheticEvent<HTMLFormElement>, metodoPagoId: string | null) {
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
      const res = await fetch(`/api/pedidos/${encodeURIComponent(requestKey.current)}/comprobante`, {
        method: "POST",
        body,
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setUploadMsg(data.error || "No se pudo subir");
      } else {
        if (localCode) clearPaymentDraft(localCode);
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

  async function sharePedido(code: string, url: string) {
    const payload = { title: `Pedido ${code}`, text: `Seguí el pedido ${code}`, url };
    try {
      if (navigator.share) {
        await navigator.share(payload);
        return;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 1800);
    } catch {
      window.open(buildWhatsAppUrl([], { codigo: code, portalUrl: url }), "_blank", "noopener,noreferrer");
    }
  }

  async function copyPortalLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setLinkCopied(true);
      setLinkStatus("");
      window.setTimeout(() => setLinkCopied(false), 1800);
    } catch {
      setLinkStatus("No se pudo copiar. Copiá el enlace desde la barra del navegador.");
    }
  }

  function applyRepeat(lines: RepeatReview["lines"]) {
    for (const line of lines) {
      cartStore.add(line);
    }
    window.location.href = "/menu";
  }

  async function startRepeat() {
    if (!pedido) return;
    setRepeatBusy(true);
    setRepeatError("");
    try {
      const res = await fetch("/api/catalog");
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || !Array.isArray(data.items)) {
        setRepeatError("No pudimos revisar el menú. Reintentá.");
        return;
      }
      const review = reviewRepeatOrder(pedido.items_json, data.items);
      if (review.issues.length > 0 || review.lines.length === 0) {
        setRepeatReview(review);
        return;
      }
      applyRepeat(review.lines);
    } catch {
      setRepeatError("No pudimos revisar el menú. Revisá tu conexión.");
    } finally {
      setRepeatBusy(false);
    }
  }

  async function submitCambio(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    setCambioBusy(true);
    setCambioStatus("");
    try {
      const res = await fetchIdempotente(`/api/pedidos/${encodeURIComponent(requestKey.current)}/cambio`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mensaje: cambioMsg }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setCambioStatus(data?.error || "No se pudo enviar el cambio");
        setCambioBusy(false);
        return;
      }
      setCambioMsg("");
      setCambioOpen(false);
      setCambioStatus("Pedido de cambio enviado. El local lo ve en caja y cocina.");
      await load();
    } catch {
      setCambioStatus("Error de red. Reintentá.");
    }
    setCambioBusy(false);
  }

  if (loading) {
    return <PedidoPortalSkeleton />;
  }

  if (error || !pedido) {
    const isNetwork = errorKind === "network";
    return (
      <div className="mx-auto w-[var(--container)] max-w-lg py-16 text-center">
        <p className="font-script text-2xl leading-none text-[var(--color-orange)]">{businessName("cari")}</p>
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
            href={isCleanInstallation() ? currentInstallationBrand()?.whatsappUrl || "/contacto" : SITE.whatsappUrl}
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
      ? `${window.location.origin}/pedido/${accessKey ?? codigo}`
      : `/pedido/${accessKey ?? codigo}`;

  return (
    <div className="mx-auto w-[var(--container)] max-w-lg pb-16">
      <header className="text-center">
        <p className="font-script text-2xl leading-none text-[var(--color-orange)]">{businessName("cari")}</p>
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
            : pedido.reparto_modo === "externo" &&
                !pedido.repartidor_asignado &&
                (estado === "listo" || estado === "en_camino")
              ? "Estamos buscando un motorizado. El envío lo pagás directo a esa persona."
              : (isCleanInstallation() && estado === "entregado" ? `Pedido entregado. Gracias por elegir ${businessName("Cari")}.` : calmCopy[estado]) || pedido.estado_label}
        </p>
        {pedido.reparto_modo === "externo" && !pedido.repartidor_asignado && estado !== "entregado" && estado !== "cancelado" && estado !== "listo" && estado !== "en_camino" && (
          <p className="mx-auto mt-2 max-w-sm text-[13px] leading-relaxed text-white/70">
            Estamos buscando un motorizado. El envío lo pagás directo a esa persona.
          </p>
        )}
        {pedido.retiro_tercero && (
          <p className="mx-auto mt-2 max-w-sm text-[13px] leading-relaxed text-white/70">
            Retiro por delivery del cliente. El local no cobra envío.
          </p>
        )}
        {pedido.espera && (
          <p className="mx-auto mt-2 max-w-sm text-[13px] leading-relaxed text-white/70">
            Tiempo orientativo: {pedido.espera.texto}
            {pedido.retiro_tercero || pedido.tipo === "pickup" ? " para retirar" : pedido.tipo === "delivery" ? " de delivery" : ""}.
            El local confirma disponibilidad primero.
          </p>
        )}
      </header>

      {!isTerminal && estado !== "no_disponible" && (
        <section className="mt-6 border border-white/10 bg-white/[0.03] px-4 py-3.5">
          <p className="text-[13px] font-semibold text-white">Siguiente paso</p>
          <p className="mt-1 text-[13px] leading-relaxed text-white/70">
            {pedido.reparto_modo === "externo" && !pedido.repartidor_asignado && (estado === "listo" || estado === "en_camino")
              ? "El pedido está listo. Cuando un motorizado lo tome, vas a ver el seguimiento acá."
              : nextStepCopy(estado)}
          </p>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => void copyPortalLink(shareUrl)}
              className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-cta)] border border-white/15 px-4 text-[13px] font-medium text-white/85 transition hover:border-white/30 hover:text-white"
            >
              {linkCopied ? "Enlace copiado" : "Copiar enlace"}
            </button>
            <a
              href={buildWhatsAppUrl(
                (Array.isArray(pedido.items_json) ? pedido.items_json : [])
                  .filter((line) => line.id)
                  .map((line) => ({
                    id: line.id as string,
                    title: line.title || (line.id as string),
                    price: Number(line.price) || 0,
                    qty: Math.max(1, Number(line.qty) || 1),
                    notes: line.notes,
                  })),
                {
                  codigo: pedido.codigo,
                  portalUrl: shareUrl,
                  nombre: pedido.nombre_cliente || undefined,
                  tipo:
                    pedido.tipo === "delivery" || pedido.tipo === "pickup" || pedido.tipo === "local"
                      ? pedido.tipo
                      : undefined,
                },
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-cta)] bg-[var(--color-orange)] px-4 text-[13px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)]"
            >
              Escribir por WhatsApp
            </a>
          </div>
          {linkStatus && (
            <p className="mt-2 text-[12px] leading-relaxed text-white/65" role="status">
              {linkStatus}
            </p>
          )}
        </section>
      )}

      {justCreated && (
        <section
          aria-label="Pedido confirmado"
          className="mt-6 border border-[var(--color-orange)]/35 bg-[var(--color-orange)]/10 px-4 py-3.5"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-white">Pedido enviado y guardado</p>
              <p className="mt-1 text-[12px] leading-relaxed text-white/70">
                El local ya tiene el pedido. Seguí el estado acá; si hace falta cambiar algo, pedilo desde esta misma pantalla.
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

      {estado === "en_camino" && pedido.tipo === "delivery" && pedido.repartidor_asignado !== false && (
        <div className="mt-8">
          <DeliveryTracker codigo={accessKey ?? codigo} />
        </div>
      )}

      {estado === "ajuste_pendiente" && ajuste && (
        <AjustePanel
          codigo={accessKey ?? codigo}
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
                  ≈ {formatVes(pedido.total_bs)} Bs{" "}
                  {pedido.tasa_usd_ves != null && (
                    <span className="text-[11px] text-white/35">@ {formatVes(pedido.tasa_usd_ves)}</span>
                  )}
                </p>
              )}
            </div>
            <p className="pb-1 text-[12px] text-white/35">
              {etiquetaEntrega(pedido)}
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
          {pedido.notas && (
            <p className="mt-3 whitespace-pre-wrap border-l-2 border-white/15 bg-white/[0.03] px-3 py-2 text-[13px] leading-relaxed text-white/70">
              {pedido.notas}
            </p>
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

        {canClientePedirCambio(estado) && (
          <section className="border border-white/10 bg-white/[0.03] px-4 py-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-white">¿Querés cambiar algo?</p>
                <p className="mt-1 text-[12px] leading-relaxed text-white/55">
                  Pedilo acá. Caja y cocina lo ven en el pedido, sin salir de la app.
                </p>
              </div>
              {!cambioOpen && (
                <button
                  type="button"
                  onClick={() => setCambioOpen(true)}
                  className="inline-flex min-h-10 shrink-0 items-center rounded-[var(--radius-cta)] border border-white/15 px-3 text-[13px] font-medium text-white/80 transition hover:border-white/30 hover:text-white"
                >
                  Pedir cambio
                </button>
              )}
            </div>
            {cambioOpen && (
              <form className="mt-3 space-y-3" onSubmit={(e) => void submitCambio(e)}>
                <label className="block">
                  <span className="sr-only">Qué querés cambiar</span>
                  <textarea
                    value={cambioMsg}
                    onChange={(e) => setCambioMsg(e.target.value)}
                    maxLength={280}
                    rows={3}
                    required
                    placeholder="Ej. sin cebolla, agregar una bebida, cambiar la dirección…"
                    className="w-full resize-y border border-white/12 bg-black/40 px-3 py-2.5 text-[14px] text-white placeholder:text-white/35 focus:border-[var(--color-orange)]/60 focus:outline-none"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="submit"
                    disabled={cambioBusy || cambioMsg.trim().length < 4}
                    className="flex min-h-11 items-center justify-center rounded-[var(--radius-cta)] bg-[var(--color-orange)] text-[14px] font-bold text-black transition hover:bg-[var(--color-orange-soft)] disabled:opacity-50"
                  >
                    {cambioBusy ? "Enviando…" : "Enviar cambio"}
                  </button>
                  <button
                    type="button"
                    disabled={cambioBusy}
                    onClick={() => {
                      setCambioOpen(false);
                      setCambioMsg("");
                    }}
                    className="flex min-h-11 items-center justify-center rounded-[var(--radius-cta)] border border-white/15 text-[14px] font-medium text-white/70 transition hover:text-white disabled:opacity-50"
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            )}
            {cambioStatus && (
              <p className="mt-3 text-[12px] leading-relaxed text-white/65" role="status">
                {cambioStatus}
              </p>
            )}
          </section>
        )}
        {!canClientePedirCambio(estado) && cambioStatus && (
          <p className="text-[12px] text-white/65" role="status">
            {cambioStatus}
          </p>
        )}

        <div className="grid grid-cols-1 gap-2">
          {repeatReview && (
            <section className="border border-white/10 bg-white/[0.03] px-4 py-3.5" aria-live="polite">
              <p className="text-[13px] font-semibold text-white">Revisá el pedido antes de repetirlo</p>
              {repeatReview.issues.length > 0 ? (
                <ul className="mt-2 space-y-1.5 text-[12px] leading-relaxed text-white/70">
                  {repeatReview.issues.map((issue) => (
                    <li key={`${issue.kind}-${issue.id}`}>{issue.detail}</li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-[12px] leading-relaxed text-white/70">
                  Ninguno de estos productos está disponible ahora.
                </p>
              )}
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {repeatReview.lines.length > 0 && (
                  <button
                    type="button"
                    onClick={() => applyRepeat(repeatReview.lines)}
                    className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-cta)] bg-[var(--color-orange)] px-4 text-[13px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)]"
                  >
                    Agregar lo disponible
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setRepeatReview(null)}
                  className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-cta)] border border-white/15 px-4 text-[13px] font-medium text-white/80 transition hover:text-white"
                >
                  Cancelar
                </button>
              </div>
            </section>
          )}
          {repeatError && (
            <p className="text-[12px] leading-relaxed text-red-300" role="alert">
              {repeatError}
            </p>
          )}
          {Array.isArray(pedido.items_json) && pedido.items_json.some((i) => i.id) && !repeatReview && (
            <button
              type="button"
              disabled={repeatBusy}
              onClick={() => void startRepeat()}
              className="flex min-h-11 w-full items-center justify-center rounded-[var(--radius-cta)] bg-[var(--color-orange)] px-4 text-[14px] font-bold text-black transition hover:bg-[var(--color-orange-soft)] disabled:opacity-60"
            >
              {repeatBusy ? "Revisando el menú…" : "Repetir pedido"}
            </button>
          )}
          <button
            type="button"
            onClick={() => void sharePedido(pedido.codigo, shareUrl)}
            className="flex min-h-11 w-full items-center justify-center rounded-[var(--radius-cta)] border border-white/12 px-4 text-[14px] font-medium text-white/80 transition hover:border-white/25 hover:text-white"
          >
            {shareCopied ? "Link copiado" : "Compartir pedido"}
          </button>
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

      const res = await fetchIdempotente(`/api/pedidos/${encodeURIComponent(codigo)}/ajuste`, {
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
