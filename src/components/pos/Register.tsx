import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { crearClaveIdempotencia } from "../../lib/idempotenciaClient";
import {
  borrarBorradorPos,
  guardarBorradorPos,
  leerBorradorPos,
  type PosBorrador,
} from "../../lib/posBorrador";
import { CATEGORIES as DEFAULT_CATEGORIES } from "../../data/menu";
import { isCleanInstallation } from "../../lib/installation";
import { POS_TIPOS, posPedidoRequestSchema, TIPO_LABELS, type MetodoPago, type PosTipo } from "../../lib/pos";
import { referenciaLocal, type PedidoEnCola } from "../../lib/posCola";
import { useModulos } from "../../lib/useModulos";
import { modifiersKey, parseModifierGroups, type SelectedModifier } from "../../lib/modificadores";
import { useModalLock } from "../../lib/useModalLock";
import { MetodoPagoPicker } from "./MetodoPagoPicker";
import { formatVes, resolveBsTotal } from "../../lib/money";
import { ModifierModal } from "../cart/ModifierModal";
import { Badge, Card, EmptyState, inputClass, Spinner, Toggle } from "../gm/ui";
import { MenuSelect } from "../gm/MenuSelect";
import { ConfirmDialog, type ConfirmRequest } from "../gm/ConfirmDialog";
import { CariIcon, type CariIconName } from "../ui/CariIcon";
import { itemCountLabel, usd, type CatalogItem, type CatalogSnapshot, type TicketLine } from "./types";

type SubmitResult =
  | { ok: true; codigo: string; total: number }
  | { ok: false; error: string; incierto?: boolean };

const TYPE_ICONS: Record<PosTipo, CariIconName> = {
  local: "home",
  pickup: "bag",
  delivery: "truck",
};

const QUICK_NOTE_CHIPS = [
  "Sin cebolla",
  "Sin salsas",
  "Bien cocido",
  "Extra salsa",
  "Para llevar",
  "Alérgico",
] as const;

