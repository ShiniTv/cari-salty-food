import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { formatPrice } from "../../data/menu";
import { ESTADO_LABELS, type PedidoEstado } from "../../lib/orders";
import { SITE } from "../../data/site";
import { buildWhatsAppUrl } from "../../lib/whatsapp";
import { resolveMediaSrc } from "../../lib/img";
import { formatVes, toVes } from "../../lib/money";
import { CariIcon } from "../ui/CariIcon";
import { DeliveryTracker } from "./DeliveryTracker";

type PortalPedido = {
  codigo: string;
  estado: PedidoEstado;
  estado_label: string;
  total_estimado: number;
  total_bs: number | null;
  tasa_usd_ves: number | null;
  nombre_cliente: string | null;
  telefono: string | null;
  tipo: string | null;
  direccion: string | null;
  notas: string | null;
  items_json: { title?: string; qty: number; price?: number; image?: string | null }[];
  comprobante_url: boolean;
  created_at: string;
  motivo: string | null;
};

type PagoInfo = {
  titular: string;
  pago_movil: string;
  banco: string;
  instrucciones: string;
};

const MACRO_PHASES = [
  { id: "recibido", label: "Recibido", states: ["nuevo", "disponible", "no_disponible"] as PedidoEstado[] },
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
  esperando_pago: "Transferí el monto y subí el comprobante acá.",
  pago_en_revision: "Recibimos tu comprobante. El local lo está revisando.",
  pagado: "Pago confirmado. Ya preparamos tu pedido.",
  en_preparacion: "Estamos preparando tu pedido.",
  listo: "¡Listo! Podés retirar o esperá el delivery.",
  en_camino: "Tu pedido va en camino.",
  entregado: "Pedido entregado. Gracias por elegir Cari.",
  cancelado: "Este pedido fue cancelado.",
};

