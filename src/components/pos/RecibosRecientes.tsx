import { useMemo, useState } from "react";
import { ESTADO_LABELS } from "../../lib/orders";
import { printPedidoTicket } from "../../lib/printTicket";
import { useBrand } from "../../lib/useBrand";
import { Badge, inputClass } from "../gm/ui";
import { pedidoLines, usd, type PosPedidoRow } from "./types";

/**
 * Recent receipts from the current shift window so cashiers can reprint
 * any ticket or kitchen comanda in one click without leaving /pos.
 */
export function RecibosRecientes({
  pedidos,
  usdVes,
}: {
  pedidos: PosPedidoRow[];
  usdVes: number | null;
}) {
  const brand = useBrand();
  const [query, setQuery] = useState("");

  const recientes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return pedidos
      .filter((p) => p.estado !== "esperando_pago")
      .filter((p) => {
        if (!q) return true;
        return (
          p.codigo.toLowerCase().includes(q) ||
          (p.nombre_cliente ?? "").toLowerCase().includes(q) ||
          (p.mesa ?? "").toLowerCase().includes(q)
        );
      })
      .slice(0, 12);
  }, [pedidos, query]);

  function printRow(p: PosPedidoRow, mode: "ticket" | "comanda") {
    printPedidoTicket(
      {
        brand,
        codigo: p.codigo,
        createdAt: p.created_at,
        tipo: p.tipo,
        estado: p.estado,
        mesa: p.mesa,
        cliente: p.nombre_cliente,
        telefono: p.telefono,
        direccion: p.direccion,
        notas: p.notas,
        metodoPago: p.metodo_pago,
        lines: pedidoLines(p),
        totalUsd: Number(p.total_estimado || 0),
        totalBs: p.total_bs != null ? Number(p.total_bs) : null,
        tasaBcv: usdVes,
      },
      mode,
    );
  }

  return (
    <section className="border border-white/10 bg-[var(--color-panel)] p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="font-display text-[13px] uppercase tracking-tight text-white">
          Recibos recientes
        </h2>
        <Badge tone="neutral">{recientes.length}</Badge>
      </div>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Buscar código, mesa o cliente…"
        aria-label="Buscar recibos recientes"
        className={`${inputClass} mb-2`}
      />
      {recientes.length === 0 ? (
        <p className="py-3 text-[12px] text-white/50">Sin pedidos recientes para reimprimir.</p>
      ) : (
        <ul className="divide-y divide-white/[0.06]">
          {recientes.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <p className="truncate text-[12px] font-semibold text-white">
                  {p.codigo}
                  <span className="ml-2 font-normal tabular-nums text-[var(--color-orange)]">
                    {usd(Number(p.total_estimado || 0))}
                  </span>
                </p>
                <p className="truncate text-[11px] text-white/45">
                  {ESTADO_LABELS[p.estado] ?? p.estado}
                  {p.mesa ? ` · Mesa ${p.mesa}` : ""}
                  {p.nombre_cliente ? ` · ${p.nombre_cliente}` : ""}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => printRow(p, "ticket")}
                  className="h-8 border border-white/15 px-2 text-[11px] font-medium text-white/80 hover:border-[var(--color-orange)]/60 hover:text-white"
                >
                  Recibo
                </button>
                <button
                  type="button"
                  onClick={() => printRow(p, "comanda")}
                  className="h-8 border border-white/15 px-2 text-[11px] text-white/65 hover:border-white/35 hover:text-white"
                >
                  Comanda
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
