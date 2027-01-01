import { useMemo, useRef, useState } from "react";
import { fetchIdempotente } from "../../lib/idempotenciaClient";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { CATEGORIES } from "../../data/menu";
import { formatVes, resolveBsTotal } from "../../lib/money";
import { formatMesaLabel, type MesaRow } from "../../lib/mesas";
import { modifiersKey, parseModifierGroups, type SelectedModifier } from "../../lib/modificadores";
import { useModalLock } from "../../lib/useModalLock";
import { ModifierModal } from "../cart/ModifierModal";
import { EmptyState } from "../gm/ui";
import { ConfirmDialog, type ConfirmRequest } from "../gm/ConfirmDialog";
import { CariIcon } from "../ui/CariIcon";
import { itemCountLabel, usd, type CatalogItem, type CatalogSnapshot, type TicketLine } from "../pos/types";

import { isCleanInstallation } from "../../lib/installation";

const DEFAULT_CATEGORY_LABELS = new Map<string, string>(CATEGORIES.map((c) => [c.id, c.nombre]));
const MAX_LINE_QTY = 50;

type Props = {
  supabase: SupabaseClient<Database>;
  mesa: MesaRow;
  catalog: CatalogSnapshot;
  usdVes: number | null;
  onCancel: () => void;
  onCreated: (codigo: string) => void;
};