export function PedidoPortal({ codigo }: { codigo: string }) {
  const [pedido, setPedido] = useState<PortalPedido | null>(null);
  const [pago, setPago] = useState<PagoInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [referencia, setReferencia] = useState("");
  const [uploadMsg, setUploadMsg] = useState("");
  const fileId = useId();

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/pedidos/${encodeURIComponent(codigo)}`);
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "Pedido no encontrado");
        setPedido(null);
        return;
      }
      setPedido(data.pedido);
      setPago(data.pago);
      setError("");
    } catch {
      setError("No se pudo cargar el pedido");
    } finally {
      setLoading(false);
    }
  }, [codigo]);

  const isTerminal =
    pedido?.estado === "entregado" ||
    pedido?.estado === "cancelado" ||
    pedido?.estado === "no_disponible";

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

  async function onUpload(e: FormEvent<HTMLFormElement>) {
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
      const res = await fetch(`/api/pedidos/${encodeURIComponent(codigo)}/comprobante`, {
        method: "POST",
        body,
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setUploadMsg(data.error || "No se pudo subir");
      } else {
        setUploadMsg("Comprobante enviado");
        await load();
      }
    } catch {
      setUploadMsg("Error de red al subir");
    }
    setUploading(false);
  }

  if (loading) {
    return (
      <div className="mx-auto flex w-[var(--container)] max-w-lg flex-col items-center py-20 text-center" role="status" aria-live="polite">
        <span className="inline-block h-8 w-8 animate-spin rounded-full border-2 border-white/15 border-t-[var(--color-orange)]" aria-hidden="true" />
        <p className="mt-4 text-[15px] text-white/55">Cargando pedido…</p>
      </div>
    );
  }

  if (error || !pedido) {
    return (
      <div className="mx-auto w-[var(--container)] max-w-lg py-16 text-center">
        <p className="font-script text-2xl leading-none text-[var(--color-orange)]">cari</p>
        <p className="mt-6 font-display text-2xl uppercase text-white">Pedido no encontrado</p>
        <p className="mx-auto mt-3 max-w-sm text-[15px] leading-relaxed text-white/50">
          {error || "Revisá el código e intentá de nuevo."}
        </p>
        <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
          <a
            href="/menu"
            className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-cta)] bg-[var(--color-orange)] px-6 text-[14px] font-medium text-black transition hover:bg-[var(--color-orange-soft)]"
          >
            Ir al menú
          </a>
          <a
            href={SITE.whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center justify-center px-4 text-[14px] font-medium text-white/55 transition hover:text-white"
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
        <h1 className="mt-2 font-display text-[2rem] uppercase tracking-wide text-white">{pedido.codigo}</h1>
        <p className="mt-3 inline-flex rounded-[var(--radius-cta)] bg-[var(--color-border)] px-4 py-1.5 text-[13px] font-medium text-white/80">
          {ESTADO_LABELS[estado] || pedido.estado_label}
        </p>
        <p className="mx-auto mt-4 max-w-sm text-[15px] leading-relaxed text-white/55">
          {estado === "no_disponible" && pedido.motivo
            ? pedido.motivo
            : calmCopy[estado] || pedido.estado_label}
        </p>
      </header>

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
                    {line.qty}× {line.title || "ítem"}
                  </span>
                  {line.price != null && (
                    <span className="text-right">
                      <span className="block tabular-nums text-white/50">
                        {formatPrice(line.price * line.qty)}
                      </span>
                      {pedido.tasa_usd_ves != null && line.price != null && (
                        <span className="block text-[11px] tabular-nums text-white/30">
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
            <p className="mt-3 text-[13px] text-white/45">Dir: {pedido.direccion}</p>
          )}
        </section>

        {canPay && pago && (
          <section className="rounded-[var(--radius-lg)] bg-[var(--color-bg-elevated)] px-5 py-5">
            <h2 className="font-display text-lg uppercase text-white">Datos de pago</h2>
            <dl className="mt-4 space-y-3 text-[14px]">
              <div>
                <dt className="text-[12px] text-white/40">Titular</dt>
                <dd className="mt-0.5 text-white">{pago.titular}</dd>
              </div>
              {pago.pago_movil && (
                <div>
                  <dt className="text-[12px] text-white/40">Pago Móvil</dt>
                  <dd className="mt-0.5 font-medium text-[var(--color-orange)]">{pago.pago_movil}</dd>
                </div>
              )}
              {pago.banco && (
                <div>
                  <dt className="text-[12px] text-white/40">Banco / transferencia</dt>
                  <dd className="mt-0.5 text-white/80">{pago.banco}</dd>
                </div>
              )}
              {pago.instrucciones && (
                <p className="text-[13px] leading-relaxed text-white/50">{pago.instrucciones}</p>
              )}
            </dl>

            {estado === "pago_en_revision" && pedido.comprobante_url ? (
              <p className="mt-5 border-t border-white/[0.08] pt-5 text-[13px] leading-relaxed text-white/55">
                Ya recibimos tu comprobante. El local lo está revisando — no hace falta volver a subir.
              </p>
            ) : null}

            {estado === "esperando_pago" ? (
              <form className="mt-5 space-y-3 border-t border-white/[0.08] pt-5" onSubmit={onUpload}>
                <label className="block">
                  <span className="text-[12px] text-white/40">Referencia (opcional)</span>
                  <input
                    value={referencia}
                    onChange={(e) => setReferencia(e.target.value)}
                    className="mt-1.5 w-full rounded-[var(--radius-md)] border-0 bg-black/40 px-4 py-3 text-[15px] text-white placeholder:text-white/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                    placeholder="Nº de referencia"
                  />
                </label>
                <label className="block">
                  <span className="text-[12px] text-white/40">Comprobante (jpg, png, pdf · máx 5MB)</span>
                  <input
                    id={fileId}
                    name="file"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    className="mt-1.5 block w-full text-[13px] text-white/70 file:mr-3 file:rounded-[var(--radius-cta)] file:border-0 file:bg-white/10 file:px-3 file:py-2 file:text-[13px] file:text-white"
                  />
                </label>
                <button
                  type="submit"
                  disabled={uploading}
                  className="flex min-h-11 w-full items-center justify-center rounded-[var(--radius-cta)] bg-[var(--color-orange)] text-[14px] font-medium text-black transition hover:bg-[var(--color-orange-soft)] disabled:opacity-60"
                >
                  {uploading ? "Subiendo…" : "Subir comprobante"}
                </button>
                {uploadMsg && (
                  <p
                    className={`text-[13px] ${
                      uploadMsg.toLowerCase().includes("enviado")
                        ? "text-emerald-300/90"
                        : "text-amber-200/90"
                    }`}
                    role="status"
                  >
                    {uploadMsg}
                  </p>
                )}
              </form>
            ) : null}
          </section>
        )}

        <div className="flex flex-col gap-2 sm:flex-row">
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
