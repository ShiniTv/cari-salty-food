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
    <div className="flex min-h-0 flex-1 flex-col py-3">
      {/* Sub-header */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex min-h-9 items-center border border-white/15 bg-white/[0.04] px-3.5 text-[13px] font-semibold text-white/85 transition hover:border-white/30 hover:text-white"
          >
            ← Volver
          </button>
          <div>
            <p className="text-[11px] uppercase tracking-[0.14em] text-[var(--color-orange)]">
              Nueva ronda · {mesa.zona}
            </p>
            <h2 className="font-display text-[18px] uppercase leading-none tracking-tight text-white">
              Mesa {formatMesaLabel(mesa)}
            </h2>
          </div>
        </div>
        {count > 0 && (
          <span className="text-[13px] font-medium tabular-nums text-white/75 lg:hidden">
            {count} {count === 1 ? "ítem" : "ítems"} · {usd(total)}
          </span>
        )}
      </div>

      {/* 2-column POS-style layout on desktop, stacked on mobile */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 pt-3 lg:grid-cols-[minmax(0,1fr)_21rem]">
        {/* Left: search + categories + products */}
        <section aria-label="Productos" className="flex min-h-0 min-w-0 flex-col overflow-hidden">
          <div className="shrink-0 space-y-2 pb-3">
            <input
              type="search"
              aria-label="Buscar plato o bebida"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar plato o bebida..."
              className="h-9 w-full border border-white/12 bg-black/45 px-3 text-[13px] text-white placeholder:text-white/35 focus:border-[var(--color-orange)]/70 focus:outline-none"
            />
            <div className="flex gap-1.5 overflow-x-auto pb-0.5">
              {categories.map((cat) => {
                const active = cat === category;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`shrink-0 border px-3 py-1 text-[12px] font-medium transition ${
                      active
                        ? "border-[var(--color-orange)] bg-[var(--color-orange)]/15 text-white"
                        : "border-white/10 bg-[var(--color-panel)] text-white/60 hover:border-white/25 hover:text-white"
                    }`}
                  >
                    {cat === "all" ? "Todo" : (CATEGORY_LABELS.get(cat) ?? cat)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="cari-scroll-ghost min-h-0 flex-1 overflow-y-auto overscroll-contain pr-2">
            {filtered.length === 0 ? (
              <p className="border border-white/10 bg-[var(--color-panel)] p-6 text-center text-[13px] text-white/55">
                No encontramos productos con ese filtro.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {filtered.map((item) => {
                  const qty = qtyById.get(item.id) ?? 0;
                  return (
                    <div
                      key={item.id}
                      className={`flex items-center justify-between gap-3 border p-3 transition ${
                        qty > 0
                          ? "border-[var(--color-orange)]/60 bg-[var(--color-orange)]/[0.08]"
                          : "border-white/10 bg-[var(--color-panel)] hover:border-white/25"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => addItem(item)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate text-[14px] font-medium text-white">{item.title}</p>
                        <p className="mt-0.5 text-[12px] tabular-nums text-white/55">{usd(item.price)}</p>
                      </button>
                      {qty > 0 ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => stepItem(item.id, -1)}
                            aria-label={`Quitar ${item.title}`}
                            className="flex h-8 w-8 items-center justify-center border border-white/15 bg-black/45 text-white hover:border-white/35"
                          >
                            −
                          </button>
                          <span className="w-6 text-center text-[13px] font-semibold tabular-nums text-white">
                            {qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => stepItem(item.id, 1)}
                            aria-label={`Sumar ${item.title}`}
                            className="flex h-8 w-8 items-center justify-center border border-[var(--color-orange)]/60 bg-[var(--color-orange)]/20 text-white hover:bg-[var(--color-orange)]/30"
                          >
                            +
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => addItem(item)}
                          className="h-8 border border-white/15 bg-black/30 px-3 text-[12px] font-medium text-white/80 hover:border-[var(--color-orange)]/60 hover:text-white"
                        >
                          + Agregar
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Right: Ticket (matches POS Register aside) */}
        <aside
          aria-label="Ticket de ronda"
          className="flex min-h-0 flex-col border border-white/10 bg-[var(--color-panel)] p-3.5"
        >
          <div className="flex shrink-0 items-center justify-between border-b border-white/10 pb-2.5">
            <h3 className="font-display text-[14px] uppercase tracking-tight text-white">
              Ticket · Mesa {mesa.numero}
            </h3>
            <span className="text-[12px] tabular-nums text-white/45">
              {count} {count === 1 ? "ítem" : "ítems"}
            </span>
          </div>

          <div className="cari-scroll-ghost min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain py-3 pr-1">
            {lines.length === 0 ? (
              <p className="py-6 text-center text-[12px] text-white/40">
                Tocá un producto para sumarlo a la ronda.
              </p>
            ) : (
              lines.map((line) => (
                <div key={line.id} className="flex items-center justify-between gap-2 text-[13px]">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-white">{line.title}</p>
                    <p className="text-[11px] tabular-nums text-white/45">
                      {line.qty} × {usd(line.price)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => stepItem(line.id, -1)}
                      aria-label={`Quitar uno de ${line.title}`}
                      className="flex h-6 w-6 items-center justify-center border border-white/15 bg-black/40 text-[12px] text-white/80 hover:text-white"
                    >
                      −
                    </button>
                    <button
                      type="button"
                      onClick={() => stepItem(line.id, 1)}
                      aria-label={`Agregar uno de ${line.title}`}
                      className="flex h-6 w-6 items-center justify-center border border-white/15 bg-black/40 text-[12px] text-white/80 hover:text-white"
                    >
                      +
                    </button>
                  </div>
                  <span className="w-14 text-right tabular-nums text-white/80">
                    {usd(line.price * line.qty)}
                  </span>
                </div>
              ))
            )}
          </div>

          <div className="shrink-0 space-y-2 border-t border-white/10 pt-3">
            <input
              type="text"
              aria-label="Nombre del cliente"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              maxLength={80}
              placeholder="Nombre del cliente (opcional)"
              className="h-9 w-full border border-white/10 bg-black/40 px-3 text-[13px] text-white placeholder:text-white/30 focus:border-[var(--color-orange)]/60 focus:outline-none"
            />
            <input
              type="text"
              aria-label="Notas para cocina"
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
              maxLength={500}
              placeholder="Notas para cocina (sin cebolla, término...)"
              className="h-9 w-full border border-white/10 bg-black/40 px-3 text-[13px] text-white placeholder:text-white/30 focus:border-[var(--color-orange)]/60 focus:outline-none"
            />

            {error && (
              <p className="text-[12px] text-red-400" role="alert">
                {error}
              </p>
            )}

            <div className="flex items-baseline justify-between pt-1">
              <span className="text-[11px] uppercase tracking-[0.12em] text-white/45">Total ronda</span>
              <span className="font-display text-[20px] tabular-nums text-white">{usd(total)}</span>
            </div>

            <button
              type="button"
              disabled={lines.length === 0 || submitting}
              onClick={() => void submit()}
              className="flex min-h-11 w-full items-center justify-center rounded-[var(--radius-cta)] bg-[var(--color-orange)] px-5 text-[14px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {submitting ? "Enviando..." : "Enviar a cocina"}
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
