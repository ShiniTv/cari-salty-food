import { useState } from "react";
import { METODOS_PAGO, METODO_PAGO_LABELS, TIPO_LABELS, type MetodoPago } from "../../lib/pos";
import { ESTADO_LABELS } from "../../lib/orders";
import { formatVes } from "../../lib/money";
import { Badge, Card, EmptyState, Spinner } from "../gm/ui";
import { ConfirmDeletePedido } from "../staff/ConfirmDeletePedido";
import { CariIcon } from "../ui/CariIcon";
import { minutesAgo, pedidoLines, usd, type PosPedidoRow } from "./types";

/**
 * Counter orders still waiting to be settled. A dine-in tab is cooked first and paid
 * last, so this is where recepción closes it out.
 */
export function OpenTabs({
  pedidos,
  now,
  busyId,
  onCobrar,
  onDelete,
}: {
  pedidos: PosPedidoRow[];
  now: number;
  busyId: string | null;
  onCobrar: (pedido: PosPedidoRow, metodo: MetodoPago) => Promise<void>;
  onDelete: (pedido: PosPedidoRow) => Promise<void>;
}) {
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
    <div className="cari-scroll-ghost h-full min-h-0 overflow-y-auto overscroll-contain pr-3">
      <div className="grid auto-rows-min content-start gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {pedidos.map((pedido) => (
          <TabCard
            key={pedido.id}
            pedido={pedido}
            now={now}
            busy={busyId === pedido.id}
            onCobrar={onCobrar}
            onDelete={onDelete}
          />
        ))}
      </div>
    </div>
  );
}

function TabCard({
  pedido,
  now,
  busy,
  onCobrar,
  onDelete,
}: {
  pedido: PosPedidoRow;
  now: number;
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
            </span>
            <span className="shrink-0 tabular-nums text-white/50">{usd(line.price * line.qty)}</span>
          </li>
        ))}
      </ul>

      <div className="mt-auto pt-3">
        <div className="flex items-end justify-between border-t border-white/10 pt-2.5">
          <span className="text-[13px] uppercase tracking-wider text-white/35">Total</span>
          <div className="text-right">
            <p className="text-xl font-bold leading-none text-[var(--color-orange)] tabular-nums">
              {usd(total)}
            </p>
            {pedido.total_bs != null && (
              <p className="mt-1 text-[12px] text-white/35 tabular-nums">Bs {formatVes(Number(pedido.total_bs))}</p>
            )}
          </div>
        </div>

        {picking ? (
          <div className="mt-3 grid grid-cols-2 gap-2">
            {METODOS_PAGO.map((m) => (
              <button
                key={m}
                type="button"
                disabled={busy}
                aria-label={`Cobrar ${pedido.codigo} con ${METODO_PAGO_LABELS[m]}`}
                onClick={() => void onCobrar(pedido, m)}
                className="min-h-12 border border-white/12 bg-white/[0.03] text-[13px] font-medium text-white/70 transition hover:border-[var(--color-orange)]/60 hover:text-white disabled:opacity-40"
              >
                {METODO_PAGO_LABELS[m]}
              </button>
            ))}
            <button
              type="button"
              aria-label={`Cancelar el cobro de ${pedido.codigo}`}
              onClick={() => setPicking(false)}
              className="col-span-2 min-h-10 text-[13px] text-white/40 transition hover:text-white"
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
            <ConfirmDeletePedido codigo={pedido.codigo} busy={busy} onDelete={() => onDelete(pedido)} />
          </div>
        )}
      </div>
    </Card>
  );
}
