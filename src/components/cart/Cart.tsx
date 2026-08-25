import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useCart } from "../../lib/cart";
import { formatPrice, getItemById, MENU_ITEMS } from "../../data/menu";
import { buildWhatsAppUrl, itemToCartLine, pedidoPortalPath, type CartLine } from "../../lib/whatsapp";
import type { MenuItem } from "../../data/menu";
import { resolveMediaSrc } from "../../lib/img";
import { formatVes, toVes } from "../../lib/money";
import { CariIcon } from "../ui/CariIcon";
export { AddToCartButton } from "./AddToCartButton";

type CatalogItem = {
  id: string;
  title: string;
  price: number;
  disponible: boolean;
  image: string | null;
  category?: string;
};

type DeliveryZona = { id: string; nombre: string; costo_usd: number };

function setLenisLocked(locked: boolean) {
  const lenis = (window as any).__cariLenis as { stop?: () => void; start?: () => void } | undefined;
  if (!lenis) return;
  if (locked) lenis.stop?.();
  else lenis.start?.();
}

function Spinner() {
  return (
    <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M12 2a10 10 0 0 1 9.5 6.5" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

const fieldBase =
  "mt-1.5 w-full rounded-[var(--radius-md)] bg-[var(--color-bg-elevated)] px-4 py-3 text-[15px] text-[var(--color-white)] placeholder:text-[var(--color-muted)] transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]";
const fieldOk = `${fieldBase} border border-transparent`;
const fieldError = `${fieldBase} border border-red-400/70`;

type SuccessState = {
  codigo: string;
  total: number;
  stored: boolean;
};

export function CartTicket() {
  const { lines, total, count, setQty, remove, clear, add, revalidate } = useCart();
  const [open, setOpen] = useState(false);
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [notas, setNotas] = useState("");
  const [direccion, setDireccion] = useState("");
  const [tipo, setTipo] = useState<"delivery" | "pickup">("delivery");
  const [zonaId, setZonaId] = useState("");
  const [zonas, setZonas] = useState<DeliveryZona[]>([]);
  const [descuentoPct, setDescuentoPct] = useState(0);
  const [shopOpen, setShopOpen] = useState<{ open: boolean; label: string; hours: string } | null>(null);
  const [liveItems, setLiveItems] = useState<CatalogItem[]>([]);
  const [staleNotice, setStaleNotice] = useState("");
  const [sending, setSending] = useState(false);
  const [serverError, setServerError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{
    nombre?: string;
    telefono?: string;
    direccion?: string;
    zona?: string;
  }>({});
  const [success, setSuccess] = useState<SuccessState | null>(null);
  const [leaving, setLeaving] = useState<string | null>(null);
  const [lastRemoved, setLastRemoved] = useState<CartLine | null>(null);
  const [copied, setCopied] = useState(false);
  const [usdVes, setUsdVes] = useState<number | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  const nombreRef = useRef<HTMLInputElement>(null);
  const telefonoRef = useRef<HTMLInputElement>(null);
  const direccionRef = useRef<HTMLInputElement>(null);
  const undoRef = useRef<number | undefined>(undefined);
  const titleId = useId();
  const errorId = useId();
  const nombreErrId = useId();
  const telefonoErrId = useId();
  const direccionErrId = useId();
  const snapshotRef = useRef(lines);

  const catalogPool = liveItems.length
    ? liveItems.map(
        (i) =>
          ({
            id: i.id,
            title: i.title,
            price: i.price,
            image: i.image || undefined,
            category: (i.category || "extras") as MenuItem["category"],
            description: "",
            disponible: i.disponible,
            orden: 0,
            destacado: false,
            nuevo: false,
          }) satisfies MenuItem,
      )
    : MENU_ITEMS;

  /** Cross-sell: complementos fuera del carrito; preferimos ítems con foto. */
  const suggestions = useMemo(() => {
    const inCart = new Set(lines.map((l) => l.id));
    const present = new Set(
      lines.map((l) => catalogPool.find((c) => c.id === l.id)?.category ?? getItemById(l.id)?.category),
    );
    const pool = catalogPool.filter((i) => !inCart.has(i.id) && i.disponible !== false);
    const rank = (i: MenuItem) => {
      let s = 0;
      if (present.has("burgers") || present.has("salchipapas") || present.has("hotdogs")) {
        if (i.category === "bebidas") s += 4;
        if (i.category === "raciones") s += 3;
        if (i.category === "extras") s += 2;
      }
      if (i.category === "bebidas") s += 1;
      if (i.destacado) s += 1;
      if (i.image) s += 6;
      return s;
    };
    const ranked = [...pool].sort((a, b) => rank(b) - rank(a) || a.orden - b.orden);
    const withImg = ranked.filter((i) => Boolean(i.image));
    const without = ranked.filter((i) => !i.image);
    return [...withImg, ...without].slice(0, 3);
  }, [lines, catalogPool]);

  const selectedZona = zonas.find((z) => z.id === zonaId);
  const costoEnvio = tipo === "delivery" && selectedZona ? selectedZona.costo_usd : 0;
  const descuento = descuentoPct > 0 ? Math.round(total * (descuentoPct / 100) * 100) / 100 : 0;
  const grandTotal = Math.round((total - descuento + costoEnvio) * 100) / 100;

  const dataStarted = Boolean(nombre.trim()) || Boolean(telefono.trim());
  const dataReady =
    Boolean(nombre.trim()) &&
    telefono.trim().replace(/\D/g, "").length >= 7 &&
    (tipo === "pickup" || (Boolean(direccion.trim()) && Boolean(zonaId)));
  const step = dataReady ? 3 : dataStarted ? 2 : count > 0 ? 1 : 0;

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener("cari:cart-open", onOpen);
    return () => window.removeEventListener("cari:cart-open", onOpen);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const ctrl = new AbortController();
    const timeout = window.setTimeout(() => ctrl.abort(), 15_000);
    fetch("/api/tasa", { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d?.ok && typeof d.tasa === "number" && d.tasa > 0) setUsdVes(d.tasa);
      })
      .catch(() => {})
      .finally(() => window.clearTimeout(timeout));
    return () => {
      cancelled = true;
      ctrl.abort();
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetch("/api/catalog")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled || !d?.ok) return;
        const items = (d.items || []) as CatalogItem[];
        setLiveItems(items);
        setDescuentoPct(Number(d.descuento_pct) || 0);
        setZonas((d.zonas || []) as DeliveryZona[]);
        if (d.open) setShopOpen(d.open);
        if (items.length) {
          const removed = revalidate(items);
          if (removed.length) {
            setStaleNotice(
              `Actualizamos el carrito: no disponibles — ${removed.join(", ")}.`,
            );
          } else {
            setStaleNotice("");
          }
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, revalidate]);

  useEffect(() => {
    if (!open) return;
    closeBtnRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeSheet();
      if (e.key === "Tab" && dialogRef.current) {
        const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        );
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    setLenisLocked(true);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
      setLenisLocked(false);
    };
  }, [open]);

  function closeSheet() {
    setOpen(false);
    setSuccess(null);
    setServerError("");
    setFieldErrors({});
    setLeaving(null);
    setLastRemoved(null);
    window.setTimeout(() => openerRef.current?.focus(), 0);
  }

  function removeLine(line: CartLine) {
    const key = `${line.id}|${line.notes || ""}`;
    setLeaving(key);
    window.setTimeout(() => {
      remove(line.id, line.notes || "");
      setLeaving(null);
      setLastRemoved(line);
      window.clearTimeout(undoRef.current);
      undoRef.current = window.setTimeout(() => setLastRemoved(null), 4500);
    }, 180);
  }

  function undoRemove() {
    if (!lastRemoved) return;
    add(lastRemoved);
    setLastRemoved(null);
    window.clearTimeout(undoRef.current);
  }

  async function sendOrder() {
    setServerError("");
    setFieldErrors({});
    if (shopOpen && !shopOpen.open) {
      setServerError(`${shopOpen.label}. Horario: ${shopOpen.hours}.`);
      return;
    }
    const errs: { nombre?: string; telefono?: string; direccion?: string; zona?: string } = {};
    if (!nombre.trim()) errs.nombre = "Ingresá tu nombre";
    if (telefono.trim().replace(/\D/g, "").length < 7) errs.telefono = "Ingresá un teléfono válido";
    if (tipo === "delivery" && !direccion.trim()) errs.direccion = "Ingresá dirección o punto de referencia";
    if (tipo === "delivery" && !zonaId) errs.zona = "Seleccioná una zona de delivery";
    if (errs.nombre || errs.telefono || errs.direccion || errs.zona) {
      setFieldErrors(errs);
      const first = errs.nombre ? nombreRef : errs.telefono ? telefonoRef : direccionRef;
      window.setTimeout(() => first.current?.focus(), 0);
      return;
    }

    setSending(true);
    snapshotRef.current = lines;
    const payload = {
      items_json: lines,
      total_estimado: grandTotal,
      nombre_cliente: nombre.trim(),
      telefono: telefono.trim(),
      notas: notas.trim() || null,
      tipo,
      direccion: tipo === "delivery" ? direccion.trim() : null,
      zona_id: tipo === "delivery" ? zonaId : null,
    };

    try {
      const res = await fetch("/api/pedidos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok || !data?.codigo) {
        const msg = data?.error || "No pudimos confirmar el pedido. Revisá tu conexión o escribinos por WhatsApp.";
        setServerError(msg);
        if (typeof msg === "string" && msg.includes("no disponible")) {
          setStaleNotice(msg);
        }
        setSending(false);
        return;
      }

      const codigo = String(data.codigo).toUpperCase();
      const serverTotal = typeof data.total === "number" ? data.total : grandTotal;
      window.dispatchEvent(
        new CustomEvent("cari:analytics", {
          detail: { event: "pedido_creado", total: serverTotal, count, codigo },
        }),
      );
      clear();
      setLastRemoved(null);
      setSuccess({ codigo, total: serverTotal, stored: Boolean(data.stored) });
    } catch {
      setServerError(
        "Sin conexión. Revisá tu red o escribinos por WhatsApp con el detalle del pedido.",
      );
    }
    setSending(false);
  }

  function goToPortal() {
    if (!success) return;
    window.location.href = pedidoPortalPath(success.codigo);
  }

  function notifyWhatsApp() {
    if (!success) return;
    const portalUrl = `${window.location.origin}${pedidoPortalPath(success.codigo)}`;
    const url = buildWhatsAppUrl(snapshotRef.current, {
      nombre,
      telefono,
      notas: notas || undefined,
      tipo,
      codigo: success.codigo,
      portalUrl,
      usdVes: usdVes ?? undefined,
    });
    window.dispatchEvent(
      new CustomEvent("cari:analytics", {
        detail: { event: "pedido_aviso_whatsapp", codigo: success.codigo },
      }),
    );
    const opened = window.open(url, "_blank", "noopener,noreferrer");
    if (!opened) window.location.href = url;
  }

  async function copyCode() {
    if (!success) return;
    try {
      await navigator.clipboard.writeText(success.codigo);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // clipboard unavailable
    }
  }

  function fallbackWhatsApp() {
    const notasFull = [notas, tipo === "delivery" ? `Dir: ${direccion}` : null].filter(Boolean).join(" | ");
    const url = buildWhatsAppUrl(lines, { nombre, telefono, notas: notasFull, tipo, usdVes: usdVes ?? undefined });
    const opened = window.open(url, "_blank", "noopener,noreferrer");
    if (!opened) window.location.href = url;
  }

  const showBar = count > 0 && !success;

  if (count === 0 && !success && !open) return null;

  return (
    <>
      {showBar && (
        <>
          <div
            className="pointer-events-none fixed inset-x-0 bottom-0 z-40 h-28 bg-gradient-to-t from-[var(--color-bg)] via-[var(--color-bg)]/60 to-transparent"
            aria-hidden="true"
          />
          <button
            ref={openerRef}
            type="button"
            onClick={() => setOpen(true)}
            aria-label={`Ver pedido, ${count} ${count === 1 ? "ítem" : "ítems"}, ${formatPrice(total)}`}
            className="group fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-1/2 z-50 flex -translate-x-1/2 items-center justify-between gap-3 rounded-[var(--radius-bar)] bg-[var(--color-surface)]/90 py-2 pl-3 pr-2 shadow-[var(--shadow-raised)] ring-1 ring-[var(--color-border)] pointer-fine:backdrop-blur-xl transition-all duration-300 hover:scale-[1.02] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] active:scale-[0.98]"
          >
            <span className="relative flex items-center justify-center">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-black text-white">
                <CariIcon name="bag" size={20} />
              </span>
              <span
                key={count}
                className="cari-pop absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--color-orange)] px-1 text-[11px] font-bold leading-none text-black ring-2 ring-[var(--color-surface)]"
              >
                {count}
              </span>
            </span>

            <span className="flex min-w-0 flex-col items-start leading-none">
              <span className="text-[13px] font-medium text-[var(--color-white)]">Ver pedido</span>
              <span className="mt-1 text-[11px] text-[var(--color-muted)]">
                {count} {count === 1 ? "ítem" : "ítems"}
              </span>
            </span>

            <span
              key={total}
              className="cari-pop flex items-center gap-1 rounded-[var(--radius-md)] bg-[var(--color-orange)] px-3.5 py-2 text-[14px] font-bold tabular-nums text-black transition-colors group-hover:bg-[var(--color-orange-soft)]"
            >
              {formatPrice(total)}
            </span>
          </button>
        </>
      )}

      {open && (
        <div
          className="cari-overlay fixed inset-0 z-[60] flex items-end justify-center bg-black/60 backdrop-blur-md sm:items-stretch sm:justify-end"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeSheet();
          }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={serverError ? errorId : undefined}
            className="cari-sheet flex max-h-[min(92svh,720px)] w-full max-w-md flex-col overflow-hidden rounded-t-[var(--radius-xl)] bg-[var(--color-surface)] shadow-[0_24px_80px_rgba(0,0,0,0.55)] sm:h-full sm:max-h-none sm:rounded-l-[var(--radius-xl)] sm:rounded-t-none"
          >
            <span
              className="mx-auto mt-2.5 block h-1 w-10 shrink-0 rounded-full bg-[var(--color-border)] sm:hidden"
              aria-hidden="true"
            />
            <div className="flex shrink-0 items-start justify-between gap-4 px-6 pb-4 pt-5">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[var(--color-orange)]">
                  {success ? "Listo" : "Carrito"}
                </p>
                <h2 id={titleId} className="mt-1.5 font-display text-[1.5rem] uppercase leading-none tracking-tight text-[var(--color-white)]">
                  {success ? "Pedido listo" : "Tu pedido"}
                </h2>
              </div>
              <button
                ref={closeBtnRef}
                type="button"
                aria-label="Cerrar"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--color-muted)] transition hover:bg-[var(--color-border)] hover:text-[var(--color-white)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                onClick={closeSheet}
              >
                ×
              </button>
            </div>

            {!success && count > 0 && (
              <div className="shrink-0 px-6 pb-4" aria-hidden="true">
                <div className="flex items-center gap-2">
                  {[1, 2, 3].map((s) => (
                    <span
                      key={s}
                      className={`flex-1 rounded-full transition-colors duration-500 ${
                        step >= s ? "h-1 bg-[var(--color-orange)]" : "h-0.5 bg-[var(--color-border)]"
                      }`}
                    />
                  ))}
                </div>
                <p className="mt-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-muted)]">
                  {step === 1 ? "1 · Tu pedido" : step === 2 ? "2 · Tus datos" : "3 · Confirmar"}
                </p>
              </div>
            )}

            {success ? (
              <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-1" data-lenis-prevent>                <div className="flex flex-col items-center text-center">
                  <span className="cari-check">
                    <svg viewBox="0 0 24 24">
                      <circle cx="12" cy="12" r="10" />
                      <path d="M8 12.5l2.8 2.8L16.5 9" />
                    </svg>
                  </span>
                  <h3 className="mt-4 text-[17px] font-semibold text-[var(--color-white)]">Pedido confirmado</h3>
                  <p className="mt-1 text-[13px] text-[var(--color-muted)]">
                    Guardá el código y compartí tu enlace para el seguimiento.
                  </p>

                  <div className="mt-5 w-full rounded-[var(--radius-lg)] bg-[var(--color-bg-elevated)] px-5 py-5">
                    <div className="flex items-center justify-center gap-2">
                      <span className="text-[12px] font-medium uppercase tracking-[0.14em] text-[var(--color-muted)]">
                        Código
                      </span>
                      <button
                        type="button"
                        onClick={copyCode}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--color-border)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-muted)] transition hover:text-[var(--color-white)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                      >
                        {copied ? (
                          <>
                            <span aria-hidden="true">✓</span> Copiado
                          </>
                        ) : (
                          <>
                            <CariIcon name="copy" size={14} /> Copiar
                          </>
                        )}
                      </button>
                    </div>
                    <p className="mt-2 font-display text-[2.25rem] leading-none tracking-wide text-[var(--color-orange)]">
                      {success.codigo}
                    </p>
                    <p className="mt-2 text-[14px] text-[var(--color-muted)]">
                      Total estimado {formatPrice(success.total)}
                      {usdVes != null && (
                        <span className="ml-1.5">· ≈ {formatVes(toVes(success.total, usdVes))} Bs</span>
                      )}
                    </p>
                  </div>

                  <div className="mt-3 w-full space-y-1.5 rounded-[var(--radius-lg)] bg-[var(--color-bg-elevated)] px-5 py-4 text-left text-[13px]">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[var(--color-muted)]">Modalidad</span>
                      <span className="font-medium text-[var(--color-white)]">
                        {tipo === "delivery" ? "Delivery" : "Pick-up"}
                      </span>
                    </div>
                    {tipo === "delivery" && direccion && (
                      <div className="flex items-start justify-between gap-3">
                        <span className="text-[var(--color-muted)]">Dirección</span>
                        <span className="max-w-[60%] truncate text-right font-medium text-[var(--color-white)]">
                          {direccion}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[var(--color-muted)]">Contacto</span>
                      <span className="truncate font-medium text-[var(--color-white)]">
                        {nombre} · {telefono}
                      </span>
                    </div>
                  </div>

                  {!success.stored && (
                    <p className="mt-3 text-[12px] text-amber-200/80">
                      Guardado localmente; el panel puede no verlo aún. Avisá por WhatsApp con el código.
                    </p>
                  )}
                </div>

                <div className="mt-auto space-y-2.5 pt-6">
                  <button
                    type="button"
                    onClick={goToPortal}
                    className="flex min-h-12 w-full items-center justify-center gap-1.5 rounded-[var(--radius-cta)] bg-[var(--color-orange)] text-[15px] font-medium text-black transition hover:bg-[var(--color-orange-soft)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                  >
                    Ver mi pedido <span aria-hidden="true">›</span>
                  </button>
                  <button
                    type="button"
                    onClick={notifyWhatsApp}
                    className="flex min-h-11 w-full items-center justify-center rounded-[var(--radius-cta)] bg-[var(--color-border)] text-[14px] font-medium text-[var(--color-white)] transition hover:bg-[var(--color-bg-elevated)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                  >
                    Avisar por WhatsApp
                  </button>
                  <button
                    type="button"
                    onClick={closeSheet}
                    className="w-full py-1 text-center text-[13px] font-medium text-[var(--color-muted)] transition hover:text-[var(--color-white)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                  >
                    Seguir comprando
                  </button>
                </div>
              </div>
            ) : count === 0 ? (
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-center">
                <span className="flex h-16 w-16 items-center justify-center rounded-[var(--radius-lg)] bg-[var(--color-bg-elevated)] text-[var(--color-muted)] ring-1 ring-[var(--color-border)]">
                  <CariIcon name="bag" size={28} />
                </span>
                <p className="mt-4 text-[15px] font-medium text-[var(--color-white)]">Tu pedido está vacío</p>
                <p className="mt-1 max-w-[16rem] text-[13px] leading-relaxed text-[var(--color-muted)]">
                  Agregá algo rico del menú y lo armamos acá.
                </p>
                <a
                  href="/menu"
                  className="mt-5 inline-flex min-h-11 items-center justify-center rounded-[var(--radius-cta)] bg-[var(--color-orange)] px-6 text-[14px] font-medium text-black transition hover:bg-[var(--color-orange-soft)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                >
                  Ver el menú
                </a>
              </div>
            ) : (
              <>
                <div
                  className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 [-ms-overflow-style:none] [scrollbar-width:thin] [scrollbar-color:rgba(128,128,128,0.35)_transparent]"
                  data-lenis-prevent
                >
                  <ul className="divide-y divide-[var(--color-border)]">
                    {lines.map((line) => {
                      const key = `${line.id}|${line.notes || ""}`;
                      const rawImg = line.image || getItemById(line.id)?.image;
                      const img = resolveMediaSrc(rawImg);
                      return (
                        <li key={key} className={`cari-row ${leaving === key ? "cari-row-leave" : ""} flex items-center gap-3 py-3.5 first:pt-1`}>
                          {img ? (
                            <img
                              src={img}
                              alt=""
                              loading="lazy"
                              className="h-14 w-14 shrink-0 rounded-xl object-cover bg-[var(--color-bg-elevated)] ring-1 ring-[var(--color-border)]"
                            />
                          ) : (
                            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-[var(--color-bg-elevated)] text-[var(--color-muted)] ring-1 ring-[var(--color-border)]">
                              <CariIcon name="bag" size={20} />
                            </span>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline justify-between gap-3">
                              <p className="truncate text-[15px] font-medium text-[var(--color-white)]">
                                {line.title}
                                {line.notes ? <span className="text-[var(--color-muted)]"> · {line.notes}</span> : null}
                              </p>
                              <p className="shrink-0 text-[14px] font-semibold tabular-nums text-[var(--color-white)]">
                                {formatPrice(line.price * line.qty)}
                              </p>
                            </div>
                            <p className="mt-0.5 text-[12px] text-[var(--color-muted)]">{formatPrice(line.price)} c/u</p>
                            <div className="mt-2 flex items-center gap-3">
                              <div
                                className="inline-flex items-center rounded-[var(--radius-cta)] bg-[var(--color-border)] p-0.5"
                                role="group"
                                aria-label={`Cantidad ${line.title}`}
                              >
                                <button
                                  type="button"
                                  className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-cta)] text-sm text-[var(--color-muted)] transition hover:text-[var(--color-white)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                                  onClick={() => {
                                    if (line.qty === 1) removeLine(line);
                                    else setQty(line.id, line.qty - 1, line.notes || "");
                                  }}
                                  aria-label={`Menos ${line.title}`}
                                >
                                  −
                                </button>
                                <span
                                  key={line.qty}
                                  className="cari-pop min-w-6 text-center text-[13px] font-medium tabular-nums text-[var(--color-white)]"
                                >
                                  {line.qty}
                                </span>
                                <button
                                  type="button"
                                  className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-cta)] text-sm text-[var(--color-muted)] transition hover:text-[var(--color-white)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                                  onClick={() => setQty(line.id, line.qty + 1, line.notes || "")}
                                  aria-label={`Más ${line.title}`}
                                >
                                  +
                                </button>
                              </div>
                              <button
                                type="button"
                                className="ml-1 text-[12px] font-medium text-[var(--color-muted)] transition hover:text-[var(--color-white)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                                onClick={() => removeLine(line)}
                              >
                                Quitar
                              </button>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>

                  {suggestions.length > 0 && (
                    <section className="mt-2 border-t border-[var(--color-border)] py-4">
                      <h3 className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[var(--color-muted)]">
                        Te puede gustar
                      </h3>
                      <ul className="mt-2.5 grid grid-cols-3 gap-2">
                        {suggestions.map((s) => {
                          const rawImg = s.image || getItemById(s.id)?.image;
                          const img = resolveMediaSrc(rawImg);
                          return (
                            <li key={s.id} className="group flex flex-col rounded-[var(--radius-md)] bg-[var(--color-bg-elevated)] p-2.5 ring-1 ring-[var(--color-border)] transition hover:ring-[var(--color-orange)]/40">
                              {img ? (
                                <img
                                  src={img}
                                  alt=""
                                  loading="lazy"
                                  className="aspect-square w-full rounded-[var(--radius-sm)] object-cover"
                                />
                              ) : (
                                <span className="flex aspect-square w-full items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-border)] text-[var(--color-muted)]">
                                  <CariIcon name="bag" size={20} />
                                </span>
                              )}
                              <p className="mt-2 line-clamp-2 min-h-8 text-[12px] font-medium leading-tight text-[var(--color-white)]">
                                {s.title}
                              </p>
                              <div className="mt-auto flex items-center justify-between pt-1.5">
                                <span className="text-[12px] font-semibold tabular-nums text-[var(--color-orange)]">
                                  {formatPrice(s.price)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    add(itemToCartLine(s));
                                    window.dispatchEvent(
                                      new CustomEvent("cari:cart-added", { detail: { title: s.title } }),
                                    );
                                  }}
                                  aria-label={`Agregar ${s.title}`}
                                  className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--color-orange)] text-sm font-bold text-black transition hover:bg-[var(--color-orange-soft)] active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                                >
                                  +
                                </button>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  )}

                  <div className="mt-1 space-y-4 border-t border-[var(--color-border)] pb-6 pt-4">
                    <section>
                      <h3 className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[var(--color-muted)]">
                        Modalidad
                      </h3>
                      <div
                        className="mt-2 grid grid-cols-2 gap-1 rounded-[var(--radius-cta)] bg-[var(--color-border)] p-1"
                        role="group"
                        aria-label="Modalidad de pedido"
                      >
                        <button
                          type="button"
                          onClick={() => setTipo("delivery")}
                          className={`min-h-9 rounded-[var(--radius-cta)] text-[13px] font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] ${
                            tipo === "delivery"
                              ? "bg-[var(--color-orange)] text-black shadow-[var(--shadow-cta)]"
                              : "text-[var(--color-muted)] hover:text-[var(--color-white)]"
                          }`}
                        >
                          Delivery
                        </button>
                        <button
                          type="button"
                          onClick={() => setTipo("pickup")}
                          className={`min-h-9 rounded-[var(--radius-cta)] text-[13px] font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] ${
                            tipo === "pickup"
                              ? "bg-[var(--color-orange)] text-black shadow-[var(--shadow-cta)]"
                              : "text-[var(--color-muted)] hover:text-[var(--color-white)]"
                          }`}
                        >
                          Pick-up
                        </button>
                      </div>
                      <p className="mt-2 text-[11px] text-[var(--color-muted)]">
                        {tipo === "delivery"
                          ? "Te lo llevamos hasta la puerta."
                          : "Pasás a retirarlo por el local."}
                      </p>
                      {tipo === "delivery" && zonas.length > 0 && (
                        <label className="mt-3 block">
                          <span className="text-[12px] font-medium text-[var(--color-muted)]">Zona de delivery</span>
                          <select
                            value={zonaId}
                            onChange={(e) => {
                              setZonaId(e.target.value);
                              if (fieldErrors.zona) setFieldErrors((f) => ({ ...f, zona: undefined }));
                            }}
                            className={fieldErrors.zona ? fieldError : fieldOk}
                            aria-invalid={Boolean(fieldErrors.zona)}
                          >
                            <option value="">Elegí tu zona…</option>
                            {zonas.map((z) => (
                              <option key={z.id} value={z.id}>
                                {z.nombre} — {formatPrice(z.costo_usd)}
                              </option>
                            ))}
                          </select>
                          {fieldErrors.zona && (
                            <p className="mt-1.5 text-[12px] text-red-400">{fieldErrors.zona}</p>
                          )}
                        </label>
                      )}
                    </section>

                    <section>
                      <h3 className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[var(--color-muted)]">
                        Tus datos
                      </h3>
                      <label className="mt-2 block">
                        <span className="text-[12px] font-medium text-[var(--color-muted)]">Nombre</span>
                        <input
                          ref={nombreRef}
                          value={nombre}
                          onChange={(e) => {
                            setNombre(e.target.value);
                            if (fieldErrors.nombre) setFieldErrors((f) => ({ ...f, nombre: undefined }));
                          }}
                          className={fieldErrors.nombre ? fieldError : fieldOk}
                          placeholder="Cómo te llamás"
                          autoComplete="name"
                          aria-invalid={Boolean(fieldErrors.nombre)}
                          aria-describedby={fieldErrors.nombre ? nombreErrId : undefined}
                        />
                        {fieldErrors.nombre && (
                          <p id={nombreErrId} className="mt-1.5 text-[12px] text-red-400">
                            {fieldErrors.nombre}
                          </p>
                        )}
                      </label>
                      <label className="mt-3 block">
                        <span className="text-[12px] font-medium text-[var(--color-muted)]">Teléfono</span>
                        <input
                          ref={telefonoRef}
                          value={telefono}
                          onChange={(e) => {
                            setTelefono(e.target.value);
                            if (fieldErrors.telefono) setFieldErrors((f) => ({ ...f, telefono: undefined }));
                          }}
                          className={fieldErrors.telefono ? fieldError : fieldOk}
                          placeholder="0426…"
                          autoComplete="tel"
                          inputMode="tel"
                          required
                          aria-invalid={Boolean(fieldErrors.telefono)}
                          aria-describedby={fieldErrors.telefono ? telefonoErrId : undefined}
                        />
                        {fieldErrors.telefono && (
                          <p id={telefonoErrId} className="mt-1.5 text-[12px] text-red-400">
                            {fieldErrors.telefono}
                          </p>
                        )}
                      </label>
                      {tipo === "delivery" && (
                        <label className="mt-3 block">
                          <span className="text-[12px] font-medium text-[var(--color-muted)]">Dirección / referencia</span>
                          <input
                            ref={direccionRef}
                            value={direccion}
                            onChange={(e) => {
                              setDireccion(e.target.value);
                              if (fieldErrors.direccion) setFieldErrors((f) => ({ ...f, direccion: undefined }));
                            }}
                            className={fieldErrors.direccion ? fieldError : fieldOk}
                            placeholder="Calle, punto de referencia…"
                            aria-invalid={Boolean(fieldErrors.direccion)}
                            aria-describedby={fieldErrors.direccion ? direccionErrId : undefined}
                          />
                          {fieldErrors.direccion && (
                            <p id={direccionErrId} className="mt-1.5 text-[12px] text-red-400">
                              {fieldErrors.direccion}
                            </p>
                          )}
                        </label>
                      )}
                    </section>

                    <section>
                      <h3 className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[var(--color-muted)]">
                        Notas
                      </h3>
                      <label className="mt-2 block">
                        <span className="sr-only">Notas</span>
                        <textarea
                          value={notas}
                          onChange={(e) => setNotas(e.target.value)}
                          rows={2}
                          placeholder="Sin cebolla, punto extra…"
                          className={`${fieldOk} resize-none`}
                        />
                      </label>
                    </section>

                    <p className="text-[11px] leading-relaxed text-[var(--color-muted)]">
                      El local confirma disponibilidad y te muestra cómo pagar en tu enlace de pedido.
                    </p>
                    {shopOpen && !shopOpen.open && (
                      <p className="rounded-[var(--radius-md)] bg-amber-500/10 px-4 py-3 text-[13px] text-amber-200" role="status">
                        {shopOpen.label}. Horario: {shopOpen.hours}.
                      </p>
                    )}
                    {staleNotice && (
                      <p className="rounded-[var(--radius-md)] bg-amber-500/10 px-4 py-3 text-[13px] text-amber-200" role="status">
                        {staleNotice}
                      </p>
                    )}
                    {serverError && (
                      <div className="space-y-2 rounded-[var(--radius-md)] bg-[var(--color-bg-elevated)] px-4 py-3">
                        <p id={errorId} role="alert" className="text-[13px] text-red-400">
                          {serverError}
                        </p>
                        <button
                          type="button"
                          onClick={fallbackWhatsApp}
                          className="text-[13px] font-medium text-[var(--color-orange)] underline-offset-2 hover:underline"
                        >
                          Abrir WhatsApp de todos modos
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="shrink-0 bg-[var(--color-surface)] px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3">
                  <div className="mb-3 h-px bg-gradient-to-r from-transparent via-[var(--color-border)] to-transparent" />
                  <div className="mb-3 space-y-1 text-[12px] text-[var(--color-muted)]">
                    <div className="flex justify-between gap-3">
                      <span>
                        {count} {count === 1 ? "ítem" : "ítems"}
                      </span>
                      <span className="tabular-nums text-[var(--color-white)]">{formatPrice(total)}</span>
                    </div>
                    {descuento > 0 && (
                      <div className="flex justify-between gap-3 text-emerald-300/90">
                        <span>Promo −{descuentoPct}%</span>
                        <span className="tabular-nums">−{formatPrice(descuento)}</span>
                      </div>
                    )}
                    {costoEnvio > 0 && (
                      <div className="flex justify-between gap-3">
                        <span>Envío</span>
                        <span className="tabular-nums text-[var(--color-white)]">{formatPrice(costoEnvio)}</span>
                      </div>
                    )}
                  </div>
                  <div className="mb-4 flex items-end justify-between gap-3">
                    <div>
                      <p className="text-[12px] text-[var(--color-muted)]">Total</p>
                      {usdVes != null && (
                        <p className="mt-1 text-[12px] tabular-nums text-[var(--color-muted)]">
                          ≈ {formatVes(toVes(grandTotal, usdVes))} Bs
                        </p>
                      )}
                    </div>
                    <p key={grandTotal} className="cari-pop font-display text-[1.75rem] leading-none tabular-nums text-[var(--color-white)]">
                      {formatPrice(grandTotal)}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={sending || count === 0 || Boolean(shopOpen && !shopOpen.open)}
                    onClick={sendOrder}
                    className="flex min-h-12 w-full items-center justify-center gap-2 rounded-[var(--radius-cta)] bg-[var(--color-orange)] text-[15px] font-medium text-black transition hover:bg-[var(--color-orange-soft)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {sending ? (
                      <>
                        <Spinner /> Creando pedido…
                      </>
                    ) : (
                      "Confirmar pedido"
                    )}
                  </button>
                  <p className="mt-2.5 text-center text-[11px] text-[var(--color-muted)]">
                    Recibís un código y enlace de seguimiento
                  </p>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {lastRemoved && (
        <div className="cari-undo" role="status">
          <span className="truncate">Quitado {lastRemoved.title}</span>
          <button
            type="button"
            onClick={undoRemove}
            className="shrink-0 rounded-[var(--radius-cta)] bg-[var(--color-border)] px-3 py-1.5 text-[13px] font-semibold text-[var(--color-white)] transition hover:bg-[var(--color-bg-elevated)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
          >
            Deshacer
          </button>
          <button
            type="button"
            aria-label="Descartar aviso"
            onClick={() => setLastRemoved(null)}
            className="shrink-0 flex h-7 w-7 items-center justify-center rounded-full text-[var(--color-muted)] transition hover:text-[var(--color-white)]"
          >
            ×
          </button>
        </div>
      )}

      <style>{`
        @keyframes cari-pop {
          0% { transform: scale(1); }
          40% { transform: scale(1.18); }
          100% { transform: scale(1); }
        }
        .cari-pop { animation: cari-pop var(--duration-base) var(--ease-crunch); }

        @keyframes cari-fade-in {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes cari-sheet-up {
          from { transform: translateY(100%); }
          to { transform: translateY(0); }
        }
        @keyframes cari-sheet-right {
          from { transform: translateX(100%); }
          to { transform: translateX(0); }
        }
        .cari-overlay { animation: cari-fade-in 240ms var(--ease-out) both; }
        .cari-sheet { animation: cari-sheet-up 380ms var(--ease-crunch) both; }
        @media (min-width: 640px) {
          .cari-sheet { animation-name: cari-sheet-right; }
        }

        .cari-row { transition: opacity var(--duration-fast) var(--ease-out), transform var(--duration-fast) var(--ease-out); }
        .cari-row-leave { opacity: 0; transform: translateX(-1.5rem); pointer-events: none; }

        .cari-check {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 3.5rem;
          height: 3.5rem;
          border-radius: 9999px;
          background: var(--color-orange);
          box-shadow: var(--shadow-cta);
        }
        .cari-check svg { width: 1.75rem; height: 1.75rem; overflow: visible; }
        .cari-check circle {
          fill: none;
          stroke: #000;
          stroke-width: 2;
          stroke-dasharray: 64;
          stroke-dashoffset: 64;
          animation: cari-draw 0.45s var(--ease-out) 0.1s forwards;
        }
        .cari-check path {
          fill: none;
          stroke: #000;
          stroke-width: 2.5;
          stroke-linecap: round;
          stroke-linejoin: round;
          stroke-dasharray: 24;
          stroke-dashoffset: 24;
          animation: cari-draw 0.3s var(--ease-out) 0.45s forwards;
        }
        @keyframes cari-draw {
          to { stroke-dashoffset: 0; }
        }

        .cari-undo {
          position: fixed;
          left: 50%;
          top: calc(var(--header-h) + 0.75rem);
          z-index: 70;
          display: flex;
          align-items: center;
          gap: 0.5rem;
          max-width: min(92vw, 24rem);
          transform: translate(-50%, 0);
          border-radius: var(--radius-cta);
          background: var(--color-surface);
          border: 1px solid var(--color-border);
          box-shadow: var(--shadow-raised);
          color: var(--color-white);
          padding: 0.4rem 0.4rem 0.4rem 1rem;
          font-size: 13px;
          animation: cari-drop var(--duration-base) var(--ease-out) both;
        }
        @keyframes cari-drop {
          from { opacity: 0; transform: translate(-50%, -8px); }
          to { opacity: 1; transform: translate(-50%, 0); }
        }

        @media (prefers-reduced-motion: reduce) {
          .cari-pop,
          .cari-overlay,
          .cari-sheet,
          .cari-check circle,
          .cari-check path,
          .cari-undo {
            animation: none;
          }
          .cari-row {
            transition: none;
          }
        }
      `}</style>
    </>
  );
}
