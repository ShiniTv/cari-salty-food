import { useCallback, useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { ESTADO_LABELS, type PedidoEstado } from "../../lib/orders";
import { Card, Spinner } from "./ui";

type PedidoRow = {
  id: string;
  codigo: string;
  items_json: unknown;
  total_estimado: number;
  total_bs: number | null;
  estado: string;
  created_at: string;
};

type PedidoLine = { id?: string; title?: string; price?: number; qty?: number };

function caracasDate(d: string | Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Caracas",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d instanceof Date ? d : new Date(d));
}

function daysAgoCaracas(n: number): string {
  return caracasDate(new Date(Date.now() - n * 86_400_000));
}

function parseLines(pedido: PedidoRow): PedidoLine[] {
  if (!Array.isArray(pedido.items_json)) return [];
  return pedido.items_json as PedidoLine[];
}

const COUNTED = new Set([
  "pagado",
  "en_preparacion",
  "listo",
  "entregado",
  "esperando_pago",
  "pago_en_revision",
  "disponible",
  "nuevo",
]);

export function SalesDashboard({ supabase }: { supabase: SupabaseClient<Database> }) {
  const [pedidos, setPedidos] = useState<PedidoRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from("pedidos")
      .select("id, codigo, items_json, total_estimado, total_bs, estado, created_at")
      .order("created_at", { ascending: false })
      .limit(500);
    setPedidos((data as PedidoRow[]) || []);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    void load();
  }, [load]);

  const stats = useMemo(() => {
    const today = caracasDate(new Date());
    const weekStart = daysAgoCaracas(6);
    let todayUsd = 0;
    let todayCount = 0;
    let weekUsd = 0;
    let weekCount = 0;
    const byEstado = new Map<string, number>();
    const topMap = new Map<string, { title: string; qty: number; usd: number }>();

    for (const p of pedidos) {
      byEstado.set(p.estado, (byEstado.get(p.estado) || 0) + 1);
      const day = caracasDate(p.created_at);
      const usd = Number(p.total_estimado) || 0;
      const counts = COUNTED.has(p.estado) && p.estado !== "cancelado" && p.estado !== "no_disponible";
      if (counts && day === today) {
        todayUsd += usd;
        todayCount += 1;
      }
      if (counts && day >= weekStart) {
        weekUsd += usd;
        weekCount += 1;
        for (const l of parseLines(p)) {
          const key = l.id || l.title || "?";
          const prev = topMap.get(key) || { title: l.title || key, qty: 0, usd: 0 };
          prev.qty += l.qty || 0;
          prev.usd += (l.price || 0) * (l.qty || 0);
          topMap.set(key, prev);
        }
      }
    }

    const top = [...topMap.values()].sort((a, b) => b.qty - a.qty).slice(0, 8);
    const ticket = todayCount > 0 ? todayUsd / todayCount : 0;
    return {
      todayUsd: Math.round(todayUsd * 100) / 100,
      todayCount,
      weekUsd: Math.round(weekUsd * 100) / 100,
      weekCount,
      ticket: Math.round(ticket * 100) / 100,
      byEstado,
      top,
    };
  }, [pedidos]);

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-white/40">
        <Spinner /> Cargando ventas…
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-[10px] uppercase tracking-[0.16em] text-white/35">Hoy · ventas</p>
          <p className="mt-1 font-display text-2xl text-white">{stats.todayUsd.toFixed(2)}$</p>
          <p className="mt-1 text-[12px] text-white/40">{stats.todayCount} pedidos</p>
        </Card>
        <Card className="p-4">
          <p className="text-[10px] uppercase tracking-[0.16em] text-white/35">Ticket promedio</p>
          <p className="mt-1 font-display text-2xl text-white">{stats.ticket.toFixed(2)}$</p>
          <p className="mt-1 text-[12px] text-white/40">hoy</p>
        </Card>
        <Card className="p-4">
          <p className="text-[10px] uppercase tracking-[0.16em] text-white/35">7 días</p>
          <p className="mt-1 font-display text-2xl text-white">{stats.weekUsd.toFixed(2)}$</p>
          <p className="mt-1 text-[12px] text-white/40">{stats.weekCount} pedidos</p>
        </Card>
        <Card className="p-4">
          <p className="text-[10px] uppercase tracking-[0.16em] text-white/35">En muestra</p>
          <p className="mt-1 font-display text-2xl text-white">{pedidos.length}</p>
          <p className="mt-1 text-[12px] text-white/40">últimos 500</p>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h3 className="font-display text-base uppercase tracking-tight text-white">Por estado</h3>
          <ul className="mt-4 space-y-2">
            {[...stats.byEstado.entries()]
              .sort((a, b) => b[1] - a[1])
              .map(([estado, n]) => (
                <li key={estado} className="flex items-center justify-between text-sm">
                  <span className="text-white/70">{ESTADO_LABELS[estado as PedidoEstado] || estado}</span>
                  <span className="tabular-nums text-white">{n}</span>
                </li>
              ))}
            {stats.byEstado.size === 0 && <li className="text-sm text-white/40">Sin datos</li>}
          </ul>
        </Card>
        <Card className="p-5">
          <h3 className="font-display text-base uppercase tracking-tight text-white">Top ítems (7 días)</h3>
          <ul className="mt-4 space-y-2">
            {stats.top.map((t) => (
              <li key={t.title} className="flex items-center justify-between gap-3 text-sm">
                <span className="truncate text-white/80">{t.title}</span>
                <span className="shrink-0 tabular-nums text-white/60">
                  {t.qty}× · {t.usd.toFixed(2)}$
                </span>
              </li>
            ))}
            {stats.top.length === 0 && <li className="text-sm text-white/40">Sin datos</li>}
          </ul>
        </Card>
      </div>
      <p className="text-[11px] text-white/35">
        Totales en USD · zona America/Caracas · excluye cancelados / no disponibles.
      </p>
    </div>
  );
}
