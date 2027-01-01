import { useCallback, useEffect, useState } from "react";
import { fetchIdempotente } from "../../lib/idempotenciaClient";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { cajaAuthHeaders } from "../../lib/cajaPinClient";

type StockItem = {
  id: string;
  titulo: string;
  stock: number | null;
  disponible: boolean;
};

type Movimiento = {
  id: string;
  item_id: string;
  delta: number;
  motivo: string;
  created_at: string;
};

export function StockPanel({ supabase }: { supabase: SupabaseClient<Database> }) {
  const [items, setItems] = useState<StockItem[]>([]);
  const [movimientos, setMovimientos] = useState<Movimiento[]>([]);
  const [canEnter, setCanEnter] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    const userId = data.session?.user.id;
    if (!token || !userId) return;
    const [{ data: profile }, res] = await Promise.all([
      supabase.from("profiles").select("role").eq("user_id", userId).maybeSingle(),
      fetch("/api/pos/stock", { headers: cajaAuthHeaders(token) }),
    ]);
    setCanEnter(profile?.role === "gm");
    const body = (await res.json().catch(() => null)) as {
      ok?: boolean;
      items?: StockItem[];
      movimientos?: Movimiento[];
      error?: string;
    } | null;
    if (!res.ok || !body?.ok) {
      setError(body?.error || "No pudimos leer el inventario");
      return;
    }
    setError(null);
    setItems((body.items ?? []).filter((item) => item.stock != null));
    setMovimientos(body.movimientos ?? []);
  }, [supabase]);

  useEffect(() => {
    void load();
  }, [load]);

  async function adjust(item: StockItem, delta: number, motivo: "entrada" | "merma") {
    setBusyId(item.id);
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) {
      setBusyId(null);
      return;
    }
    const res = await fetchIdempotente("/api/pos/stock", {
      method: "POST",
      headers: cajaAuthHeaders(token, true),
      body: JSON.stringify({ item_id: item.id, delta, motivo }),
    });
    const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    if (!res.ok || !body?.ok) setError(body?.error || "No se pudo ajustar el stock");
    else await load();
    setBusyId(null);
  }

  return (
    <section className="border border-white/10 bg-[var(--color-panel)] p-3">
      <h2 className="font-display text-[13px] uppercase tracking-tight text-white">Inventario</h2>
      <p className="mt-1 text-[12px] text-white/55">
        Existencia de los ítems con control de stock. La merma descuenta una unidad.
      </p>
      {error && (
        <p className="mt-2 text-[12px] text-red-200" role="alert">
          {error}
        </p>
      )}
      {items.length === 0 ? (
        <p className="mt-3 text-[12px] text-white/50">Ningún ítem tiene stock controlado.</p>
      ) : (
        <ul className="mt-2 divide-y divide-white/10">
          {items.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0 truncate text-[13px] text-white">{item.titulo}</span>
              <span className="flex items-center gap-2">
                <span className="tabular-nums text-[13px] text-white/80">{item.stock}</span>
                {canEnter && (
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => void adjust(item, 1, "entrada")}
                    className="h-8 border border-white/15 px-2 text-[11px] text-white/80 disabled:opacity-40"
                  >
                    Entrada
                  </button>
                )}
                <button
                  type="button"
                  disabled={busyId === item.id || (item.stock ?? 0) <= 0}
                  onClick={() => void adjust(item, -1, "merma")}
                  className="h-8 border border-white/15 px-2 text-[11px] text-white/80 disabled:opacity-40"
                >
                  Merma
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {canEnter && movimientos.length > 0 && (
        <ul className="mt-3 space-y-1">
          {movimientos.slice(0, 8).map((mov) => {
            const label = items.find((i) => i.id === mov.item_id)?.titulo ?? mov.item_id;
            return (
              <li key={mov.id} className="flex justify-between gap-2 text-[11px] text-white/50">
                <span className="truncate">
                  {label} · {mov.motivo}
                </span>
                <span className="shrink-0 tabular-nums">{mov.delta > 0 ? `+${mov.delta}` : mov.delta}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
