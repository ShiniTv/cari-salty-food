import { useState } from "react";
import { PortalLinkActions } from "../staff/PortalLinkActions";
import type { OpcionesAnulacion } from "../staff/ConfirmDeletePedido";
import type { PartePago } from "./CobroPanel";
import { ESTADO_LABELS, type PedidoEstado } from "../../lib/orders";
import { labelMetodoPago, nextPosStepConModulos, type MetodoPago } from "../../lib/pos";
import { useModulos } from "../../lib/useModulos";
import { etiquetaEntrega } from "../../lib/entrega";
import { CobroPanel } from "./CobroPanel";
import { printPedidoTicket } from "../../lib/printTicket";
import { useBrand } from "../../lib/useBrand";
import type { BrandConfig } from "../../lib/brand";
import { Badge, Card, EmptyState, Spinner, inputClass } from "../gm/ui";
import { MenuSelect } from "../gm/MenuSelect";
import { ConfirmDeletePedido } from "../staff/ConfirmDeletePedido";
import { ProofModal, type ProofModalData } from "../staff/ProofModal";
import { StaffTotal } from "../staff/StaffTotal";
import { CariIcon } from "../ui/CariIcon";
import { minutesAgo, orderUsdtAmount, pedidoLines, usd, type PosPedidoRow } from "./types";

/** Estados a web/mesa order can be sitting in while it waits for the counter. */
export const WEB_INBOX_ESTADOS: readonly PedidoEstado[] = [
  "nuevo",
  "ajuste_pendiente",
  "esperando_pago",
  "pago_en_revision",
  "pagado",
  "en_preparacion",
  "listo",
];

const ESTADO_TONES: Partial<Record<PedidoEstado, "orange" | "green" | "blue" | "red" | "neutral">> = {
  nuevo: "orange",
  ajuste_pendiente: "blue",
  esperando_pago: "neutral",
  pago_en_revision: "blue",
  pagado: "green",
  en_preparacion: "blue",
  listo: "green",
};

export function WebOrders({
  pedidos,
  now,
  usdVes,
  busyId,
  metodoNames,
  repartidores,
  onEstado,
  onCobrar,
  onAjuste,
  onAssign,
  onRetiro,
  onProof,
  onDelete,
}: {
  pedidos: PosPedidoRow[];
  now: number;
  usdVes: number | null;
  busyId: string | null;
  metodoNames?: Record<string, string>;
  repartidores: { user_id: string; display_name: string | null; alcance_reparto?: string | null }[];
  onEstado: (pedido: PosPedidoRow, estado: PedidoEstado, motivo?: string) => Promise<void>;
  onCobrar: (pedidos: PosPedidoRow[], metodo: MetodoPago, partes?: PartePago[]) => Promise<void>;
  onAssign: (pedido: PosPedidoRow, repartidorId: string | null) => Promise<void>;
  onRetiro: (pedido: PosPedidoRow) => Promise<void>;
  onAjuste: (
    pedido: PosPedidoRow,
    lineas: { index: number; motivo: string }[],
    marcarAgotados: boolean,
  ) => Promise<{ ok: true; waUrl?: string } | { ok: false; error: string }>;
  onProof: (pedido: PosPedidoRow) => Promise<string | null>;
  onDelete: (pedido: PosPedidoRow, opciones?: OpcionesAnulacion) => Promise<void>;
}) {
  const [activeProof, setActiveProof] = useState<ProofModalData | null>(null);
  const brand = useBrand();
  const { cocina } = useModulos();

  if (pedidos.length === 0) {
    return (
      <div className="flex h-full min-h-0 items-center justify-center">
        <EmptyState
          icon="bag"
          title={cocina ? "Nada pendiente de la web" : "No hay pedidos en curso"}
          description={cocina ? "Los pedidos que entran por la página aparecen acá al instante." : "Los pedidos que falta entregar aparecen acá."}
          className="w-full max-w-md"
        />
      </div>
    );
  }

  return (
    <div className="cari-scroll-ghost h-full min-h-0 overflow-y-auto overscroll-contain md:pr-3">
      <div className="grid auto-rows-min content-start gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {pedidos.map((pedido) => (
          <WebCard
            key={pedido.id}
            brand={brand}
            pedido={pedido}
            now={now}
            usdVes={usdVes}
            busy={busyId === pedido.id}
            metodoNames={metodoNames}
            repartidores={repartidores}
            onEstado={onEstado}
            onCobrar={onCobrar}
            onAjuste={onAjuste}
            onAssign={onAssign}
            onRetiro={onRetiro}
            onProof={onProof}
            onOpenProof={setActiveProof}
            onDelete={onDelete}
          />
        ))}
      </div>
      <ProofModal proof={activeProof} onClose={() => setActiveProof(null)} />
    </div>
  );
}