export function SalonOrderComposer({ supabase, mesa, catalog, usdVes, onCancel, onCreated }: Props) {
  const [lines, setLines] = useState<TicketLine[]>([]);
  const [category, setCategory] = useState<string>("all");
  const [catOpen, setCatOpen] = useState(false);
  const [ticketOpen, setTicketOpen] = useState(false);
  const [modItem, setModItem] = useState<CatalogItem | null>(null);
  const [noteFor, setNoteFor] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [nombre, setNombre] = useState("");
  const [notas, setNotas] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);
  const catDialogRef = useRef<HTMLDivElement>(null);
  const ticketRef = useRef<HTMLElement>(null);

  useModalLock({
    open: catOpen,
    containerRef: catDialogRef,
    onClose: () => setCatOpen(false),
  });
  const { keyboardInset: ticketKbInset } = useModalLock({
    open: ticketOpen,
    containerRef: ticketRef,
    onClose: () => setTicketOpen(false),
    trackKeyboard: true,
  });

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: 0 };
    for (const item of catalog.items) {
      if (!item.disponible) continue;
      counts.all += 1;
      counts[item.category] = (counts[item.category] ?? 0) + 1;
    }
    return counts;
  }, [catalog.items]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const item of catalog.items) {
      if (item.disponible) set.add(item.category);
    }
    return ["all", ...Array.from(set)];
  }, [catalog.items]);

  const CATEGORY_LABELS = isCleanInstallation()
    ? new Map<string, string>((catalog.categories ?? []).map((c) => [c.id, c.nombre]))
    : DEFAULT_CATEGORY_LABELS;
  const activeCategoryLabel = category === "all" ? "Todo" : (CATEGORY_LABELS.get(category) ?? category);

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
    for (const l of lines) map.set(l.id, (map.get(l.id) ?? 0) + l.qty);
    return map;
  }, [lines]);

  const total = useMemo(
    () => lines.reduce((acc, l) => acc + l.price * l.qty, 0),
    [lines],
  );
  const totalBs = resolveBsTotal(total, usdVes);
  const count = useMemo(() => lines.reduce((acc, l) => acc + l.qty, 0), [lines]);

  function addLine(
    item: { id: string; title: string; price: number },
    opts?: { qty?: number; notes?: string; modificadores?: SelectedModifier[]; modificadoresLabels?: string[] },
  ) {
    const mKey = modifiersKey(opts?.modificadores);
    const n = opts?.notes?.trim() || undefined;
    const inc = Math.max(1, Math.min(MAX_LINE_QTY, opts?.qty ?? 1));
    const stock = catalog.items.find((row) => row.id === item.id)?.stock;
    let exhausted = false;
    setLines((prev) => {
      const used = prev.reduce((sum, line) => (line.id === item.id ? sum + line.qty : sum), 0);
      const room = stock == null ? MAX_LINE_QTY : Math.max(0, stock - used);
      const addQty = Math.min(inc, room);
      if (addQty <= 0) {
        exhausted = true;
        return prev;
      }
      const idx = prev.findIndex(
        (l) => l.id === item.id && (l.notes || "") === (n || "") && modifiersKey(l.modificadores) === mKey,
      );
      if (idx === -1) {
        return [
          ...prev,
          {
            id: item.id,
            title: item.title,
            price: item.price,
            qty: addQty,
            notes: n,
            modificadores: opts?.modificadores,
            modificadoresLabels: opts?.modificadoresLabels,
          },
        ];
      }
      const next = [...prev];
      next[idx] = { ...next[idx], qty: Math.min(MAX_LINE_QTY, next[idx].qty + addQty) };
      return next;
    });
    if (exhausted && stock != null) {
      setError(`Sin stock suficiente: solo quedan ${stock} unidad${stock === 1 ? "" : "es"} de ${item.title}.`);
    } else {
      setError(null);
    }
  }

  function addItem(item: CatalogItem) {
    const groups = parseModifierGroups(item.modificadores);
    if (groups.length > 0) {
      setModItem({ ...item, modificadores: groups });
      return;
    }
    addLine(item);
  }

  function stepItem(index: number, delta: number) {
    setLines((prev) =>
      prev
        .map((l, idx) => {
          if (idx !== index) return l;
          const stock = catalog.items.find((row) => row.id === l.id)?.stock;
          const used = prev.reduce((sum, line, i) => (line.id === l.id && i !== index ? sum + line.qty : sum), 0);
          const room = stock == null ? MAX_LINE_QTY : Math.max(0, stock - used);
          return { ...l, qty: Math.min(MAX_LINE_QTY, room, l.qty + delta) };
        })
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

      const res = await fetchIdempotente("/api/pos/pedidos", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          items_json: lines.map((l) => ({
            id: l.id,
            qty: l.qty,
            notes: l.notes,
            modificadores: l.modificadores,
            modificadoresLabels: l.modificadoresLabels,
          })),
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
    <div className="flex min-h-0 flex-1 flex-col py-2 md:py-3">
      {/* Sub-header */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5 md:pb-3">
        <div className="flex items-center gap-2.5 sm:gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex min-h-9 items-center border border-white/15 bg-white/[0.04] px-3 text-[13px] font-semibold text-white/85 transition hover:border-white/30 hover:text-white"
          >
            ← Volver
          </button>
          <div>
            <p className="text-[11px] uppercase tracking-[0.14em] text-[var(--color-orange)]">
              Nueva ronda · {mesa.zona}
            </p>
            <h2 className="font-display text-[17px] uppercase leading-none tracking-tight text-white sm:text-[18px]">
              Mesa {formatMesaLabel(mesa)}
            </h2>
          </div>
        </div>
      </div>

      {/* POS-style responsive layout via global .staff-pos-split (survives Astro ClientRouter) */}
      <div className="staff-pos-split pt-2 md:pt-3">
        {/* Left: search + category modal trigger + POS-style product grid */}
        <section
          aria-label="Productos"
          aria-hidden={ticketOpen || undefined}
          className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
        >
          <div className="flex shrink-0 items-center gap-2 pb-2">
            <label className="relative min-w-0 flex-1">
              <span className="sr-only">Buscar producto</span>
              <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-white/35">
                <CariIcon name="search" size={16} />
              </span>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar producto…"
                className="h-11 w-full rounded-none border border-white/10 bg-[var(--color-panel)] pl-9 pr-9 text-base text-white placeholder:text-white/35 transition [appearance:none] focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-10 sm:text-[14px]"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Limpiar búsqueda"
                  className="absolute inset-y-0 right-0.5 flex w-9 items-center justify-center text-white/40 transition hover:text-white"
                >
                  <CariIcon name="x" size={15} />
                </button>
              )}
            </label>
            <button
              type="button"
              aria-haspopup="dialog"
              aria-expanded={catOpen}
              aria-label={`Categoría: ${activeCategoryLabel}`}
              title={activeCategoryLabel}
              onClick={() => setCatOpen(true)}
              className={`inline-flex h-11 shrink-0 items-center gap-1.5 border px-3 text-[12px] font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-10 ${
                category !== "all"
                  ? "border-[var(--color-orange)]/60 bg-[var(--color-orange)]/15 text-[var(--color-orange)]"
                  : "border-white/15 bg-[var(--color-panel)] text-white/85 hover:border-white/30 hover:text-white"
              }`}
            >
              <CariIcon name="grid" size={16} />
              <span className="max-w-[7rem] truncate">{activeCategoryLabel}</span>
            </button>
          </div>

          {filtered.length === 0 ? (
            <div className="mt-2 min-h-0 flex-1">
              <EmptyState icon="search" title="Sin productos" description="Probá otra categoría o limpiá la búsqueda." />
            </div>
          ) : (
            <div className="cari-scroll-ghost mt-2 grid min-h-0 flex-1 auto-rows-min grid-cols-2 content-start gap-1.5 overflow-y-auto overscroll-contain pb-[calc(5.25rem+env(safe-area-inset-bottom))] sm:grid-cols-3 lg:pb-1 lg:pr-2 lg:grid-cols-4 xl:grid-cols-5">
              {filtered.map((item) => {
                const qty = qtyById.get(item.id) ?? 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => addItem(item)}
                    className={`group relative flex min-h-[4.5rem] flex-col justify-between overflow-hidden border px-2.5 py-2 text-left transition duration-[var(--duration-fast)] active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] ${
                      qty > 0
                        ? "border-[var(--color-orange)]/60 bg-[var(--color-orange)]/[0.08]"
                        : "border-white/10 bg-[var(--color-panel)] hover:border-[var(--color-orange)]/55 hover:bg-white/[0.035]"
                    }`}
                  >
                    <span className="pr-6 text-[13px] font-semibold leading-snug text-white/90">{item.title}</span>
                    {category === "all" && (
                      <span className="mt-0.5 text-[11px] text-white/55">{CATEGORY_LABELS.get(item.category) ?? item.category}</span>
                    )}
                    <span className="mt-1.5 text-[13px] font-bold tabular-nums text-[var(--color-orange)]">
                      {usd(item.price)}
                    </span>
                    {qty > 0 ? (
                      <span className="absolute right-2 top-2 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--color-orange)] px-1 text-[11px] font-bold tabular-nums text-black">
                        {qty}
                      </span>
                    ) : (
                      <span className="absolute right-2 top-2 text-white/25 transition group-hover:text-[var(--color-orange)]">
                        <CariIcon name="plus" size={15} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Mobile ticket backdrop */}
        {ticketOpen && (
          <button
            type="button"
            aria-label="Cerrar ticket"
            onClick={() => setTicketOpen(false)}
            className="fixed inset-0 z-[75] bg-black/70 backdrop-blur-sm lg:hidden"
          />
        )}

        {/* Right: Ticket (bottom sheet on mobile, fixed aside on md+) */}
        <aside
          ref={ticketRef}
          tabIndex={-1}
          aria-label="Ticket de ronda"
          role={ticketOpen ? "dialog" : undefined}
          aria-modal={ticketOpen ? true : undefined}
          style={
            ticketOpen && ticketKbInset > 0
              ? { bottom: ticketKbInset, maxHeight: `calc(100dvh - ${ticketKbInset + 16}px)` }
              : undefined
          }
          className={`${
            ticketOpen ? "fixed inset-x-0 bottom-0 z-[80] flex max-h-[88dvh]" : "hidden"
          } min-h-0 flex-col border border-b-0 border-white/10 bg-[var(--color-panel)] p-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] shadow-[var(--shadow-lift)] focus:outline-none lg:static lg:flex lg:h-full lg:max-h-full lg:border-b lg:pb-3.5 lg:shadow-none`}
        >
          <div className="flex shrink-0 items-center justify-between border-b border-white/10 pb-2">
            <div className="flex items-center gap-2">
              <span className="text-[var(--color-orange)]">
                <CariIcon name="bag" size={16} />
              </span>
              <h3 className="text-[14px] font-bold text-white">
                Mesa {mesa.numero}
              </h3>
              <span className="text-[12px] tabular-nums text-white/60">{itemCountLabel(count)}</span>
            </div>
            <div className="flex items-center gap-0.5">
              {lines.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setConfirmReq({
                      title: "Vaciar ronda",
                      message: "¿Vaciar la ronda actual? Se pierden los ítems que todavía no enviaste a cocina.",
                      confirmLabel: "Vaciar",
                      danger: true,
                      onConfirm: () => {
                        setLines([]);
                        setError(null);
                      },
                    })
                  }
                  aria-label="Vaciar ronda"
                  title="Vaciar ronda"
                  className="inline-flex h-11 w-11 items-center justify-center text-white/60 transition hover:text-red-300 md:h-8 md:w-8"
                >
                  <CariIcon name="trash" size={15} />
                </button>
              )}
              <button
                type="button"
                onClick={() => setTicketOpen(false)}
                aria-label="Cerrar ticket"
                className="inline-flex h-11 w-11 items-center justify-center text-white/75 hover:text-white lg:hidden"
              >
                <CariIcon name="x" size={16} />
              </button>
            </div>
          </div>

          <div className="cari-scroll-ghost min-h-0 flex-1 overflow-y-auto overscroll-contain py-1.5 lg:pr-2">
            {lines.length === 0 ? (
              <div className="flex min-h-24 flex-col items-center justify-center text-center">
                <span className="text-white/15">
                  <CariIcon name="bag" size={24} />
                </span>
                <p className="mt-2 text-[13px] text-white/35">Tocá un producto para empezar</p>
              </div>
            ) : (
              <ul>
                {lines.map((line, i) => (
                  <li
                    key={`${line.id}-${i}`}
                    className="border-b border-white/[0.06] py-1.5 text-[13px] last:border-0"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-white">{line.title}</p>
                        {line.modificadoresLabels && line.modificadoresLabels.length > 0 && (
                          <p className="mt-0.5 text-[11px] text-white/50">
                            {line.modificadoresLabels.join(" · ")}
                          </p>
                        )}
                        <button
                          type="button"
                          onClick={() => setNoteFor(noteFor === i ? null : i)}
                          className="mt-0.5 text-[11px] font-medium text-[var(--color-link)] hover:underline"
                        >
                          {line.notes ? "Editar nota" : "Nota"}
                        </button>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => stepItem(i, -1)}
                          aria-label={`Quitar uno de ${line.title}`}
                          className="flex h-9 w-9 items-center justify-center border border-white/10 bg-black/40 text-[13px] text-white/80 hover:border-white/25 hover:text-white sm:h-7 sm:w-7"
                        >
                          −
                        </button>
                        <span className="w-5 text-center text-[12px] font-bold tabular-nums text-white">
                          {line.qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => stepItem(i, 1)}
                          aria-label={`Agregar uno de ${line.title}`}
                          className="flex h-9 w-9 items-center justify-center border border-white/10 bg-black/40 text-[13px] text-white/80 hover:border-white/25 hover:text-white sm:h-7 sm:w-7"
                        >
                          +
                        </button>
                      </div>
                      <span className="w-14 text-right tabular-nums text-white/80">
                        {usd(line.price * line.qty)}
                      </span>
                    </div>
                    {(noteFor === i || line.notes) && (
                      <input
                        type="text"
                        value={line.notes ?? ""}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((l, idx) => (idx === i ? { ...l, notes: e.target.value } : l)),
                          )
                        }
                        placeholder="Sin cebolla, término medio…"
                        aria-label={`Nota para ${line.title}`}
                        maxLength={200}
                        className="mt-1.5 h-9 w-full border border-white/10 bg-black/40 px-2.5 text-base text-white placeholder:text-white/30 focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-8 sm:text-[12px]"
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="shrink-0 space-y-2 border-t border-white/10 pt-2.5">
            <input
              type="text"
              aria-label="Nombre del cliente"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              maxLength={80}
              placeholder="Nombre (opcional)"
              className="h-10 w-full border border-white/10 bg-black/40 px-2.5 text-base text-white placeholder:text-white/30 focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-9 sm:text-[13px]"
            />
            <input
              type="text"
              aria-label="Notas para cocina"
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
              maxLength={500}
              placeholder="Nota del pedido (opcional)"
              className="h-10 w-full border border-white/10 bg-black/40 px-2.5 text-base text-white placeholder:text-white/30 focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-9 sm:text-[13px]"
            />

            {error && (
              <p className="text-[12px] text-red-400" role="alert">
                {error}
              </p>
            )}

            <div className="flex items-baseline justify-between border-t border-white/10 pt-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-white/45">
                Total
              </span>
              <span className="text-right">
                <span className="block font-display text-[20px] leading-none tabular-nums text-[var(--color-orange)]">
                  {usd(total)}
                </span>
                {totalBs != null && (
                  <span className="mt-0.5 block text-[12px] font-semibold tabular-nums text-white/75">
                    Bs {formatVes(totalBs)}
                  </span>
                )}
              </span>
            </div>

            <button
              type="button"
              disabled={lines.length === 0 || submitting}
              onClick={() => void submit()}
              className="flex min-h-11 w-full items-center justify-center gap-2 bg-[var(--color-orange)] px-4 text-[14px] font-bold text-black transition hover:bg-[var(--color-orange-soft)] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
            >
              <CariIcon name="check" size={16} />
              {submitting ? "Enviando…" : "Enviar a cocina"}
            </button>
          </div>
        </aside>
      </div>

      {/* Category picker modal (matches POS Register) */}
      {catOpen && (
        <div
          ref={catDialogRef}
          role="dialog"
          aria-modal="true"
          aria-label="Filtrar por categoría"
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCatOpen(false);
          }}
        >
          <div className="w-full max-w-sm border border-white/15 bg-[var(--color-bg-elevated)] shadow-[var(--shadow-lift)]">
            <header className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              <h3 className="font-display text-[15px] uppercase tracking-tight text-white">Categorías</h3>
              <button
                type="button"
                onClick={() => setCatOpen(false)}
                aria-label="Cerrar"
                className="inline-flex h-9 w-9 items-center justify-center text-white/50 transition hover:text-white"
              >
                <CariIcon name="x" size={16} />
              </button>
            </header>
            <ul className="cari-scroll-ghost max-h-[min(28rem,70svh)] overflow-y-auto overscroll-contain">
              {categories.map((cat) => {
                const selected = cat === category;
                const label = cat === "all" ? "Todo" : (CATEGORY_LABELS.get(cat) ?? cat);
                const catCount = categoryCounts[cat] ?? 0;
                return (
                  <li key={cat}>
                    <button
                      type="button"
                      aria-current={selected ? "true" : undefined}
                      onClick={() => {
                        setCategory(cat);
                        setQuery("");
                        setCatOpen(false);
                      }}
                      className={`flex w-full items-center gap-3 border-b border-white/[0.06] px-4 py-3.5 text-left transition hover:bg-white/[0.04] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-orange)] ${
                        selected ? "text-[var(--color-orange)]" : "text-white/85"
                      }`}
                    >
                      <span className="min-w-0 flex-1 text-[15px] font-semibold">{label}</span>
                      <span className="text-[12px] tabular-nums text-white/35">{catCount}</span>
                      {selected ? <CariIcon name="check" size={16} /> : <span className="w-4" aria-hidden="true" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
      {/* Mobile floating ticket bar (matches POS Register) */}
      <button
        type="button"
        onClick={() => setTicketOpen(true)}
        aria-label={`Abrir ronda, ${itemCountLabel(count)}, total ${usd(total)}`}
        className={`${
          ticketOpen ? "hidden" : "flex"
        } fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-[45] min-h-14 items-center gap-3 bg-[var(--color-orange)] px-3.5 text-left text-black shadow-[var(--shadow-glow)] transition active:scale-[0.99] lg:hidden`}
      >
        <span className="relative flex h-9 w-9 items-center justify-center bg-black/10">
          <CariIcon name="bag" size={18} />
          {count > 0 && (
            <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-black px-1 text-[10px] font-bold text-white">
              {count}
            </span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-bold">{lines.length ? "Ver ronda" : "Ronda vacía"}</span>
          <span className="block text-[11px] text-black/60">
            {lines.length ? "Revisar notas y enviar a cocina" : "Agregá productos del menú"}
          </span>
        </span>
        <span className="text-right">
          <span className="block text-lg font-bold tabular-nums">{usd(total)}</span>
          {totalBs != null && (
            <span className="block text-[11px] font-semibold tabular-nums text-black/65">
              Bs {formatVes(totalBs)}
            </span>
          )}
        </span>
      </button>

      {modItem && modItem.modificadores && (
        <ModifierModal
          open
          item={modItem}
          onClose={() => setModItem(null)}
          onConfirm={({ qty, unitPrice, modificadores, modificadoresLabels, notes }) => {
            addLine(
              {
                id: modItem.id,
                title: modItem.title,
                price: unitPrice,
              },
              { qty, notes, modificadores, modificadoresLabels },
            );
            setModItem(null);
          }}
        />
      )}
      <ConfirmDialog request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}
