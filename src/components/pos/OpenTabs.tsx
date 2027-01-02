import { useMemo, useState, type ReactNode } from "react";
import { PortalLinkActions } from "../staff/PortalLinkActions";
import type { MesaRow } from "../../lib/mesas";
import type { OpcionesAnulacion } from "../staff/ConfirmDeletePedido";
import type { PartePago } from "./CobroPanel";
import { TIPO_LABELS, type MetodoPago } from "../../lib/pos";
import { printPedidoTicket } from "../../lib/printTicket";
import { useBrand } from "../../lib/useBrand";
import type { BrandConfig } from "../../lib/brand";
import { CobroPanel } from "./CobroPanel";
import { ESTADO_LABELS } from "../../lib/orders";
import { Badge, Card, EmptyState, Spinner } from "../gm/ui";
import { ConfirmDeletePedido } from "../staff/ConfirmDeletePedido";
import { StaffTotal } from "../staff/StaffTotal";
import { CariIcon } from "../ui/CariIcon";
import { minutesAgo, pedidoLines, usd, type PosPedidoRow } from "./types";

/**
 * Counter orders still waiting to be settled. A dine-in tab is cooked first and paid
 * last, so this is where recepción closes it out.
 */
export function OpenTabs({
  pedidos,
  mesas = [],
  now,
  usdVes,
  busyId,
  onCobrar,
  onTransferMesa,
  onDelete,
}: {
  pedidos: PosPedidoRow[];
  mesas?: MesaRow[];
  now: number;
  usdVes: number | null;
  busyId: string | null;
  onCobrar: (pedidos: PosPedidoRow[], metodo: MetodoPago, partes?: PartePago[]) => Promise<void>;
  onTransferMesa?: (pedidos: PosPedidoRow[], mesaId: string) => Promise<void>;
  onDelete: (pedido: PosPedidoRow, opciones?: OpcionesAnulacion) => Promise<void>;
}) {
  const brand = useBrand();
  const groups = useMemo(() => {
    const map = new Map<string, { label: string; items: PosPedidoRow[]; total: number }>();
    for (const p of pedidos) {
      const key = p.mesa_id ? `mesa:${p.mesa_id}` : p.mesa ? `label:${p.mesa}` : "__other__";
      const label = p.mesa ? `Mesa ${p.mesa}` : "Sin mesa asignada";
      const entry = map.get(key) ?? { label, items: [], total: 0 };
      entry.items.push(p);
      entry.total = Math.round((entry.total + Number(p.total_estimado)) * 100) / 100;
      map.set(key, entry);
    }
    return Array.from(map.entries());
  }, [pedidos]);

  if (pedidos.length === 0) {
    return (
      <div className="flex h-full min-h-0 items-center justify-center">
        <EmptyState
          icon="bag"
          title="Sin cuentas abiertas"
          description="Los pedidos de mostrador que falten cobrar aparecen acá."
          className="w-full max-w-md"
        />
      </div>
    );
  }

  return (
    <div className="cari-scroll-ghost h-full min-h-0 space-y-5 overflow-y-auto overscroll-contain md:pr-3">
      {groups.map(([key, group]) => (
        <MesaGroup
          key={key}
          group={group}
          mesas={mesas}
          usdVes={usdVes}
          busyId={busyId}
          onCobrar={onCobrar}
          onTransferMesa={onTransferMesa}
        >
          <div className="grid auto-rows-min content-start gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {group.items.map((pedido) => {
              const groupBusy = group.items.some((r) => r.id === busyId);
              return (
                <TabCard
                  key={pedido.id}
                  brand={brand}
                  pedido={pedido}
                  now={now}
                  usdVes={usdVes}
                  busy={groupBusy}
                  onCobrar={onCobrar}
                  onDelete={onDelete}
                />
              );
            })}
          </div>
        </MesaGroup>
      ))}
    </div>
  );
}