function WebCard({
  brand,
  pedido,
  now,
  usdVes,
  busy,
  metodoNames,
  repartidores,
  onEstado,
  onCobrar,
  onAjuste,
  onAssign,
  onRetiro,
  onProof,
  onOpenProof,
  onDelete,
}: {
  brand: BrandConfig;
  pedido: PosPedidoRow;
  now: number;
  usdVes: number | null;
  busy: boolean;
  metodoNames?: Record<string, string>;
  repartidores: { user_id: string; display_name: string | null; alcance_reparto?: string | null }[];
  onEstado: (pedido: PosPedidoRow, estado: PedidoEstado, motivo?: string) => Promise<void>;
  onCobrar: (pedidos: PosPedidoRow[], metodo: MetodoPago, partes?: PartePago[]) => Promise<void>;
  onAssign: (pedido: PosPedidoRow, repartidorId: string | null) => Promise<void>;
  onRetiro: (pedido: PosPedidoRow) => Promise<void>;
  onAjuste: (
    pedido: PosPedidoRow,
    lineas: { index: number; motivo: string }[],
    marcarAgotados: boolean,
  ) => Promise<{ ok: true; waUrl?: string } | { ok: false; error: string }>;
  onProof: (pedido: PosPedidoRow) => Promise<string | null>;
  onOpenProof: (proof: ProofModalData) => void;
  onDelete: (pedido: PosPedidoRow, opciones?: OpcionesAnulacion) => Promise<void>;
}) {
  const [rejecting, setRejecting] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const [selected, setSelected] = useState<Record<number, boolean>>({});
  const [motivoLinea, setMotivoLinea] = useState("No hay stock");
  const [marcarAgotados, setMarcarAgotados] = useState(true);
  const [ajusteError, setAjusteError] = useState("");
  const [waUrl, setWaUrl] = useState<string | null>(null);
  const [motivo, setMotivo] = useState("");
  const [loadingProof, setLoadingProof] = useState(false);
  const [cobrando, setCobrando] = useState(false);
  const lines = pedidoLines(pedido);
  const minutes = minutesAgo(pedido.created_at, now);
  const cuentaNombre = (pedido.metodo_pago_id && metodoNames?.[pedido.metodo_pago_id]) || null;
  const usdtAmount = orderUsdtAmount(pedido.total_bs, pedido.tasa_usdt_ves, pedido.metodo_pago);

  const modulos = useModulos();
  const primary = nextPosStepConModulos(pedido.estado, pedido.tipo, modulos);

  async function submitAjuste() {
    const indices = Object.entries(selected)
      .filter(([, on]) => on)
      .map(([k]) => Number(k));
    if (indices.length === 0) {
      setAjusteError("Marcá al menos un producto");
      return;
    }
    const motivoTxt = motivoLinea.trim() || "No disponible";
    setAjusteError("");
    const res = await onAjuste(
      pedido,
      indices.map((index) => ({ index, motivo: motivoTxt })),
      marcarAgotados,
    );
    if (!res.ok) {
      setAjusteError(res.error);
      return;
    }
    setAdjusting(false);
    setSelected({});
    if (res.waUrl) setWaUrl(res.waUrl);
  }

  return (
    <Card
      className={`flex flex-col p-3.5 ${
        pedido.estado === "nuevo" || pedido.estado === "ajuste_pendiente"
          ? "border-[var(--color-orange)]/50"
          : ""
      }`}
    >
      <header className="flex items-start justify-between gap-3 border-b border-white/10 pb-2.5">
        <div className="min-w-0">
          <p className="font-display text-lg uppercase leading-none tracking-tight">{pedido.codigo}</p>
          <p className="mt-1.5 flex flex-wrap items-center gap-2 text-[12px] text-white/40">
            {pedido.tipo && <Badge tone="neutral">{etiquetaEntrega(pedido)}</Badge>}
            {pedido.mesa && <Badge tone="orange">Mesa {pedido.mesa}</Badge>}
            <Badge tone={ESTADO_TONES[pedido.estado] ?? "neutral"}>{ESTADO_LABELS[pedido.estado]}</Badge>
          </p>
        </div>
        <p className="shrink-0 flex items-center gap-1 text-[13px] tabular-nums text-white/35">
          <CariIcon name="clock" size={14} />
          {minutes}m
        </p>
      </header>

      <div className="mt-3 space-y-0.5 text-[14px]">
        {pedido.nombre_cliente && <p className="truncate text-white/70">{pedido.nombre_cliente}</p>}
        {pedido.telefono && (
          <a href={`tel:${pedido.telefono}`} className="block text-[var(--color-link)] hover:underline">
            {pedido.telefono}
          </a>
        )}
        {pedido.direccion && <p className="text-white/45">{pedido.direccion}</p>}
      </div>

      <ul className="mt-2.5 space-y-1 text-[13px]">
        {lines.map((line, i) => (
          <li key={`${pedido.id}-${i}`} className="flex items-start justify-between gap-2">
            <span className="min-w-0 flex items-start gap-2 text-white/70">
              {adjusting && (
                <input
                  type="checkbox"
                  checked={Boolean(selected[i])}
                  onChange={(e) => setSelected((prev) => ({ ...prev, [i]: e.target.checked }))}
                  className="mt-1"
                  aria-label={`Marcar ${line.title} como no disponible`}
                />
              )}
              <span>
                <span className="text-[var(--color-orange)]">{line.qty}×</span> {line.title}
                {line.modificadoresLabels && line.modificadoresLabels.length > 0 && (
                  <span className="block text-[11px] text-white/45">
                    {line.modificadoresLabels.join(" · ")}
                  </span>
                )}
                {line.notes && <span className="block text-[12px] text-amber-300/80">{line.notes}</span>}
              </span>
            </span>
            <span className="shrink-0 tabular-nums text-white/50">{usd(line.price * line.qty)}</span>
          </li>
        ))}
      </ul>

      <PortalLinkActions key={pedido.id} codigo={pedido.codigo} telefono={pedido.telefono} />

      {pedido.notas && (
        <p
          className={`mt-3 whitespace-pre-wrap border-l-2 px-3 py-2 text-[13px] ${
            pedido.notas.includes("Cambio pedido:")
              ? "border-[var(--color-orange)] bg-[var(--color-orange)]/10 text-orange-100"
              : "border-amber-400/60 bg-amber-400/[0.07] text-amber-100/90"
          }`}
        >
          {pedido.notas}
        </p>
      )}

      {pedido.tipo === "delivery" && pedido.reparto_modo === "externo" && !pedido.repartidor_id && pedido.pagado_at && (
        <div className="mt-3">
          <p className="text-[12px] text-amber-200">Sin motorizado</p>
          {pedido.estado !== "entregado" && pedido.estado !== "cancelado" && pedido.estado !== "en_camino" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void onRetiro(pedido)}
              className="mt-1.5 min-h-9 border border-white/15 px-3 text-[12px] font-medium text-white/80"
            >
              Pasar a retiro
            </button>
          )}
        </div>
      )}
      {pedido.tipo === "delivery" && pedido.pagado_at && (
        <label className="mt-3 block">
          <span className="text-[11px] uppercase tracking-[0.12em] text-[var(--color-muted)]">Repartidor</span>
          <MenuSelect
            className="mt-1.5"
            label={`Repartidor de ${pedido.codigo}`}
            value={pedido.repartidor_id ?? ""}
            disabled={busy || pedido.estado === "entregado" || pedido.estado === "cancelado"}
            onChange={(next) => void onAssign(pedido, next || null)}
            options={[
              { value: "", label: "Sin asignar" },
              ...repartidores
                .filter((r) => (r.alcance_reparto === "externo" ? "externo" : "local") === (pedido.reparto_modo === "externo" ? "externo" : "local"))
                .map((r) => ({ value: r.user_id, label: r.display_name || "Repartidor" })),
            ]}
          />
          {repartidores.length === 0 && (
            <span className="mt-1 block text-[11px] text-[var(--color-muted)]">
              Todavía no hay cuentas de repartidor.
            </span>
          )}
        </label>
      )}

      {pedido.estado === "ajuste_pendiente" && (
        <p className="mt-3 border-l-2 border-sky-400/50 bg-sky-400/[0.07] px-3 py-2 text-[13px] text-sky-100/90">
          Esperando respuesta del cliente en el portal
          {pedido.motivo ? ` — ${pedido.motivo}` : ""}.
        </p>
      )}

      <div className="mt-auto pt-3">
        <div className="flex items-end justify-between border-t border-white/10 pt-2.5">
          <span className="text-[13px] uppercase tracking-wider text-white/35">Total</span>
          <StaffTotal usdAmount={Number(pedido.total_estimado)} tasa={usdVes} storedBs={pedido.total_bs} />
        </div>

        {(cuentaNombre || pedido.metodo_pago || usdtAmount || pedido.pago_referencia) && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">
            {(cuentaNombre || pedido.metodo_pago) && (
              <span className="border border-white/12 bg-white/[0.04] px-2 py-0.5 text-white/75">
                {cuentaNombre || labelMetodoPago(pedido.metodo_pago)}
              </span>
            )}
            {usdtAmount != null && (
              <span className="border border-emerald-400/35 bg-emerald-500/12 px-2 py-0.5 font-semibold tabular-nums text-emerald-300">
                {usdtAmount.toFixed(2)} USDT
              </span>
            )}
            {pedido.pago_referencia && (
              <span className="font-mono text-white/55">Ref: {pedido.pago_referencia}</span>
            )}
          </div>
        )}

        {pedido.comprobante_url && (
          <div className="mt-3">
            <button
              type="button"
              disabled={loadingProof}
              onClick={async () => {
                setLoadingProof(true);
                const url = await onProof(pedido);
                setLoadingProof(false);
                if (url) {
                  onOpenProof({
                    url,
                    path: pedido.comprobante_url,
                    codigo: pedido.codigo,
                    cliente: pedido.nombre_cliente,
                    totalUsd: Number(pedido.total_estimado),
                    totalBs: pedido.total_bs,
                    usdtAmount,
                    referencia: pedido.pago_referencia,
                    metodoPago: pedido.metodo_pago,
                    cuentaNombre,
                  });
                }
              }}
              className="flex min-h-10 w-full items-center justify-center gap-2 border border-white/12 bg-white/[0.03] text-[13px] font-medium text-white/80 transition hover:border-[var(--color-orange)]/60 hover:text-white disabled:opacity-50"
            >
              {loadingProof ? <Spinner /> : null}
              {loadingProof ? "Cargando comprobante…" : "Ver comprobante"}
            </button>
          </div>
        )}

        <div className="mt-2.5 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() =>
              printPedidoTicket(
                {
                  brand,
                  codigo: pedido.codigo,
                  createdAt: pedido.created_at,
                  tipo: pedido.tipo,
                  retiroTercero: pedido.retiro_tercero,
                  repartoModo: pedido.reparto_modo,
                  mesa: pedido.mesa,
                  estado: pedido.estado,
                  cliente: pedido.nombre_cliente,
                  telefono: pedido.telefono,
                  direccion: pedido.direccion,
                  notas: pedido.notas,
                  lines,
                  subtotalUsd: pedido.subtotal,
                  descuentoUsd: pedido.descuento,
                  envioUsd: pedido.costo_envio,
                  totalUsd: Number(pedido.total_estimado),
                  totalBs: pedido.total_bs,
                  tasaBcv: usdVes,
                  usdtAmount,
                  metodoLabel: cuentaNombre,
                  metodoPago: pedido.metodo_pago,
                  pagoReferencia: pedido.pago_referencia,
                },
                "ticket",
              )
            }
            className="min-h-8 border border-white/12 bg-white/[0.03] px-2 text-[11px] font-medium text-white/75 transition hover:border-white/30 hover:text-white"
          >
            Imprimir ticket
          </button>
          <button
            type="button"
            onClick={() =>
              printPedidoTicket(
                {
                  brand,
                  codigo: pedido.codigo,
                  createdAt: pedido.created_at,
                  tipo: pedido.tipo,
                  retiroTercero: pedido.retiro_tercero,
                  repartoModo: pedido.reparto_modo,
                  mesa: pedido.mesa,
                  cliente: pedido.nombre_cliente,
                  notas: pedido.notas,
                  lines,
                  totalUsd: Number(pedido.total_estimado),
                },
                "comanda",
              )
            }
            className="min-h-8 border border-white/12 bg-white/[0.03] px-2 text-[11px] font-medium text-white/65 transition hover:border-white/30 hover:text-white"
          >
            Comanda cocina
          </button>
        </div>

        {waUrl && (
          <a
            href={waUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-2 flex min-h-10 w-full items-center justify-center gap-2 border border-emerald-400/35 bg-emerald-500/10 text-[13px] font-medium text-emerald-200 transition hover:bg-emerald-500/20"
          >
            Avisar por WhatsApp
          </a>
        )}

        {adjusting ? (
          <div className="mt-3 space-y-2">
            <input
              type="text"
              value={motivoLinea}
              onChange={(e) => setMotivoLinea(e.target.value)}
              placeholder="Motivo (lo ve el cliente)"
              maxLength={200}
              className={`${inputClass} py-2.5 text-[14px]`}
            />
            <label className="flex items-center gap-2 text-[12px] text-white/55">
              <input
                type="checkbox"
                checked={marcarAgotados}
                onChange={(e) => setMarcarAgotados(e.target.checked)}
              />
              Marcar esos productos como agotados en el menú
            </label>
            {ajusteError && <p className="text-[12px] text-red-300">{ajusteError}</p>}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void submitAjuste()}
                className="min-h-11 bg-[var(--color-orange)] text-[13px] font-bold text-black transition hover:bg-[var(--color-orange-soft)] disabled:opacity-40"
              >
                {busy ? <Spinner /> : "Pedir cambio"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAdjusting(false);
                  setAjusteError("");
                }}
                className="min-h-11 border border-white/12 text-[13px] text-white/60 transition hover:text-white"
              >
                Volver
              </button>
            </div>
          </div>
        ) : rejecting ? (
          <div className="mt-3 space-y-2">
            <input
              type="text"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Motivo (lo ve el cliente)"
              maxLength={200}
              className={`${inputClass} py-2.5 text-[14px]`}
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void onEstado(pedido, "no_disponible", motivo.trim() || undefined)}
                className="min-h-11 border border-red-400/40 bg-red-500/10 text-[13px] font-medium text-red-200 transition hover:bg-red-500/20 disabled:opacity-40"
              >
                No disponible
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onEstado(pedido, "cancelado", motivo.trim() || undefined)}
                className="min-h-11 border border-red-400/40 bg-red-500/10 text-[13px] font-medium text-red-200 transition hover:bg-red-500/20 disabled:opacity-40"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => setRejecting(false)}
                className="col-span-2 min-h-10 text-[13px] text-white/40 transition hover:text-white"
              >
                Volver
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-3 space-y-2">
            {cobrando ? (
              <CobroPanel
                totalUsd={Number(pedido.total_estimado)}
                totalBs={pedido.total_bs}
                tasa={usdVes}
                busy={busy}
                ariaPrefix={`Cobrar ${pedido.codigo} con`}
                onConfirm={(metodo, partes) => {
                  void onCobrar([pedido], metodo, partes).finally(() => setCobrando(false));
                }}
                onCancel={() => setCobrando(false)}
              />
            ) : (
            <>
            <div className="flex gap-2">
              {primary && (
                <button
                  type="button"
                  disabled={busy || (primary.estado === "en_camino" && !pedido.repartidor_id)}
                  onClick={() => {
                    if (primary.estado === "pagado") setCobrando(true);
                    else void onEstado(pedido, primary.estado);
                  }}
                  className="flex min-h-11 flex-1 items-center justify-center gap-2 bg-[var(--color-orange)] text-[14px] font-bold text-black transition hover:bg-[var(--color-orange-soft)] active:scale-[0.99] disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                >
                  {busy ? <Spinner /> : <CariIcon name="check" size={16} />}
                  {primary.estado === "en_camino" && !pedido.repartidor_id ? "Asigná repartidor" : primary.label}
                </button>
              )}
              {pedido.estado === "nuevo" && (
                <button
                  type="button"
                  onClick={() => setRejecting(true)}
                  aria-label={`Rechazar ${pedido.codigo}`}
                  className="inline-flex min-h-12 items-center justify-center border border-white/12 px-3 text-white/45 transition hover:border-red-400/40 hover:text-red-300"
                >
                  <CariIcon name="x" size={16} />
                </button>
              )}
            </div>
            {(pedido.estado === "nuevo" || pedido.estado === "ajuste_pendiente") && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setAdjusting(true);
                  setWaUrl(null);
                }}
                className="flex min-h-10 w-full items-center justify-center border border-white/12 bg-white/[0.03] text-[13px] font-medium text-white/75 transition hover:border-[var(--color-orange)]/50 hover:text-white disabled:opacity-40"
              >
                Pedir cambio al cliente
              </button>
            )}
            </>
            )}
          </div>
        )}
        <div className="mt-2">
          <ConfirmDeletePedido codigo={pedido.codigo} busy={busy} onDelete={(opciones) => onDelete(pedido, opciones)} />
        </div>
      </div>
    </Card>
  );
}
