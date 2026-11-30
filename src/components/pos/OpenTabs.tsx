import { useMemo, useState } from "react";
import { TIPO_LABELS, type MetodoPago } from "../../lib/pos";
import { printPedidoTicket } from "../../lib/printTicket";
import { useBrand } from "../../lib/useBrand";
import type { BrandConfig } from "../../lib/brand";
import { MetodoPagoPicker } from "./MetodoPagoPicker";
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
  now,
  usdVes,
  busyId,
  onCobrar,
  onDelete,
}: {
  pedidos: PosPedidoRow[];
  now: number;
  usdVes: number | null;
  busyId: string | null;
  onCobrar: (pedido: PosPedidoRow, metodo: MetodoPago) => Promise<void>;
  onDelete: (pedido: PosPedidoRow) => Promise<void>;
}) {
  const brand = useBrand();
  const groups = useMemo(() => {
    const map = new Map<string, { label: string; items: PosPedidoRow[]; total: number }>();
    for (const p of pedidos) {
      const key = p.mesa_id ? `mesa:${p.mesa_id}` : p.mesa ? `label:${p.mesa}` : "__other__";
      const label = p.mesa ? `Mesa ${p.mesa}` : "Sin mesa asignada";
      const entry = map.get(key) ?? { label, items: [], total: 0 };
      entry.items.push(p);
      entry.total += Number(p.total_estimado);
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
        <section key={key} className="space-y-2.5">
          <header className="flex items-center justify-between border-b border-white/10 pb-1.5">
            <h2 className="text-[12px] font-semibold uppercase tracking-[0.14em] text-white/70">
              {group.label}
              <span className="ml-2 text-white/40">
                ({group.items.length} {group.items.length === 1 ? "ronda" : "rondas"})
              </span>
            </h2>
            <span className="text-[13px] font-semibold tabular-nums text-[var(--color-orange)]">
              {usd(group.total)}
            </span>
          </header>
          <div className="grid auto-rows-min content-start gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {group.items.map((pedido) => (
              <TabCard
                key={pedido.id}
                brand={brand}
                pedido={pedido}
                now={now}
                usdVes={usdVes}
                busy={busyId === pedido.id}
                onCobrar={onCobrar}
                onDelete={onDelete}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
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
  onCobrar: (pedido: PosPedidoRow, metodo: MetodoPago) => Promise<void>;
  onDelete: (pedido: PosPedidoRow) => Promise<void>;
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

      <div className="mt-auto pt-3">
        <div className="flex items-end justify-between border-t border-white/10 pt-2.5">
          <span className="text-[13px] uppercase tracking-wider text-white/35">Total</span>
          <StaffTotal usdAmount={total} tasa={usdVes} storedBs={pedido.total_bs} />
        </div>

        {picking ? (
          <div className="mt-3 space-y-2">
            <MetodoPagoPicker
              value={null}
              size="settle"
              disabled={busy}
              ariaPrefix={`Cobrar ${pedido.codigo} con`}
              onChange={(metodo) => {
                void onCobrar(pedido, metodo).finally(() => setPicking(false));
              }}
            />
            <button
              type="button"
              aria-label={`Cancelar el cobro de ${pedido.codigo}`}
              onClick={() => setPicking(false)}
              className="min-h-10 w-full text-[13px] text-white/40 transition hover:text-white"
            >
              Cancelar
            </button>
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
            <ConfirmDeletePedido codigo={pedido.codigo} busy={busy} onDelete={() => onDelete(pedido)} />
          </div>
        )}
      </div>
    </Card>
  );
}