function MesaGroup({
  group,
  mesas,
  usdVes,
  busyId,
  onCobrar,
  onTransferMesa,
  children,
}: {
  group: { label: string; items: PosPedidoRow[]; total: number };
  mesas: MesaRow[];
  usdVes: number | null;
  busyId: string | null;
  onCobrar: (pedidos: PosPedidoRow[], metodo: MetodoPago, partes?: PartePago[]) => Promise<void>;
  onTransferMesa?: (pedidos: PosPedidoRow[], mesaId: string) => Promise<void>;
  children: ReactNode;
}) {
  const [picking, setPicking] = useState(false);
  const [moving, setMoving] = useState(false);
  const [targetMesaId, setTargetMesaId] = useState("");
  const busy = group.items.some((p) => p.id === busyId);
  const currentMesaId = group.items.every((p) => p.mesa_id === group.items[0]?.mesa_id)
    ? group.items[0]?.mesa_id ?? null
    : null;
  const moveOptions = mesas.filter((m) => m.activa && m.id !== currentMesaId);
  const canMove = Boolean(onTransferMesa && moveOptions.length > 0 && group.items.every((p) => p.tipo === "local"));
  const totalBs = group.items.every((p) => p.total_bs != null)
    ? group.items.reduce((acc, p) => acc + Number(p.total_bs), 0)
    : null;

  return (
    <section className="space-y-2.5">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-1.5">
        <h2 className="text-[12px] font-semibold uppercase tracking-[0.14em] text-white/70">
          {group.label}
          <span className="ml-2 text-white/40">
            ({group.items.length} {group.items.length === 1 ? "ronda" : "rondas"})
          </span>
        </h2>
        <div className="flex items-center gap-2">
          {canMove && !moving && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setTargetMesaId(moveOptions[0]?.id ?? "");
                setMoving(true);
              }}
              className="h-7 border border-white/15 px-2 text-[11px] text-white/70 transition hover:border-[var(--color-orange)]/60 hover:text-white disabled:opacity-40"
            >
              Mover mesa
            </button>
          )}
          <span className="text-[13px] font-semibold tabular-nums text-[var(--color-orange)]">{usd(group.total)}</span>
        </div>
      </header>
      {moving && onTransferMesa && (
        <div className="flex flex-wrap items-center gap-2 border border-white/10 bg-black/25 p-2 text-[12px]">
          <span className="text-white/60">Transferir a:</span>
          <select
            value={targetMesaId}
            onChange={(e) => setTargetMesaId(e.target.value)}
            aria-label="Mesa destino"
            className="h-8 border border-white/15 bg-black/50 px-2 text-[12px] text-white"
          >
            {moveOptions.map((m) => (
              <option key={m.id} value={m.id}>
                Mesa {m.numero}{m.zona ? ` (${m.zona})` : ""}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={busy || !targetMesaId}
            onClick={() => {
              void onTransferMesa(group.items, targetMesaId).finally(() => setMoving(false));
            }}
            className="h-8 bg-[var(--color-orange)] px-3 text-[12px] font-semibold text-black disabled:opacity-40"
          >
            Confirmar
          </button>
          <button
            type="button"
            onClick={() => setMoving(false)}
            className="h-8 px-2 text-[12px] text-white/60 hover:text-white"
          >
            Cancelar
          </button>
        </div>
      )}
      {group.items.length > 1 && group.items.every((p) => p.mesa_id) && (
        <div>
          {picking ? (
            <CobroPanel
              totalUsd={group.total}
              totalBs={totalBs}
              tasa={usdVes}
              busy={busy}
              ariaPrefix={`Cobrar ${group.label} con`}
              confirmLabel="Confirmar cobro de la mesa"
              onConfirm={(metodo, partes) => {
                void onCobrar(group.items, metodo, partes).finally(() => setPicking(false));
              }}
              onCancel={() => setPicking(false)}
            />
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => setPicking(true)}
              className="min-h-11 w-full border border-[var(--color-orange)]/50 text-[13px] font-semibold text-[var(--color-orange)] transition hover:bg-[var(--color-orange)]/10 disabled:opacity-40"
            >
              Cobrar mesa
            </button>
          )}
        </div>
      )}
      {children}
    </section>
  );
}