function toggleNoteChip(current: string | undefined, chip: string): string {
  const parts = (current ?? "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const exists = parts.some((p) => p.toLowerCase() === chip.toLowerCase());
  const next = exists
    ? parts.filter((p) => p.toLowerCase() !== chip.toLowerCase())
    : [...parts, chip];
  return next.join(", ").slice(0, 200);
}

export function Register({
  catalog,
  mesas = [],
  usdVes,
  onSubmit,
  onDone,
  draftUserId,
  conexion = "online",
  onEncolar,
  hayEnCola = false,
  conDelivery = true,
}: {
  catalog: CatalogSnapshot;
  mesas?: { id: string; numero: number; etiqueta: string | null }[];
  usdVes: number | null;
  onSubmit: (payload: Record<string, unknown>, clave?: string) => Promise<SubmitResult>;
  onDone: (codigo: string) => void;
  draftUserId?: string;
  conexion?: "online" | "offline" | "checking";
  /** Guarda el pedido en este dispositivo cuando no hay conexión. */
  onEncolar?: (item: PedidoEnCola) => { ok: true } | { ok: false; error: string };
  /** Con pedidos en espera, los nuevos se encolan para respetar el orden. */
  hayEnCola?: boolean;
  conDelivery?: boolean;
}) {
  const { cocina } = useModulos();
  const [tipoElegido, setTipo] = useState<PosTipo>("local");
  const [lines, setLines] = useState<TicketLine[]>([]);
  const [selectedCategory, setCategory] = useState<string>("burgers");
  const clean = isCleanInstallation();
  const CATEGORIES: { id: string; nombre: string }[] = useMemo(() => {
    if (!clean) return DEFAULT_CATEGORIES;
    if (catalog.categories) return catalog.categories;
    return Array.from(new Set(catalog.items.map((i) => i.category))).map((id) => ({ id, nombre: id }));
  }, [clean, catalog.categories, catalog.items]);
  const category =
    clean && !CATEGORIES.some((c) => c.id === selectedCategory)
      ? CATEGORIES[0]?.id ?? ""
      : selectedCategory;
  const [search, setSearch] = useState("");
  const [pendiente, setPendiente] = useState<PosBorrador["pendiente"]>(null);
  // Un envío sin confirmar conserva su tipo original.
  const tipo: PosTipo = !conDelivery && tipoElegido === "delivery" && !pendiente ? "pickup" : tipoElegido;
  const tipos = POS_TIPOS.filter((t) => conDelivery || t !== "delivery" || tipo === "delivery");
  const [retiroTercero, setRetiroTercero] = useState(false);
  const [repartoExterno, setRepartoExterno] = useState(false);
  const [mesa, setMesa] = useState("");
  const [mesaId, setMesaId] = useState("");
  const [nombre, setNombre] = useState("");
  const [ciRif, setCiRif] = useState("");
  const [telefono, setTelefono] = useState("");
  const [direccion, setDireccion] = useState("");
  const [zonaId, setZonaId] = useState(catalog.zonas[0]?.id ?? "");
  const [notas, setNotas] = useState("");
  const [cuponInput, setCuponInput] = useState("");
  const [cuponAplicado, setCuponAplicado] = useState<{ codigo: string; descuento_usd: number } | null>(null);
  const [cuponBusy, setCuponBusy] = useState(false);
  const [cuponError, setCuponError] = useState<string | null>(null);
  const [cobrado, setCobrado] = useState(false);
  const [metodoPago, setMetodoPago] = useState<MetodoPago>("efectivo_usd");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [modItem, setModItem] = useState<CatalogItem | null>(null);
  const [ticketOpen, setTicketOpen] = useState(false);
  const [catOpen, setCatOpen] = useState(false);
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);
  const ticketDialogRef = useRef<HTMLElement | null>(null);
  const ticketTriggerRef = useRef<HTMLButtonElement | null>(null);
  const catTriggerRef = useRef<HTMLButtonElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const confirmRef = useRef<() => void>(() => {});
  const catDialogRef = useRef<HTMLDivElement | null>(null);
  const [draftReady, setDraftReady] = useState(false);
  const [draftRestored, setDraftRestored] = useState(false);
  const [draftStorageError, setDraftStorageError] = useState(false);
  const pendienteRef = useRef<PosBorrador["pendiente"]>(null);
  const enviandoRef = useRef(false);

  useEffect(() => {
    if (draftUserId) {
      const d = leerBorradorPos(draftUserId);
      if (d) {
        setLines(d.lines);
        setTipo(d.tipo);
        setRetiroTercero(d.retiroTercero);
        setRepartoExterno(d.repartoExterno);
        setMesa(d.mesa);
        setMesaId(d.mesaId);
        setNombre(d.nombre);
        setTelefono(d.telefono);
        setDireccion(d.direccion);
        setZonaId(d.zonaId);
        setNotas(d.notas);
        setCobrado(d.cobrado);
        setMetodoPago(d.metodoPago);
        setPendiente(d.pendiente);
        pendienteRef.current = d.pendiente;
        setDraftRestored(true);
      }
    }
    setDraftReady(true);
  }, [draftUserId]);

  const draft = useMemo<PosBorrador>(() => ({
    version: 1,
    updatedAt: Date.now(),
    lines, tipo, retiroTercero, repartoExterno, mesa, mesaId, nombre, telefono,
    direccion, zonaId, notas, cobrado, metodoPago, pendiente,
  }), [lines, tipo, retiroTercero, repartoExterno, mesa, mesaId, nombre, telefono,
    direccion, zonaId, notas, cobrado, metodoPago, pendiente]);

  useEffect(() => {
    if (!draftReady || !draftUserId) return;
    setDraftStorageError(!guardarBorradorPos(draftUserId, draft));
  }, [draft, draftReady, draftUserId]);

  useModalLock({
    open: catOpen,
    containerRef: catDialogRef,
    onClose: () => setCatOpen(false),
  });

  const { keyboardInset: ticketKbInset } = useModalLock({
    open: ticketOpen,
    containerRef: ticketDialogRef,
    onClose: () => setTicketOpen(false),
    trackKeyboard: true,
  });

  const addLine = useCallback(
    (
      item: { id: string; title: string; price: number },
      opts?: { qty?: number; notes?: string; modificadores?: SelectedModifier[]; modificadoresLabels?: string[] },
    ) => {
      const mKey = modifiersKey(opts?.modificadores);
      const n = opts?.notes?.trim() || undefined;
      const inc = Math.max(1, Math.min(50, opts?.qty ?? 1));
      const stock = catalog.items.find((row) => row.id === item.id)?.stock;
      let exhausted = false;
      setLines((prev) => {
        const used = prev.reduce((sum, line) => (line.id === item.id ? sum + line.qty : sum), 0);
        const room = stock == null ? 50 : Math.max(0, stock - used);
        const addQty = Math.min(inc, room);
        if (addQty <= 0) {
          exhausted = true;
          return prev;
        }
        const hit = prev.find(
          (l) => l.id === item.id && (l.notes || "") === (n || "") && modifiersKey(l.modificadores) === mKey,
        );
        if (hit) return prev.map((l) => (l === hit ? { ...l, qty: Math.min(50, l.qty + addQty) } : l));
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
      });
      if (exhausted && stock != null) {
        setError(`Sin stock suficiente: solo quedan ${stock} unidad${stock === 1 ? "" : "es"} de ${item.title}.`);
      } else {
        setError(null);
      }
    },
    [catalog.items],
  );

  const add = useCallback(
    (item: CatalogItem) => {
      const groups = parseModifierGroups(item.modificadores);
      if (groups.length > 0) {
        setModItem({ ...item, modificadores: groups });
        return;
      }
      addLine(item);
    },
    [addLine],
  );

  const setQty = useCallback((index: number, delta: number) => {
    setLines((prev) =>
      prev
        .map((l, i) => {
          if (i !== index) return l;
          const stock = catalog.items.find((row) => row.id === l.id)?.stock;
          const used = prev.reduce((sum, line, lineIndex) => (line.id === l.id && lineIndex !== index ? sum + line.qty : sum), 0);
          const room = stock == null ? 50 : Math.max(0, stock - used);
          return { ...l, qty: Math.min(50, room, l.qty + delta) };
        })
        .filter((l) => l.qty > 0),
    );
  }, [catalog.items]);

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
    const baseAfterPromo = Math.max(0, Math.round((subtotal - descuento) * 100) / 100);
    const cupon = cuponAplicado ? Math.min(baseAfterPromo, Math.round(cuponAplicado.descuento_usd * 100) / 100) : 0;
    const zona = catalog.zonas.find((z) => z.id === zonaId);
    const envio = tipo === "delivery" && !repartoExterno ? (zona?.costo_usd ?? 0) : 0;
    return {
      subtotal,
      descuento,
      cupon,
      pct,
      envio,
      total: Math.round((baseAfterPromo - cupon + envio) * 100) / 100,
    };
  }, [lines, catalog.descuento_pct, catalog.zonas, zonaId, tipo, repartoExterno, cuponAplicado]);

  async function aplicarCupon() {
    const code = cuponInput.trim().toUpperCase();
    if (!code) return;
    const base = Math.max(0, Math.round((totals.subtotal - totals.descuento) * 100) / 100);
    if (base <= 0) {
      setCuponError("Agregá productos antes de aplicar un cupón.");
      return;
    }
    setCuponBusy(true);
    setCuponError(null);
    try {
      const res = await fetch("/api/cupones/validar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ codigo: code, subtotal_usd: base }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        codigo?: string;
        descuento_usd?: number;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok || !json.codigo) {
        setCuponAplicado(null);
        setCuponError(json?.error || "Cupón no válido");
        return;
      }
      setCuponAplicado({ codigo: json.codigo, descuento_usd: Number(json.descuento_usd || 0) });
      setCuponInput(json.codigo);
    } catch {
      setCuponError("No se pudo validar el cupón.");
    } finally {
      setCuponBusy(false);
    }
  }

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of catalog.items) {
      if (!item.disponible) continue;
      counts[item.category] = (counts[item.category] ?? 0) + 1;
    }
    return counts;
  }, [catalog.items]);

  function reset() {
    setLines([]);
    setMesa("");
    setMesaId("");
    setNombre("");
    setCiRif("");
    setTelefono("");
    setDireccion("");
    setNotas("");
    setCuponInput("");
    setCuponAplicado(null);
    setCuponError(null);
    setCobrado(false);
    setNoteFor(null);
    setTipo("local");
    setRetiroTercero(false);
    setRepartoExterno(false);
    setPendiente(null);
    pendienteRef.current = null;
    setDraftRestored(false);
    if (draftUserId) borrarBorradorPos(draftUserId);
  }

  function encolar(envio: { clave: string; payload: Record<string, unknown> }, incierto: boolean): boolean {
    if (!onEncolar) return false;
    const p = envio.payload as Partial<{ mesa: string | null; nombre_cliente: string | null }>;
    const r = onEncolar({
      version: 1,
      clave: envio.clave,
      referencia: referenciaLocal(envio.clave),
      creadoAt: Date.now(),
      payload: envio.payload,
      tipo,
      destino: [tipo === "local" && p.mesa ? `Mesa ${p.mesa}` : "", p.nombre_cliente ?? ""].filter(Boolean).join(" · "),
      cobrado,
      metodoPago: cobrado ? metodoPago : null,
      total: totals.total,
      lines: lines.map((l) => ({ id: l.id, title: l.title, price: l.price, qty: l.qty, notes: l.notes, modificadoresLabels: l.modificadoresLabels })),
      incierto,
      rechazo: null,
    });
    if (!r.ok) {
      setError(r.error);
      return false;
    }
    reset();
    setTicketOpen(false);
    return true;
  }

  async function confirm() {
    if (lines.length === 0 || enviandoRef.current || !draftReady) return;
    const sinRed = conexion === "offline" || (typeof navigator !== "undefined" && !navigator.onLine);
    if (sinRed && !onEncolar) {
      setError("Sin conexión. El borrador se conserva en este dispositivo; reintentá cuando vuelva la conexión.");
      return;
    }
    if (draftUserId) {
      const guardado = leerBorradorPos(draftUserId);
      if (guardado?.pendiente && guardado.pendiente.clave !== pendienteRef.current?.clave) {
        setError("Hay otro envío pendiente en otra pestaña. Recargá la página para recuperarlo.");
        return;
      }
    }
    setError(null);
    const anterior = pendienteRef.current;
    const payload: Record<string, unknown> = anterior?.payload ?? {
      items_json: lines.map((l) => ({
        id: l.id,
        qty: l.qty,
        notes: l.notes || undefined,
        modificadores: l.modificadores,
        modificadoresLabels: l.modificadoresLabels,
      })),
      tipo,
      nombre_cliente: nombre.trim() || null,
      telefono: telefono.trim() || null,
      direccion: direccion.trim() || null,
      mesa: mesa.trim() || null,
      mesa_id: tipo === "local" && mesaId ? mesaId : null,
      zona_id: tipo === "delivery" && !repartoExterno ? zonaId : null,
      retiro_tercero: tipo === "pickup" && retiroTercero,
      reparto_modo: tipo === "delivery" ? (repartoExterno ? "externo" : "local") : null,
      notas: (() => {
        const parts: string[] = [];
        const doc = ciRif.trim().toUpperCase();
        if (doc) parts.push(`CI/RIF: ${doc}`);
        const note = notas.trim();
        if (note) parts.push(note);
        return parts.length > 0 ? parts.join(" · ").slice(0, 500) : null;
      })(),
      ...(cuponAplicado ? { cupon_codigo: cuponAplicado.codigo } : {}),
      cobrado,
      metodo_pago: cobrado ? metodoPago : null,
    };
    const envio = anterior ?? { clave: crearClaveIdempotencia(), payload };
    if (sinRed || (hayEnCola && onEncolar)) {
      if (!anterior) {
        const valido = posPedidoRequestSchema.safeParse(envio.payload);
        if (!valido.success) {
          setError(valido.error.issues[0]?.message || "Revisá los datos del pedido");
          return;
        }
      }
      encolar(envio, Boolean(anterior));
      return;
    }
    enviandoRef.current = true;
    setSending(true);
    pendienteRef.current = envio;
    setPendiente(envio);
    if (draftUserId) {
      setDraftStorageError(!guardarBorradorPos(draftUserId, { ...draft, updatedAt: Date.now(), pendiente: envio }));
    }

    let result: SubmitResult;
    try {
      result = await onSubmit(envio.payload, envio.clave);
    } catch {
      result = { ok: false, error: "Sin conexión con el servidor", incierto: true };
    } finally {
      enviandoRef.current = false;
      setSending(false);
    }
    if (!result.ok) {
      // La cola conserva la misma clave, así que reenviar no duplica el pedido.
      if (result.incierto && onEncolar && encolar(envio, true)) return;
      if (!anterior && !result.incierto) {
        pendienteRef.current = null;
        setPendiente(null);
        if (draftUserId) guardarBorradorPos(draftUserId, { ...draft, updatedAt: Date.now(), pendiente: null });
      }
      setError(result.error);
      return;
    }
    reset();
    setTicketOpen(false);
    onDone(result.codigo);
  }

  confirmRef.current = () => {
    void confirm();
  };

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const inField =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (e.key === "F2" || (!inField && e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey)) {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (e.key === "F9" || ((e.ctrlKey || e.metaKey) && e.key === "Enter")) {
        if (lines.length > 0 && !sending && draftReady) {
          e.preventDefault();
          confirmRef.current();
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lines.length, sending, draftReady]);

  const itemCount = lines.reduce((sum, line) => sum + line.qty, 0);
  const qtyById = useMemo(() => {
    const map = new Map<string, number>();
    for (const l of lines) map.set(l.id, (map.get(l.id) ?? 0) + l.qty);
    return map;
  }, [lines]);
  const totalBs = resolveBsTotal(totals.total, usdVes);
  const activeCategory = CATEGORIES.find((c) => c.id === category) ?? CATEGORIES[0] ?? { id: "", nombre: "Sin categorías" };

  return (
    <div className="staff-pos-split">
      {/* -------- Product grid -------- */}
      <section
        aria-label="Productos"
        aria-hidden={ticketOpen || undefined}
        inert={ticketOpen || Boolean(pendiente) || sending || !draftReady || undefined}
        className="flex min-h-0 min-w-0 flex-col py-2 md:py-3"
      >
        <div className="flex shrink-0 items-center gap-2">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">Buscar producto</span>
            <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-white/35">
              <CariIcon name="search" size={16} />
            </span>
            <input
              ref={searchInputRef}
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && search) {
                  e.preventDefault();
                  setSearch("");
                }
              }}
              placeholder="Buscar producto… (F2)"
              className="h-11 w-full rounded-none border border-white/10 bg-[var(--color-panel)] pl-9 pr-9 text-base text-white placeholder:text-white/35 transition [appearance:none] focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-10 sm:text-[14px]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Limpiar búsqueda"
                className="absolute inset-y-0 right-0.5 flex w-9 items-center justify-center text-white/40 transition hover:text-white"
              >
                <CariIcon name="x" size={15} />
              </button>
            )}
          </label>
          <button
            ref={catTriggerRef}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={catOpen}
            aria-label={`Categoría: ${activeCategory.nombre}`}
            title={activeCategory.nombre}
            onClick={() => setCatOpen(true)}
            className="inline-flex h-11 shrink-0 items-center gap-1.5 border border-white/15 bg-[var(--color-panel)] px-3 text-[12px] font-semibold text-white/85 transition hover:border-white/30 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-10"
          >
            <CariIcon name="grid" size={16} />
            <span className="max-w-[7rem] truncate">{activeCategory.nombre}</span>
          </button>
        </div>

        {visible.length === 0 ? (
          <div className="mt-2 min-h-0 flex-1">
            <EmptyState icon="search" title="Sin productos" description="Probá otra categoría o limpiá la búsqueda." />
          </div>
        ) : (
          <div className="cari-scroll-ghost mt-2 grid min-h-0 flex-1 auto-rows-min grid-cols-2 content-start gap-1.5 overflow-y-auto overscroll-contain pb-[calc(5.25rem+env(safe-area-inset-bottom))] sm:grid-cols-3 lg:pb-1 lg:grid-cols-4 xl:grid-cols-5">
            {visible.map((item) => {
              const qty = qtyById.get(item.id) ?? 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => add(item)}
                  className={`group relative flex min-h-[4.5rem] flex-col justify-between overflow-hidden border px-2.5 py-2 text-left transition duration-[var(--duration-fast)] active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] ${
                    qty > 0
                      ? "border-[var(--color-orange)]/60 bg-[var(--color-orange)]/[0.08]"
                      : "border-white/10 bg-[var(--color-panel)] hover:border-[var(--color-orange)]/55 hover:bg-white/[0.035]"
                  }`}
                >
                  <span className="pr-6 text-[13px] font-semibold leading-snug text-white/90">{item.title}</span>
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

      {/* -------- Ticket -------- */}
      {ticketOpen && (
        <button
          type="button"
          aria-label="Cerrar ticket"
          onClick={() => setTicketOpen(false)}
          className="fixed inset-0 z-[75] bg-black/70 backdrop-blur-sm lg:hidden"
        />
      )}
      <aside
        ref={ticketDialogRef}
        tabIndex={-1}
        aria-label="Ticket"
        role={ticketOpen ? "dialog" : undefined}
        aria-modal={ticketOpen ? true : undefined}
        style={ticketOpen && ticketKbInset > 0 ? { bottom: ticketKbInset } : undefined}
        className={`${ticketOpen ? "fixed inset-x-0 bottom-0 z-[80] block max-h-[88dvh]" : "hidden"} min-h-0 focus:outline-none lg:static lg:flex lg:h-full lg:max-h-full lg:overflow-hidden`}
      >
        <Card
          className="flex max-h-[88dvh] min-h-0 flex-col overflow-hidden border-b-0 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[var(--shadow-lift)] lg:h-full lg:max-h-full lg:border-b lg:py-3 lg:shadow-none"
          style={ticketOpen && ticketKbInset > 0 ? { maxHeight: `calc(100dvh - ${ticketKbInset + 16}px)` } : undefined}
        >
          <header className="flex shrink-0 items-center justify-between border-b border-white/10 pb-1.5">
            <div className="flex items-center gap-2">
              <span className="text-[var(--color-orange)]">
                <CariIcon name="bag" size={16} />
              </span>
              <h2 className="text-[14px] font-bold">Pedido</h2>
              <span className="text-[12px] tabular-nums text-white/60">{itemCountLabel(itemCount)}</span>
            </div>
            <div className="flex items-center gap-0.5">
              {lines.length > 0 && !pendiente && !sending && (
                <button
                  type="button"
                  onClick={() =>
                    setConfirmReq({
                      title: "Vaciar pedido",
                      message: "¿Vaciar el ticket actual? Se pierden los ítems que todavía no enviaste.",
                      confirmLabel: "Vaciar",
                      danger: true,
                      onConfirm: () => reset(),
                    })
                  }
                  aria-label="Vaciar pedido"
                  title="Vaciar pedido"
                  className="inline-flex h-11 w-11 items-center justify-center text-white/60 transition hover:text-red-300 md:h-9 md:w-9"
                >
                  <CariIcon name="trash" size={15} />
                </button>
              )}
              <button
                type="button"
                onClick={() => setTicketOpen(false)}
                aria-label="Cerrar ticket"
                data-ticket-close="true"
                className="inline-flex h-11 w-11 items-center justify-center text-white/75 lg:hidden"
              >
                <CariIcon name="x" size={16} />
              </button>
            </div>
          </header>

          {/* On mobile, items + order details + payment scroll together as one fluid area so the list never collapses to 0px */}
          <div inert={Boolean(pendiente) || sending || !draftReady} className="cari-scroll-ghost min-h-0 flex-1 overflow-y-auto overscroll-contain lg:flex lg:flex-col lg:overflow-hidden">
          <div className="py-1.5 lg:cari-scroll-ghost lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain lg:pr-3">
            {lines.length === 0 ? (
              <div className="flex min-h-24 flex-col items-center justify-center text-center">
                <span className="text-white/15"><CariIcon name="bag" size={24} /></span>
                <p className="mt-2 text-[13px] text-white/35">Tocá un producto para empezar</p>
              </div>
            ) : (
              <ul>
                {lines.map((line, i) => (
                  <li key={`${line.id}-${i}`} className="border-b border-white/[0.06] py-1 last:border-0">
                    <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-medium leading-snug text-white">{line.title}</p>
                        {line.modificadoresLabels && line.modificadoresLabels.length > 0 && (
                          <p className="mt-0.5 text-[11px] leading-snug text-white/50">
                            {line.modificadoresLabels.join(" · ")}
                          </p>
                        )}
                        <button
                          type="button"
                          onClick={() => setNoteFor(noteFor === `${line.id}-${i}` ? null : `${line.id}-${i}`)}
                          className="mt-0.5 text-[11px] font-medium text-[var(--color-link)] transition hover:underline"
                        >
                          {line.notes ? "Editar nota" : "Nota"}
                        </button>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => setQty(i, -1)}
                            aria-label={`Quitar uno de ${line.title}`}
                            className="inline-flex h-11 w-11 items-center justify-center border border-white/10 text-white/70 transition hover:border-white/30 hover:text-white sm:h-8 sm:w-8"
                          >
                            <CariIcon name="minus" size={13} />
                          </button>
                          <span className="w-5 text-center text-[12px] font-semibold tabular-nums">{line.qty}</span>
                          <button
                            type="button"
                            onClick={() => setQty(i, 1)}
                            aria-label={`Agregar uno de ${line.title}`}
                            className="inline-flex h-11 w-11 items-center justify-center border border-white/10 text-white/70 transition hover:border-white/30 hover:text-white sm:h-8 sm:w-8"
                          >
                            <CariIcon name="plus" size={13} />
                          </button>
                        </div>
                        <span className="w-[3.25rem] text-right text-[13px] tabular-nums text-white/70">
                          {usd(line.price * line.qty)}
                        </span>
                      </div>
                    </div>
                    {(noteFor === `${line.id}-${i}` || line.notes) && (
                      <div className="mt-1.5 space-y-1.5">
                        <div className="flex flex-wrap gap-1">
                          {QUICK_NOTE_CHIPS.map((chip) => {
                            const active = (line.notes ?? "").toLowerCase().includes(chip.toLowerCase());
                            return (
                              <button
                                key={chip}
                                type="button"
                                onClick={() =>
                                  setLines((prev) =>
                                    prev.map((l, idx) =>
                                      idx === i ? { ...l, notes: toggleNoteChip(l.notes, chip) } : l,
                                    ),
                                  )
                                }
                                className={`border px-1.5 py-0.5 text-[11px] transition ${
                                  active
                                    ? "border-[var(--color-orange)]/70 bg-[var(--color-orange)]/15 text-[var(--color-orange-soft)]"
                                    : "border-white/10 bg-white/[0.02] text-white/55 hover:border-white/25 hover:text-white"
                                }`}
                              >
                                {chip}
                              </button>
                            );
                          })}
                        </div>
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
                          className={`${inputClass} py-1.5 text-[13px]`}
                        />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* -------- Order type -------- */}
          <div className="shrink-0 border-t border-white/10 pt-1.5">
            <div className={`grid ${tipos.length === 2 ? "grid-cols-2" : "grid-cols-3"} gap-1.5`}>
              {tipos.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setTipo(t);
                    if (t !== "pickup") setRetiroTercero(false);
                    if (t !== "delivery") setRepartoExterno(false);
                  }}
                  aria-pressed={tipo === t}
                  className={`flex h-9 items-center justify-center gap-1 px-1 text-[12px] font-semibold transition duration-[var(--duration-fast)] ${
                    tipo === t
                      ? "bg-[var(--color-orange)] text-black"
                      : "border border-white/12 bg-white/[0.03] text-white/60 hover:text-white"
                  }`}
                >
                  <CariIcon name={TYPE_ICONS[t]} size={15} />
                  {TIPO_LABELS[t]}
                </button>
              ))}
            </div>

            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
              {tipo === "local" &&
                (mesas.length > 0 ? (
                  <MenuSelect
                    label="Mesa"
                    value={mesaId}
                    onChange={(nextId) => {
                      setMesaId(nextId);
                      const found = mesas.find((m) => m.id === nextId);
                      setMesa(found ? (found.etiqueta ? `${found.numero} · ${found.etiqueta}` : String(found.numero)) : "");
                    }}
                    options={[
                      { value: "", label: "Mesa (opcional)" },
                      ...mesas.map((m) => ({
                        value: m.id,
                        label: `Mesa ${m.numero}${m.etiqueta ? ` · ${m.etiqueta}` : ""}`,
                      })),
                    ]}
                  />
                ) : (
                  <input
                    type="text"
                    value={mesa}
                    onChange={(e) => setMesa(e.target.value)}
                    placeholder="Mesa (opcional)"
                    aria-label="Mesa"
                    maxLength={20}
                    className="h-10 min-w-0 border border-white/10 bg-black/35 px-3 text-base text-white placeholder:text-white/30 focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-9 sm:text-[13px]"
                  />
                ))}
              <input
                type="text"
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder={tipo === "local" ? "Nombre (opcional)" : "Nombre del cliente"}
                aria-label="Nombre del cliente"
                maxLength={80}
                className={`h-10 min-w-0 border border-white/10 bg-black/35 px-3 text-base text-white placeholder:text-white/30 focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-9 sm:text-[13px] ${tipo !== "local" ? "col-span-2" : ""}`}
              />
              <input
                type="text"
                value={ciRif}
                onChange={(e) => setCiRif(e.target.value.toUpperCase())}
                placeholder="CI / RIF (opcional, ej. V-12345678)"
                aria-label="Cédula o RIF del cliente"
                maxLength={24}
                className="col-span-2 h-10 min-w-0 border border-white/10 bg-black/35 px-3 text-base uppercase text-white placeholder:normal-case placeholder:text-white/30 focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-9 sm:text-[13px]"
              />
              {tipo !== "local" && (
                <input
                  type="tel"
                  value={telefono}
                  onChange={(e) => setTelefono(e.target.value)}
                  placeholder={tipo === "delivery" ? "Teléfono (requerido)" : "Teléfono (opcional)"}
                  aria-label="Teléfono del cliente"
                  maxLength={30}
                  className="col-span-2 h-10 min-w-0 border border-white/10 bg-black/35 px-3 text-base text-white placeholder:text-white/30 focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-9 sm:text-[13px]"
                />
              )}
              {tipo === "pickup" && (
                <button
                  type="button"
                  aria-pressed={retiroTercero}
                  onClick={() => setRetiroTercero((v) => !v)}
                  className={`col-span-2 flex h-9 items-center justify-center text-[12px] font-semibold ${
                    retiroTercero ? "bg-[var(--color-orange)] text-black" : "border border-white/12 text-white/70"
                  }`}
                >
                  Yo mando el delivery
                </button>
              )}
              {tipo === "pickup" && retiroTercero && (
                <p className="col-span-2 text-[12px] leading-relaxed text-white/55">
                  Retiro por delivery del cliente. El local no cobra envío y entrega la bolsa en mostrador.
                </p>
              )}
              {tipo === "delivery" && (
                <button
                  type="button"
                  aria-pressed={repartoExterno}
                  onClick={() => setRepartoExterno((v) => !v)}
                  className={`col-span-2 flex h-9 items-center justify-center text-[12px] font-semibold ${
                    repartoExterno ? "bg-[var(--color-orange)] text-black" : "border border-white/12 text-white/70"
                  }`}
                >
                  Motorizado externo
                </button>
              )}
              {(tipo === "delivery" || retiroTercero) && (
                <input
                  type="text"
                  value={direccion}
                  onChange={(e) => setDireccion(e.target.value)}
                  placeholder={retiroTercero ? "Dirección (opcional)" : "Dirección"}
                  aria-label="Dirección de entrega"
                  maxLength={240}
                  className="col-span-2 h-10 min-w-0 border border-white/10 bg-black/35 px-3 text-base text-white placeholder:text-white/30 focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-9 sm:text-[13px]"
                />
              )}
              {tipo === "delivery" && !repartoExterno && (
                <>
                  {catalog.zonas.length > 0 ? (
                    <MenuSelect
                      className="col-span-2"
                      label="Zona de delivery"
                      value={zonaId}
                      onChange={setZonaId}
                      options={catalog.zonas.map((z) => ({ value: z.id, label: `${z.nombre} · ${usd(z.costo_usd)}` }))}
                    />
                  ) : (
                    <p className="col-span-2 border border-amber-400/25 bg-amber-500/10 px-3 py-1.5 text-[12px] text-amber-200">
                      Sin zonas de delivery configuradas (envío $0).
                    </p>
                  )}
                </>
              )}
              <input
                type="text"
                value={notas}
                onChange={(e) => setNotas(e.target.value)}
                placeholder="Nota del pedido (opcional)"
                aria-label="Nota general del pedido"
                maxLength={500}
                className="col-span-2 h-10 min-w-0 border border-white/10 bg-black/35 px-3 text-base text-white placeholder:text-white/30 focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-9 sm:text-[13px]"
              />
            </div>
          </div>

          <div className="mt-1.5 shrink-0 border-t border-white/10 pt-1.5">
            <div className="mb-1.5 flex items-center gap-1.5">
              <input
                type="text"
                value={cuponInput}
                onChange={(e) => {
                  setCuponInput(e.target.value.toUpperCase());
                  setCuponError(null);
                }}
                placeholder="Cupón (opcional)"
                aria-label="Código de cupón"
                maxLength={40}
                className="h-9 min-w-0 flex-1 border border-white/10 bg-black/35 px-2.5 text-[12px] uppercase text-white placeholder:normal-case placeholder:text-white/30 focus:border-[var(--color-orange)]/60 focus:outline-none"
              />
              {cuponAplicado ? (
                <button
                  type="button"
                  onClick={() => {
                    setCuponAplicado(null);
                    setCuponInput("");
                    setCuponError(null);
                  }}
                  className="h-9 border border-white/15 px-2.5 text-[11px] text-white/70 hover:text-white"
                >
                  Quitar
                </button>
              ) : (
                <button
                  type="button"
                  disabled={cuponBusy || !cuponInput.trim()}
                  onClick={() => void aplicarCupon()}
                  className="h-9 border border-white/15 px-2.5 text-[11px] font-medium text-white/80 hover:border-[var(--color-orange)]/60 hover:text-white disabled:opacity-40"
                >
                  {cuponBusy ? "…" : "Aplicar"}
                </button>
              )}
            </div>
            {cuponError && <p className="mb-1.5 text-[11px] text-red-200">{cuponError}</p>}
            <label className="flex items-center justify-between gap-3 text-[13px] text-white/80">
              <span>
                Cobrar ahora
                {tipo === "local" && <span className="text-white/55"> · al final</span>}
              </span>
              <Toggle checked={cobrado} onChange={() => setCobrado((c) => !c)} label="Cobrar ahora" />
            </label>
            {cobrado && (
              <div className="mt-2">
                <MetodoPagoPicker value={metodoPago} onChange={setMetodoPago} />
              </div>
            )}
          </div>
          </div>

          {/* -------- Totals + CTA (always sticky at bottom of ticket) -------- */}
          <div className="mt-1.5 shrink-0 border-t border-white/10 pt-1.5">
            <div className="space-y-0.5 text-[12px]">
              <Row label="Subtotal" value={usd(totals.subtotal)} />
              {totals.descuento > 0 && (
                <Row label={`Descuento ${totals.pct}%`} value={`− ${usd(totals.descuento)}`} tone="green" />
              )}
              {totals.cupon > 0 && cuponAplicado && (
                <Row label={`Cupón ${cuponAplicado.codigo}`} value={`− ${usd(totals.cupon)}`} tone="green" />
              )}
              {totals.envio > 0 && <Row label="Envío" value={usd(totals.envio)} />}
              <div className="flex items-center justify-between pt-1">
                <span className="text-[12px] font-semibold uppercase tracking-[0.12em] text-white/65">Total</span>
                <span className="text-right">
                  <span className="block font-display text-[1.35rem] leading-none text-[var(--color-orange)] tabular-nums">
                    {usd(totals.total)}
                  </span>
                  {totalBs != null && (
                    <span className="mt-1 block text-[13px] font-semibold tabular-nums text-white/85">
                      Bs {formatVes(totalBs)}
                    </span>
                  )}
                </span>
              </div>
            </div>

            {(draftRestored || pendiente || draftStorageError) && (
              <div className="mt-2 border border-white/10 bg-white/[0.03] px-3 py-2 text-[12px] leading-relaxed text-white/70" role="status">
                {draftStorageError
                  ? "Este navegador no permite guardar el borrador. No cierres esta página."
                  : pendiente
                    ? "Envío pendiente de confirmación. Reintentá el mismo pedido para evitar duplicados."
                    : "Se recuperó el borrador guardado en este dispositivo."}
                {pendiente && !sending && (
                  <button
                    type="button"
                    className="ml-2 underline"
                    onClick={() => setConfirmReq({
                      title: "Descartar envío pendiente",
                      message: "El pedido pudo haberse registrado. Revisá los pedidos existentes antes de descartarlo o crear otro.",
                      confirmLabel: "Descartar",
                      danger: true,
                      onConfirm: () => { reset(); setError(null); },
                    })}
                  >
                    Descartar
                  </button>
                )}
              </div>
            )}

            {error && (
              <p className="mt-2 border border-red-400/40 bg-red-500/10 px-3 py-2 text-[13px] text-red-200" role="alert">
                {error}
              </p>
            )}

            <button
              type="button"
              disabled={lines.length === 0 || sending || !draftReady || (conexion === "offline" && !onEncolar)}
              onClick={() => void confirm()}
              className="mt-2 flex min-h-11 w-full shrink-0 items-center justify-center gap-2 bg-[var(--color-orange)] text-[14px] font-bold text-black transition duration-[var(--duration-fast)] hover:bg-[var(--color-orange-soft)] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
            >
              {sending ? <Spinner /> : <CariIcon name="check" size={16} />}
              {conexion === "offline" && onEncolar
                ? cobrado ? "Cobrar y guardar sin conexión" : "Guardar sin conexión"
                : pendiente ? "Reintentar envío" : cobrado ? "Cobrar y enviar" : tipo === "local" ? (cocina ? "Enviar a cocina" : "Abrir cuenta") : "Registrar pedido"}
            </button>
            {cocina && lines.length > 0 && conexion === "offline" && onEncolar && (cobrado || tipo === "local") && (
              <p className="mt-2 text-[12px] leading-snug text-white/60">
                Cocina lo recibe cuando vuelva la conexión. Avisale por otro medio o imprimí la comanda.
              </p>
            )}
            {!cobrado && tipo !== "local" && (
              <p className="mt-2 flex items-center gap-1.5 text-[12px] text-white/60">
                <Badge tone="orange">Sin cobrar</Badge>
                {cocina ? "Queda esperando pago, no pasa a cocina." : "Queda esperando pago."}
              </p>
            )}
          </div>
        </Card>
      </aside>

      {catOpen && (
        <div
          ref={catDialogRef}
          className="fixed inset-0 z-[90] flex items-end justify-center p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Categorías"
        >
          <button
            type="button"
            tabIndex={-1}
            aria-label="Cerrar categorías"
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setCatOpen(false)}
          />
          <div className="relative w-full max-w-sm border border-white/10 bg-[var(--color-panel)] shadow-[var(--shadow-lift)] sm:w-[22rem]">
            <header className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              <p className="text-[13px] font-semibold">Categorías</p>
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
              {CATEGORIES.map((c) => {
                const selected = c.id === category;
                const count = categoryCounts[c.id] ?? 0;
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      aria-current={selected ? "true" : undefined}
                      onClick={() => {
                        setCategory(c.id);
                        setSearch("");
                        setCatOpen(false);
                      }}
                      className={`flex w-full items-center gap-3 border-b border-white/[0.06] px-4 py-3.5 text-left transition hover:bg-white/[0.04] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-orange)] ${
                        selected ? "text-[var(--color-orange)]" : "text-white/85"
                      }`}
                    >
                      <span className="min-w-0 flex-1 text-[15px] font-semibold">{c.nombre}</span>
                      <span className="text-[12px] tabular-nums text-white/35">{count}</span>
                      {selected ? <CariIcon name="check" size={16} /> : <span className="w-4" aria-hidden="true" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}

      <button
        ref={ticketTriggerRef}
        type="button"
        onClick={() => setTicketOpen(true)}
        aria-label={`Abrir pedido, ${itemCountLabel(itemCount)}, total ${usd(totals.total)}${totalBs != null ? `, Bs ${formatVes(totalBs)}` : ""}`}
        className={`${ticketOpen ? "hidden" : "flex"} fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-[45] min-h-14 items-center gap-3 bg-[var(--color-orange)] px-3.5 text-left text-black shadow-[var(--shadow-glow)] transition active:scale-[0.99] lg:hidden`}
      >
        <span className="relative flex h-9 w-9 items-center justify-center bg-black/10">
          <CariIcon name="bag" size={18} />
          {itemCount > 0 && (
            <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-black px-1 text-[10px] font-bold text-white">
              {itemCount}
            </span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-bold">{lines.length ? "Ver pedido" : "Pedido vacío"}</span>
          <span className="block text-[11px] text-black/60">
            {lines.length ? "Revisar datos y enviar" : "Agregá productos del menú"}
          </span>
        </span>
        <span className="text-right">
          <span className="block text-lg font-bold tabular-nums">{usd(totals.total)}</span>
          {totalBs != null && (
            <span className="block text-[11px] font-semibold tabular-nums text-black/65">Bs {formatVes(totalBs)}</span>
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

function Row({ label, value, tone }: { label: string; value: string; tone?: "green" }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-white/45">{label}</span>
      <span className={`tabular-nums ${tone === "green" ? "text-emerald-300" : "text-white/75"}`}>{value}</span>
    </div>
  );
}
