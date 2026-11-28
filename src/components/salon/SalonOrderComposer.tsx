import { useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { CATEGORIES } from "../../data/menu";
import { formatMesaLabel, type MesaRow } from "../../lib/mesas";
import { usd, type CatalogItem, type CatalogSnapshot, type TicketLine } from "../pos/types";

const CATEGORY_LABELS = new Map<string, string>(CATEGORIES.map((c) => [c.id, c.nombre]));
const MAX_LINE_QTY = 50;

type Props = {
  supabase: SupabaseClient<Database>;
  mesa: MesaRow;
  catalog: CatalogSnapshot;
  onCancel: () => void;
  onCreated: (codigo: string) => void;
};

export function SalonOrderComposer({ supabase, mesa, catalog, onCancel, onCreated }: Props) {
  const [lines, setLines] = useState<TicketLine[]>([]);
  const [category, setCategory] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [nombre, setNombre] = useState("");
  const [notas, setNotas] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const item of catalog.items) {
      if (item.disponible) set.add(item.category);
    }
    return ["all", ...Array.from(set)];
  }, [catalog.items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return catalog.items.filter((item) => {
      if (!item.disponible) return false;
      if (category !== "all" && item.category !== category) return false;
      if (q && !item.title.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [catalog.items, category, query]);

  const qtyById = useMemo(() => {
    const map = new Map<string, number>();
    for (const l of lines) map.set(l.id, l.qty);
    return map;
  }, [lines]);

  const total = useMemo(
    () => lines.reduce((acc, l) => acc + l.price * l.qty, 0),
    [lines],
  );
  const count = useMemo(() => lines.reduce((acc, l) => acc + l.qty, 0), [lines]);

  function addItem(item: CatalogItem) {
    setLines((prev) => {
      const idx = prev.findIndex((l) => l.id === item.id);
      if (idx === -1) {
        return [...prev, { id: item.id, title: item.title, price: item.price, qty: 1 }];
      }
      const next = [...prev];
      next[idx] = { ...next[idx], qty: Math.min(MAX_LINE_QTY, next[idx].qty + 1) };
      return next;
    });
  }

  function stepItem(id: string, delta: number) {
    setLines((prev) =>
      prev
        .map((l) => (l.id === id ? { ...l, qty: Math.min(MAX_LINE_QTY, l.qty + delta) } : l))
        .filter((l) => l.qty > 0),
    );
  }

  async function submit() {
    if (lines.length === 0 || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) {
        setError("Sesión expirada. Volvé a iniciar sesión.");
        setSubmitting(false);
        return;
      }

      const res = await fetch("/api/pos/pedidos", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          items_json: lines.map((l) => ({ id: l.id, qty: l.qty, notes: l.notes })),
          tipo: "local",
          mesa_id: mesa.id,
          mesa: formatMesaLabel(mesa),
          nombre_cliente: nombre.trim() || null,
          notas: notas.trim() || null,
          cobrado: false,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        codigo?: string;
        error?: string;
      } | null;

      if (!res.ok || !json?.ok || !json.codigo) {
        setError(json?.error || `Error ${res.status}`);
        setSubmitting(false);
        return;
      }

      onCreated(json.codigo);
    } catch {
      setError("Sin conexión con el servidor");
      setSubmitting(false);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Sub-header */}
      <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="border border-white/15 px-3 py-1.5 text-[12px] font-medium text-white/80 hover:border-white/30 hover:text-white"
          >
            ← Volver
          </button>
          <div>
            <p className="text-[11px] uppercase tracking-[0.14em] text-[var(--color-orange)]">
              Nueva ronda
            </p>
            <h2 className="text-[16px] font-semibold text-white">
              Mesa {formatMesaLabel(mesa)}
            </h2>
          </div>
        </div>
        {count > 0 && (
          <span className="text-[13px] font-medium text-white/75">
            {count} {count === 1 ? "ítem" : "ítems"} · {usd(total)}
          </span>
        )}
      </div>

      {/* Search + categories */}
      <div className="space-y-2 border-b border-white/10 px-4 py-3">
        <input
          type="search"
          aria-label="Buscar plato o bebida"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar plato o bebida..."
          className="h-9 w-full border border-white/15 bg-black/40 px-3 text-[13px] text-white placeholder:text-white/35 focus:border-[var(--color-orange)]/70 focus:outline-none"
        />
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {categories.map((cat) => {
            const active = cat === category;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`shrink-0 border px-3 py-1 text-[12px] transition ${
                  active
                    ? "border-[var(--color-orange)] bg-[var(--color-orange)]/15 text-white"
                    : "border-white/10 bg-white/[0.03] text-white/60 hover:text-white"
                }`}
              >
                {cat === "all" ? "Todo" : (CATEGORY_LABELS.get(cat) ?? cat)}
              </button>
            );
          })}
        </div>
      </div>

      {/* Menu grid */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {filtered.length === 0 ? (
          <p className="border border-white/10 bg-white/[0.02] p-6 text-center text-[13px] text-white/55">
            No encontramos productos con ese filtro.
          </p>
        ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((item) => {
            const qty = qtyById.get(item.id) ?? 0;
            return (
              <div
                key={item.id}
                className={`flex items-center justify-between gap-3 border p-3 transition ${
                  qty > 0
                    ? "border-[var(--color-orange)]/60 bg-[var(--color-orange)]/[0.08]"
                    : "border-white/10 bg-white/[0.02]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => addItem(item)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="truncate text-[14px] font-medium text-white">{item.title}</p>
                  <p className="text-[12px] text-white/55">{usd(item.price)}</p>
                </button>
                {qty > 0 ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => stepItem(item.id, -1)}
                      aria-label={`Quitar ${item.title}`}
                      className="flex h-8 w-8 items-center justify-center border border-white/15 bg-black/40 text-white"
                    >
                      −
                    </button>
                    <span className="w-6 text-center text-[13px] font-semibold text-white">
                      {qty}
                    </span>
                    <button
                      type="button"
                      onClick={() => stepItem(item.id, 1)}
                      aria-label={`Sumar ${item.title}`}
                      className="flex h-8 w-8 items-center justify-center border border-[var(--color-orange)]/60 bg-[var(--color-orange)]/20 text-white"
                    >
                      +
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => addItem(item)}
                    className="h-8 border border-white/15 px-3 text-[12px] font-medium text-white/80 hover:border-[var(--color-orange)]/60 hover:text-white"
                  >
                    + Agregar
                  </button>
                )}
              </div>
            );
          })}
        </div>
        )}

        {/* Optional client + notes */}
        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input
            type="text"
            aria-label="Nombre del cliente"
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            maxLength={80}
            placeholder="Nombre del cliente (opcional)"
            className="h-9 border border-white/10 bg-black/35 px-3 text-[13px] text-white placeholder:text-white/30 focus:border-[var(--color-orange)]/60 focus:outline-none"
          />
          <input
            type="text"
            aria-label="Notas para cocina"
            value={notas}
            onChange={(e) => setNotas(e.target.value)}
            maxLength={500}
            placeholder="Notas para cocina (sin cebolla, término...)"
            className="h-9 border border-white/10 bg-black/35 px-3 text-[13px] text-white placeholder:text-white/30 focus:border-[var(--color-orange)]/60 focus:outline-none"
          />
        </div>
      </div>

      {/* Footer CTA */}
      <div className="border-t border-white/10 bg-black/60 px-4 py-3">
        {error && <p className="mb-2 text-[12px] text-red-400">{error}</p>}
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] uppercase tracking-[0.12em] text-white/45">Total ronda</p>
            <p className="text-[18px] font-semibold text-white">{usd(total)}</p>
          </div>
          <button
            type="button"
            disabled={lines.length === 0 || submitting}
            onClick={() => void submit()}
            className="h-11 bg-[var(--color-orange)] px-5 text-[13px] font-semibold uppercase tracking-[0.08em] text-black transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {submitting ? "Enviando..." : "Enviar a cocina"}
          </button>
        </div>
      </div>
    </div>
  );
}