function TabCard({
  brand,
  pedido,
  now,
  usdVes,
  busy,
  onCobrar,
  onDelete,
}: {
  brand: BrandConfig;
  pedido: PosPedidoRow;
  now: number;
  usdVes: number | null;
  busy: boolean;
  onCobrar: (pedidos: PosPedidoRow[], metodo: MetodoPago, partes?: PartePago[]) => Promise<void>;
  onDelete: (pedido: PosPedidoRow, opciones?: OpcionesAnulacion) => Promise<void>;
}) {
  const [picking, setPicking] = useState(false);
  const lines = pedidoLines(pedido);
  const total = Number(pedido.total_estimado);

  return (
    <Card className="flex flex-col p-3.5">
      <header className="flex items-start justify-between gap-3 border-b border-white/10 pb-2.5">
        <div className="min-w-0">
          <p className="font-display text-lg uppercase leading-none tracking-tight">{pedido.codigo}</p>
          <p className="mt-1.5 flex flex-wrap items-center gap-2 text-[12px] text-white/40">
            {pedido.tipo && <Badge tone="neutral">{TIPO_LABELS[pedido.tipo as never] ?? pedido.tipo}</Badge>}
            {pedido.mesa && <Badge tone="orange">Mesa {pedido.mesa}</Badge>}
            <Badge tone={pedido.estado === "listo" ? "green" : "blue"}>{ESTADO_LABELS[pedido.estado]}</Badge>
          </p>
        </div>
        <p className="shrink-0 flex items-center gap-1 text-[13px] text-white/35 tabular-nums">
          <CariIcon name="clock" size={14} />
          {minutesAgo(pedido.created_at, now)}m
        </p>
      </header>

      {pedido.nombre_cliente && (
        <p className="mt-3 truncate text-[14px] text-white/60">{pedido.nombre_cliente}</p>
      )}

      <ul className="mt-2.5 space-y-1 text-[13px]">
        {lines.map((line, i) => (
          <li key={`${pedido.id}-${i}`} className="flex justify-between gap-2">
            <span className="min-w-0 text-white/70">
              <span className="text-[var(--color-orange)]">{line.qty}×</span> {line.title}
              {line.modificadoresLabels && line.modificadoresLabels.length > 0 && (
                <span className="block text-[11px] text-white/45">
                  {line.modificadoresLabels.join(" · ")}
                </span>
              )}
              {line.notes && <span className="block text-[12px] text-amber-300/80">{line.notes}</span>}
            </span>
            <span className="shrink-0 tabular-nums text-white/50">{usd(line.price * line.qty)}</span>
          </li>
        ))}
      </ul>

      <PortalLinkActions key={pedido.id} codigo={pedido.codigo} telefono={pedido.telefono} />

      <div className="mt-auto pt-3">
        <div className="flex items-end justify-between border-t border-white/10 pt-2.5">
          <span className="text-[13px] uppercase tracking-wider text-white/35">Total</span>
          <StaffTotal usdAmount={total} tasa={usdVes} storedBs={pedido.total_bs} />
        </div>

        {picking ? (
          <div className="mt-3">
            <CobroPanel
              totalUsd={total}
              totalBs={pedido.total_bs}
              tasa={usdVes}
              busy={busy}
              ariaPrefix={`Cobrar ${pedido.codigo} con`}
              onConfirm={(metodo, partes) => {
                void onCobrar([pedido], metodo, partes).finally(() => setPicking(false));
              }}
              onCancel={() => setPicking(false)}
            />
          </div>
        ) : (
          <div className="mt-3 space-y-2">
            <button
              type="button"
              disabled={busy}
              aria-label={`Cobrar ${pedido.codigo}`}
              onClick={() => setPicking(true)}
              className="flex min-h-11 w-full items-center justify-center gap-2 bg-[var(--color-orange)] py-2.5 text-[14px] font-bold text-black transition hover:bg-[var(--color-orange-soft)] active:scale-[0.99] disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
            >
              {busy ? <Spinner /> : <CariIcon name="check" size={16} />}
              Cobrar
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
                    mesa: pedido.mesa,
                    estado: pedido.estado,
                    cliente: pedido.nombre_cliente,
                    notas: pedido.notas,
                    lines,
                    totalUsd: total,
                    totalBs: pedido.total_bs,
                    tasaBcv: usdVes,
                  },
                  "ticket",
                )
              }
              className="min-h-9 w-full border border-white/12 bg-white/[0.03] text-[12px] font-medium text-white/75 transition hover:border-white/30 hover:text-white"
            >
              Imprimir cuenta
            </button>
            <ConfirmDeletePedido codigo={pedido.codigo} busy={busy} onDelete={(opciones) => onDelete(pedido, opciones)} />
          </div>
        )}
      </div>
    </Card>
  );
}
