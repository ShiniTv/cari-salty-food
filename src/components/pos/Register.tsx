import { useCallback, useMemo, useState } from "react";
import { CATEGORIES } from "../../data/menu";
import {
  METODOS_PAGO,
  METODO_PAGO_LABELS,
  POS_TIPOS,
  TIPO_LABELS,
  type MetodoPago,
  type PosTipo,
} from "../../lib/pos";
import { Badge, Card, EmptyState, Icon, inputClass, Spinner, Toggle } from "../gm/ui";
import { usd, type CatalogSnapshot, type TicketLine } from "./types";

type SubmitResult = { ok: true; codigo: string; total: number } | { ok: false; error: string };

export function Register({
  catalog,
  onSubmit,
  onDone,
}: {
  catalog: CatalogSnapshot;
  onSubmit: (payload: Record<string, unknown>) => Promise<SubmitResult>;
  onDone: (codigo: string) => void;
}) {
  const [lines, setLines] = useState<TicketLine[]>([]);
  const [category, setCategory] = useState<string>("burgers");
  const [search, setSearch] = useState("");
  const [tipo, setTipo] = useState<PosTipo>("local");
  const [mesa, setMesa] = useState("");
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [direccion, setDireccion] = useState("");
  const [zonaId, setZonaId] = useState(catalog.zonas[0]?.id ?? "");
  const [notas, setNotas] = useState("");
  const [cobrado, setCobrado] = useState(false);
  const [metodoPago, setMetodoPago] = useState<MetodoPago>("efectivo");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [noteFor, setNoteFor] = useState<string | null>(null);

  const add = useCallback((item: { id: string; title: string; price: number }) => {
    setLines((prev) => {
      const hit = prev.find((l) => l.id === item.id && !l.notes);
      if (hit) return prev.map((l) => (l === hit ? { ...l, qty: Math.min(50, l.qty + 1) } : l));
      return [...prev, { id: item.id, title: item.title, price: item.price, qty: 1 }];
    });
  }, []);

  const setQty = useCallback((index: number, delta: number) => {
    setLines((prev) =>
      prev
        .map((l, i) => (i === index ? { ...l, qty: Math.min(50, l.qty + delta) } : l))
        .filter((l) => l.qty > 0),
    );
  }, []);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalog.items.filter((i) => {
      if (!i.disponible) return false;
      if (q) return i.title.toLowerCase().includes(q);
      return i.category === category;
    });
  }, [catalog.items, category, search]);

  const totals = useMemo(() => {
    const subtotal = Math.round(lines.reduce((acc, l) => acc + l.price * l.qty, 0) * 100) / 100;
    const pct = catalog.descuento_pct || 0;
    const descuento = pct > 0 ? Math.round(subtotal * (pct / 100) * 100) / 100 : 0;
    const zona = catalog.zonas.find((z) => z.id === zonaId);
    const envio = tipo === "delivery" ? (zona?.costo_usd ?? 0) : 0;
    return {
      subtotal,
      descuento,
      pct,
      envio,
      total: Math.round((subtotal - descuento + envio) * 100) / 100,
    };
  }, [lines, catalog.descuento_pct, catalog.zonas, zonaId, tipo]);

  function reset() {
    setLines([]);
    setMesa("");
    setNombre("");
    setTelefono("");
    setDireccion("");
    setNotas("");
    setCobrado(false);
    setNoteFor(null);
    setTipo("local");
  }

  async function confirm() {
    if (lines.length === 0) return;
    setSending(true);
    setError(null);
    const result = await onSubmit({
      items_json: lines.map((l) => ({ id: l.id, qty: l.qty, notes: l.notes || undefined })),
      tipo,
      nombre_cliente: nombre.trim() || null,
      telefono: telefono.trim() || null,
      direccion: direccion.trim() || null,
      mesa: mesa.trim() || null,
      zona_id: tipo === "delivery" ? zonaId : null,
      notas: notas.trim() || null,
      cobrado,
      metodo_pago: cobrado ? metodoPago : null,
    });
    setSending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    reset();
    onDone(result.codigo);
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_380px]">
      {/* -------- Product grid -------- */}
      <section aria-label="Productos" className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative flex-1 min-w-[200px]">
            <span className="sr-only">Buscar producto</span>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar producto…"
              className={inputClass}
            />
          </label>
        </div>

        {!search && (
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Categorías">
            {CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                role="tab"
                aria-selected={category === c.id}
                onClick={() => setCategory(c.id)}
                className={`min-h-11 px-4 text-[14px] font-medium transition duration-[var(--duration-fast)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] ${
                  category === c.id
                    ? "bg-[var(--color-orange)] text-black"
                    : "border border-white/12 bg-white/[0.03] text-white/60 hover:border-white/30 hover:text-white"
                }`}
              >
                {c.nombre}
              </button>
            ))}
          </div>
        )}

        {visible.length === 0 ? (
          <EmptyState icon="search" title="Sin productos" description="Probá otra categoría o limpiá la búsqueda." />
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {visible.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => add(item)}
                className="group flex min-h-[104px] flex-col justify-between border border-white/12 bg-[var(--color-panel)] p-3 text-left transition duration-[var(--duration-fast)] hover:border-[var(--color-orange)]/60 active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
              >
                <span className="text-[15px] font-medium leading-tight text-white">{item.title}</span>
                <span className="mt-2 font-display text-lg text-[var(--color-orange)]">{usd(item.price)}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* -------- Ticket -------- */}
      <aside aria-label="Ticket" className="lg:sticky lg:top-20 lg:self-start">
        <Card className="flex max-h-[calc(100svh-6rem)] flex-col p-4">
          <header className="flex items-center justify-between border-b border-white/10 pb-3">
            <h2 className="font-display text-lg uppercase tracking-tight">Ticket</h2>
            {lines.length > 0 && (
              <button
                type="button"
                onClick={reset}
                className="min-h-9 px-2 text-[13px] text-white/45 transition hover:text-red-300"
              >
                Vaciar
              </button>
            )}
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto py-3">
            {lines.length === 0 ? (
              <p className="py-8 text-center text-[14px] text-white/35">Tocá un producto para empezar</p>
            ) : (
              <ul className="space-y-3">
                {lines.map((line, i) => (
                  <li key={`${line.id}-${i}`} className="border-b border-white/[0.06] pb-3 last:border-0">
                    <div className="flex items-start justify-between gap-2">
                      <span className="min-w-0 text-[15px] leading-tight text-white">{line.title}</span>
                      <span className="shrink-0 text-[15px] tabular-nums text-white/70">
                        {usd(line.price * line.qty)}
                      </span>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setQty(i, -1)}
                        aria-label={`Quitar uno de ${line.title}`}
                        className="inline-flex h-10 w-10 items-center justify-center border border-white/12 text-white/70 transition hover:border-white/30 hover:text-white"
                      >
                        <Icon name="minus" className="h-4 w-4" />
                      </button>
                      <span className="w-8 text-center text-[15px] font-semibold tabular-nums">{line.qty}</span>
                      <button
                        type="button"
                        onClick={() => setQty(i, 1)}
                        aria-label={`Agregar uno de ${line.title}`}
                        className="inline-flex h-10 w-10 items-center justify-center border border-white/12 text-white/70 transition hover:border-white/30 hover:text-white"
                      >
                        <Icon name="plus" className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setNoteFor(noteFor === `${line.id}-${i}` ? null : `${line.id}-${i}`)}
                        className="ml-auto min-h-10 px-2 text-[13px] text-[var(--color-link)] transition hover:underline"
                      >
                        {line.notes ? "Editar nota" : "Nota"}
                      </button>
                    </div>
                    {(noteFor === `${line.id}-${i}` || line.notes) && (
                      <input
                        type="text"
                        value={line.notes ?? ""}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((l, idx) => (idx === i ? { ...l, notes: e.target.value } : l)),
                          )
                        }
                        placeholder="Sin cebolla, término medio…"
                        maxLength={200}
                        className={`${inputClass} mt-2 py-2 text-[14px]`}
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* -------- Order type -------- */}
          <div className="border-t border-white/10 pt-3">
            <div className="grid grid-cols-3 gap-2">
              {POS_TIPOS.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTipo(t)}
                  className={`min-h-11 text-[13px] font-medium transition duration-[var(--duration-fast)] ${
                    tipo === t
                      ? "bg-[var(--color-orange)] text-black"
                      : "border border-white/12 bg-white/[0.03] text-white/60 hover:text-white"
                  }`}
                >
                  {TIPO_LABELS[t]}
                </button>
              ))}
            </div>

            <div className="mt-3 space-y-2">
              {tipo === "local" && (
                <input
                  type="text"
                  value={mesa}
                  onChange={(e) => setMesa(e.target.value)}
                  placeholder="Mesa (opcional)"
                  maxLength={20}
                  className={`${inputClass} py-2.5 text-[14px]`}
                />
              )}
              <input
                type="text"
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder={tipo === "local" ? "Nombre (opcional)" : "Nombre del cliente"}
                maxLength={80}
                className={`${inputClass} py-2.5 text-[14px]`}
              />
              {tipo !== "local" && (
                <input
                  type="tel"
                  value={telefono}
                  onChange={(e) => setTelefono(e.target.value)}
                  placeholder={tipo === "delivery" ? "Teléfono (requerido)" : "Teléfono (opcional)"}
                  maxLength={30}
                  className={`${inputClass} py-2.5 text-[14px]`}
                />
              )}
              {tipo === "delivery" && (
                <>
                  <input
                    type="text"
                    value={direccion}
                    onChange={(e) => setDireccion(e.target.value)}
                    placeholder="Dirección"
                    maxLength={240}
                    className={`${inputClass} py-2.5 text-[14px]`}
                  />
                  <select
                    value={zonaId}
                    onChange={(e) => setZonaId(e.target.value)}
                    aria-label="Zona de delivery"
                    className={`${inputClass} py-2.5 text-[14px]`}
                  >
                    {catalog.zonas.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.nombre} · {usd(z.costo_usd)}
                      </option>
                    ))}
                  </select>
                </>
              )}
              <input
                type="text"
                value={notas}
                onChange={(e) => setNotas(e.target.value)}
                placeholder="Nota del pedido (opcional)"
                maxLength={500}
                className={`${inputClass} py-2.5 text-[14px]`}
              />
            </div>
          </div>

          {/* -------- Totals + payment -------- */}
          <div className="mt-3 space-y-1.5 border-t border-white/10 pt-3 text-[14px]">
            <Row label="Subtotal" value={usd(totals.subtotal)} />
            {totals.descuento > 0 && (
              <Row label={`Descuento ${totals.pct}%`} value={`− ${usd(totals.descuento)}`} tone="green" />
            )}
            {totals.envio > 0 && <Row label="Envío" value={usd(totals.envio)} />}
            <div className="flex items-center justify-between pt-1.5">
              <span className="font-display text-lg uppercase tracking-tight">Total</span>
              <span className="font-display text-2xl text-[var(--color-orange)] tabular-nums">
                {usd(totals.total)}
              </span>
            </div>
          </div>

          <div className="mt-3 border-t border-white/10 pt-3">
            <label className="flex items-center justify-between gap-3 text-[14px] text-white/70">
              <span>
                Cobrar ahora
                {tipo === "local" && <span className="block text-[12px] text-white/35">En local se cobra al final</span>}
              </span>
              <Toggle checked={cobrado} onChange={() => setCobrado((c) => !c)} label="Cobrar ahora" />
            </label>
            {cobrado && (
              <div className="mt-3 grid grid-cols-2 gap-2">
                {METODOS_PAGO.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMetodoPago(m)}
                    className={`min-h-11 text-[13px] font-medium transition ${
                      metodoPago === m
                        ? "bg-white/15 text-white"
                        : "border border-white/12 bg-white/[0.03] text-white/55 hover:text-white"
                    }`}
                  >
                    {METODO_PAGO_LABELS[m]}
                  </button>
                ))}
              </div>
            )}
          </div>

          {error && (
            <p className="mt-3 border border-red-400/40 bg-red-500/10 px-3 py-2 text-[13px] text-red-200" role="alert">
              {error}
            </p>
          )}

          <button
            type="button"
            disabled={lines.length === 0 || sending}
            onClick={() => void confirm()}
            className="mt-3 flex min-h-14 w-full items-center justify-center gap-2 bg-[var(--color-orange)] text-[16px] font-semibold uppercase tracking-wide text-black transition duration-[var(--duration-fast)] hover:bg-[var(--color-orange-soft)] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
          >
            {sending ? <Spinner /> : <Icon name="check" className="h-5 w-5" />}
            {cobrado ? "Cobrar y enviar" : tipo === "local" ? "Enviar a cocina" : "Registrar pedido"}
          </button>
          {!cobrado && tipo !== "local" && (
            <p className="mt-2 flex items-center gap-1.5 text-[12px] text-white/40">
              <Badge tone="orange">Sin cobrar</Badge>
              Queda esperando pago, no pasa a cocina.
            </p>
          )}
        </Card>
      </aside>
    </div>
  );
}

function Row({ label, value, tone }: { label: string; value: string; tone?: "green" }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-white/45">{label}</span>
      <span className={`tabular-nums ${tone === "green" ? "text-emerald-300" : "text-white/75"}`}>{value}</span>
    </div>
  );
}
