import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { cartStore, useCart } from "../../lib/cart";
import { formatPrice, getItemById as originalItemById, MENU_ITEMS } from "../../data/menu";
import { businessName, isCleanInstallation } from "../../lib/installation";

const getItemById = (id: string) => (isCleanInstallation() ? undefined : originalItemById(id));
import { buildWhatsAppUrl, itemToCartLine, pedidoPortalPath, type CartLine } from "../../lib/whatsapp";
import { isPortalToken, portalAccessKey } from "../../lib/portalLinks";
import { fetchIdempotente } from "../../lib/idempotenciaClient";
import type { MenuItem } from "../../data/menu";
import { resolveMediaSrc } from "../../lib/img";
import { formatHoursForCustomer } from "../../lib/hours";
import { formatVes, toVes } from "../../lib/money";
import { modifiersKey, parseModifierGroups, type ModifierGroup } from "../../lib/modificadores";
import { ESTADO_LABELS, type PedidoEstado } from "../../lib/orders";
import {
  activeOrderStore,
  clearCheckoutDraft,
  isTerminalPedidoEstado,
  readCheckoutDraft,
  readCheckoutWasOpen,
  readCustomerProfile,
  saveCheckoutDraft,
  saveCustomerProfile,
  saveJustCreatedOrder,
  setCheckoutWasOpen,
  useActiveOrder,
  type CheckoutCouponDraft,
} from "../../lib/orderPersistence";
import { mesaSessionStore } from "../../lib/mesaSession";
import { etiquetaEntrega } from "../../lib/entrega";
import { useUsdVesRate } from "../../lib/useUsdVesRate";
import { Spinner } from "../gm/ui";
import { MenuSelect } from "../gm/MenuSelect";
import { CariIcon, CariMorphIcon } from "../ui/CariIcon";
import { ModifierModal } from "./ModifierModal";
import type { LatLng } from "../../lib/geo";
import { acquireScrollLock, releaseScrollLock } from "../../lib/useModalLock";
export { AddToCartButton } from "./AddToCartButton";

const LocationPicker = lazy(() =>
  import("../map/LocationPicker").then((m) => ({ default: m.LocationPicker })),
);

type CatalogItem = {
  id: string;
  title: string;
  price: number;
  disponible: boolean;
  image: string | null;
  category?: string;
  description?: string;
  modificadores?: ModifierGroup[];
  stock?: number | null;
};

type DeliveryZona = { id: string; nombre: string; costo_usd: number };

function setLenisLocked(locked: boolean) {
  const lenis = (window as any).__cariLenis as { stop?: () => void; start?: () => void } | undefined;
  if (!lenis) return;
  if (locked) lenis.stop?.();
  else lenis.start?.();
}

const fieldBase =
  "mt-1 w-full bg-[var(--color-bg-elevated)] px-3 py-2.5 text-base text-[var(--color-white)] placeholder:text-white/45 transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:py-2 sm:text-[13px]";
const fieldOk = `${fieldBase} border border-white/10`;
const fieldError = `${fieldBase} border border-red-400/70`;
const iconBtn =
  "inline-flex h-11 w-11 shrink-0 items-center justify-center text-white/65 transition hover:text-white active:scale-[0.95] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-8 sm:w-8";
const kicker = "text-[10.5px] font-medium uppercase tracking-[0.16em] text-white/60";
const ctaClass =
  "flex min-h-11 w-full items-center justify-center gap-2 rounded-[var(--radius-cta)] bg-[var(--color-orange)] text-[14px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)] active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] disabled:cursor-not-allowed disabled:opacity-60";

const AVISO_SIN_PEDIDOS_WEB = "Este negocio no recibe pedidos por la web. Podés consultar el menú y pedir en el local.";

export function CartTicket() {
  const { lines, total, count, setQty, setNotes, replaceLine, remove, clear, add, revalidate } = useCart();
  const { order: activeOrder, dismissed: activeOrderDismissed } = useActiveOrder();
  const mesaSession = useSyncExternalStore(
    mesaSessionStore.subscribe,
    mesaSessionStore.getSnapshot,
    mesaSessionStore.getServerSnapshot,
  );
  const [open, setOpen] = useState(false);
  const [sheetView, setSheetView] = useState<1 | 2 | 3>(1);
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [notas, setNotas] = useState("");
  const [direccion, setDireccion] = useState("");
  const [tipo, setTipo] = useState<"delivery" | "pickup" | "local">("delivery");
  const [retiroTercero, setRetiroTercero] = useState(false);
  const [repartoExterno, setRepartoExterno] = useState(false);
  const [deliveryLocal, setDeliveryLocal] = useState(true);
  const [deliveryExternoOn, setDeliveryExternoOn] = useState(false);
  const [pickupOn, setPickupOn] = useState(true);
  const [zonaId, setZonaId] = useState("");
  const [pin, setPin] = useState<LatLng | null>(null);
  const [referencia, setReferencia] = useState("");
  const [mapOpen, setMapOpen] = useState(false);
  const [zonas, setZonas] = useState<DeliveryZona[]>([]);
  const [descuentoPct, setDescuentoPct] = useState(0);
  const [cuponInput, setCuponInput] = useState("");
  const [cuponApplied, setCuponApplied] = useState<CheckoutCouponDraft | null>(null);
  const [cuponOpen, setCuponOpen] = useState(false);
  const [cuponBusy, setCuponBusy] = useState(false);
  const [cuponError, setCuponError] = useState("");
  const [horario, setShopOpen] = useState<{ open: boolean; label: string; hours: string } | null>(null);
  const [pedidosWebOn, setPedidosWebOn] = useState(true);
  const [cuponesOn, setCuponesOn] = useState(true);
  const sinPedidosWeb = !pedidosWebOn && !mesaSession;
  const shopOpen = sinPedidosWeb ? { open: false, label: AVISO_SIN_PEDIDOS_WEB, hours: "" } : horario;
  useEffect(() => {
    if (cuponesOn) return;
    setCuponApplied(null);
    setCuponInput("");
    setCuponError("");
    setCuponOpen(false);
  }, [cuponesOn]);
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
  const [leaving, setLeaving] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [noteEditKey, setNoteEditKey] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [justAdded, setJustAdded] = useState<string | null>(null);
  const [addedFlash, setAddedFlash] = useState<string | null>(null);
  const [catalogStatus, setCatalogStatus] = useState<"idle" | "loading" | "ok" | "error">("idle");
  const [suggestionModItem, setSuggestionModItem] = useState<MenuItem | null>(null);
  const [editingLine, setEditingLine] = useState<CartLine | null>(null);
  const usdVes = useUsdVesRate(open || count > 0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  const nombreRef = useRef<HTMLInputElement>(null);
  const telefonoRef = useRef<HTMLInputElement>(null);
  const direccionRef = useRef<HTMLInputElement>(null);
  const justAddedRef = useRef<number | undefined>(undefined);
  const addedFlashRef = useRef<number | undefined>(undefined);
  const confirmClearRef = useRef<number | undefined>(undefined);
  const draftHydratedRef = useRef(false);
  const lastOrderRefreshRef = useRef(0);
  const titleId = useId();
  const errorId = useId();
  const nombreErrId = useId();
  const telefonoErrId = useId();
  const direccionErrId = useId();
  const snapshotRef = useRef(lines);

  const catalogPool = useMemo<MenuItem[]>(
    () =>
      liveItems.length
        ? liveItems.map(
            (i) =>
              ({
                id: i.id,
                title: i.title,
                price: i.price,
                image: i.image || undefined,
                category: (i.category || "extras") as MenuItem["category"],
                description: i.description ?? "",
                disponible: i.disponible,
                orden: 0,
                destacado: false,
                nuevo: false,
                modificadores: parseModifierGroups(i.modificadores),
              }) satisfies MenuItem,
          )
        : isCleanInstallation() ? [] : MENU_ITEMS,
    [liveItems],
  );

  const editingItem = useMemo(
    () => (editingLine ? catalogPool.find((c) => c.id === editingLine.id) ?? null : null),
    [catalogPool, editingLine],
  );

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
  useEffect(() => {
    if (mesaSession) setTipo("local");
  }, [mesaSession]);

  const costoEnvio = tipo === "delivery" && !repartoExterno && selectedZona ? selectedZona.costo_usd : 0;
  const pideDireccion = tipo === "delivery" || retiroTercero;
  const descuento = descuentoPct > 0 ? Math.round(total * (descuentoPct / 100) * 100) / 100 : 0;
  const baseAfterPromo = Math.max(0, Math.round((total - descuento) * 100) / 100);
  const cuponDescuento = useMemo(() => {
    if (!cuponApplied || baseAfterPromo < cuponApplied.minimo_usd || baseAfterPromo <= 0) return 0;
    const raw =
      cuponApplied.tipo === "pct"
        ? (baseAfterPromo * Math.min(100, cuponApplied.valor)) / 100
        : cuponApplied.valor;
    return Math.min(baseAfterPromo, Math.max(0, Math.round(raw * 100) / 100));
  }, [cuponApplied, baseAfterPromo]);
  const grandTotal = Math.round((total - descuento - cuponDescuento + costoEnvio) * 100) / 100;

  async function applyCupon() {
    const code = cuponInput.trim().toUpperCase();
    if (!code) return;
    setCuponBusy(true);
    setCuponError("");
    try {
      const res = await fetch("/api/cupones/validar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ codigo: code, subtotal: baseAfterPromo }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) {
        setCuponError(body?.error || "Cupón no válido");
        setCuponApplied(null);
      } else {
        setCuponApplied({
          codigo: body.codigo,
          tipo: body.tipo,
          valor: body.valor,
          minimo_usd: body.minimo_usd ?? 0,
          label: body.label,
        });
        setCuponInput(body.codigo);
      }
    } catch {
      setCuponError("No se pudo verificar el cupón");
    } finally {
      setCuponBusy(false);
    }
  }

  useEffect(() => {
    const draft = readCheckoutDraft();
    const profile = readCustomerProfile();
    if (draft) {
      setSheetView(draft.sheetView);
      if (!mesaSessionStore.getSnapshot()) setTipo(draft.tipo);
      setZonaId(draft.zonaId || profile?.zonaId || "");
      setDireccion(draft.direccion || profile?.direccion || "");
      setPin(draft.pin ?? profile?.pin ?? null);
      setReferencia(draft.referencia || profile?.referencia || "");
      setNombre(draft.nombre || profile?.nombre || "");
      setTelefono(draft.telefono || profile?.telefono || "");
      setNotas(draft.notas);
      setCuponInput(draft.cuponInput);
      setCuponApplied(draft.cuponApplied);
      if (draft.cuponApplied) setCuponOpen(true);
    } else if (profile) {
      if (!mesaSessionStore.getSnapshot()) setTipo(profile.tipo);
      setZonaId(profile.zonaId);
      setDireccion(profile.direccion);
      setPin(profile.pin);
      setReferencia(profile.referencia);
      setNombre(profile.nombre);
      setTelefono(profile.telefono);
    }
    if (readCheckoutWasOpen() && cartStore.getSnapshot().length > 0) {
      setOpen(true);
    } else {
      setCheckoutWasOpen(false);
    }
    draftHydratedRef.current = true;
  }, []);

  useEffect(() => {
    if (!draftHydratedRef.current) return;
    const hasAnyInput = Boolean(
      sheetView > 1 ||
        tipo !== "delivery" ||
        zonaId ||
        direccion ||
        pin ||
        referencia ||
        nombre ||
        telefono ||
        notas ||
        cuponInput ||
        cuponApplied,
    );
    if (!hasAnyInput) return;
    saveCheckoutDraft({
      sheetView,
      tipo,
      zonaId,
      direccion,
      pin,
      referencia,
      nombre,
      telefono,
      notas,
      cuponInput,
      cuponApplied,
    });
  }, [sheetView, tipo, zonaId, direccion, pin, referencia, nombre, telefono, notas, cuponInput, cuponApplied]);

  useEffect(() => {
    if (!draftHydratedRef.current) return;
    if (!nombre.trim() && !telefono.trim() && !direccion.trim()) return;
    if (tipo === "local") {
      const prev = readCustomerProfile();
      saveCustomerProfile({
        nombre,
        telefono,
        direccion: prev?.direccion || direccion,
        zonaId: prev?.zonaId || zonaId,
        referencia: prev?.referencia || referencia,
        tipo: prev?.tipo || "delivery",
        pin: prev?.pin ?? null,
      });
      return;
    }
    saveCustomerProfile({
      nombre,
      telefono,
      direccion,
      zonaId,
      referencia,
      tipo: tipo === "pickup" ? "pickup" : "delivery",
      pin: tipo === "delivery" ? pin : null,
    });
  }, [nombre, telefono, direccion, zonaId, referencia, tipo, pin]);

  useEffect(() => {
    if (!draftHydratedRef.current) return;
    setCheckoutWasOpen(open && count > 0);
  }, [open, count]);

  useEffect(() => {
    if (!open) setEditingLine(null);
  }, [open]);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener("cari:cart-open", onOpen);
    return () => window.removeEventListener("cari:cart-open", onOpen);
  }, []);

  useEffect(() => {
    const onAdded = (event: Event) => {
      const title = (event as CustomEvent<{ title?: string }>).detail?.title?.trim();
      if (!title) return;
      setAddedFlash(title);
      window.clearTimeout(addedFlashRef.current);
      addedFlashRef.current = window.setTimeout(() => setAddedFlash(null), 2200);
    };
    window.addEventListener("cari:cart-added", onAdded);
    return () => {
      window.removeEventListener("cari:cart-added", onAdded);
      window.clearTimeout(addedFlashRef.current);
    };
  }, []);

  // Persisted island: close the sheet on ClientRouter swaps (not initial reloads)
  // so Lenis/body lock never leaks across pages, while keeping typed checkout fields.
  useEffect(() => {
    const onSwap = () => {
      setOpen(false);
      setCheckoutWasOpen(false);
      setServerError("");
      setFieldErrors({});
      document.body.style.overflow = "";
      setLenisLocked(false);
    };
    document.addEventListener("astro:after-swap", onSwap);
    return () => document.removeEventListener("astro:after-swap", onSwap);
  }, []);

  const showActiveOrderBar = Boolean(activeOrder && !activeOrderDismissed);

  useEffect(() => {
    document.body.classList.toggle("cari-order-bar-active", showActiveOrderBar);
    return () => {
      document.body.classList.remove("cari-order-bar-active");
    };
  }, [showActiveOrderBar]);

  useEffect(() => {
    if (!activeOrder) return;
    const codigo = activeOrder.codigo;
    const accessKey = portalAccessKey(activeOrder);
    const updatedAt = activeOrder.updatedAt;
    let cancelled = false;

    const refresh = async () => {
      const now = Date.now();
      if (now - Math.max(updatedAt, lastOrderRefreshRef.current) < 30_000) return;
      lastOrderRefreshRef.current = now;
      try {
        const res = await fetch(`/api/pedidos/${encodeURIComponent(accessKey)}`);
        if (cancelled) return;
        if (res.status === 404) {
          activeOrderStore.clearIfMatches(codigo);
          return;
        }
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        const pedido = data?.pedido as
          | { estado?: PedidoEstado; estado_label?: string; total_estimado?: number }
          | undefined;
        if (!data?.ok || !pedido?.estado) return;
        if (isTerminalPedidoEstado(pedido.estado)) {
          activeOrderStore.clearIfMatches(codigo);
        } else {
          const current = activeOrderStore.getSnapshot();
          if (current?.codigo === codigo && isPortalToken(data.portal_token)) {
            activeOrderStore.save({ ...current, portalToken: data.portal_token });
          }
          activeOrderStore.syncStatus(
            codigo,
            pedido.estado,
            pedido.estado_label,
            typeof pedido.total_estimado === "number" ? pedido.total_estimado : undefined,
          );
        }
      } catch {
        // Transient network error: keep showing last known active order state.
      }
    };

    void refresh();
    const onVisibility = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [activeOrder?.codigo, activeOrder?.portalToken, activeOrder?.updatedAt]);

  const fetchLiveCatalog = useCallback(async () => {
    setCatalogStatus("loading");
    try {
      const r = await fetch("/api/catalog", { cache: "no-store" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      if (!d?.ok) throw new Error("Respuesta inválida");
      const items = (d.items || []) as CatalogItem[];
      setLiveItems(items);
      setDescuentoPct(Number(d.descuento_pct) || 0);
      setZonas((d.zonas || []) as DeliveryZona[]);
      if (d.open) setShopOpen(d.open);
      setPedidosWebOn(d.pedidos_web !== false);
      setCuponesOn(d.cupones !== false);
      if (d.salon === false && mesaSessionStore.getSnapshot()) {
        mesaSessionStore.clear();
        setTipo("pickup");
      }
      const localOn = d.delivery_local !== false;
      const externoOn = d.delivery_externo === true;
      setDeliveryLocal(localOn);
      if (isCleanInstallation()) {
        const pickup = d.pickup !== false;
        setPickupOn(pickup);
        if (!pickup && (localOn || externoOn)) {
          setTipo((current) => current === "pickup" ? "delivery" : current);
          setRetiroTercero(false);
        }
      }
      setDeliveryExternoOn(externoOn);
      if (!externoOn) setRepartoExterno(false);
      if (!localOn) {
        setTipo((current) => {
          if (current !== "delivery") return current;
          return externoOn ? "delivery" : "pickup";
        });
        setRepartoExterno(externoOn);
      }
      setCatalogStatus("ok");
      if (items.length) {
        const removed = revalidate(items);
        if (removed.length) {
          setStaleNotice(
            `Actualizamos el carrito: no disponibles o requieren personalización — ${removed.join(", ")}.`,
          );
        } else {
          setStaleNotice("");
        }
      }
    } catch {
      setCatalogStatus("error");
    }
  }, [revalidate]);

  useEffect(() => {
    if (!open) return;
    void fetchLiveCatalog();
  }, [open, fetchLiveCatalog]);

  useEffect(() => {
    if (!open) return;
    const root = scrollRef.current;
    if (!root) return;
    const onFocus = (e: FocusEvent) => {
      const t = e.target;
      if (!(t instanceof HTMLElement) || !root.contains(t)) return;
      if (!t.matches("input, textarea, select")) return;
      requestAnimationFrame(() => {
        t.scrollIntoView({ block: "nearest", behavior: "smooth" });
      });
    };
    root.addEventListener("focusin", onFocus);
    return () => root.removeEventListener("focusin", onFocus);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const vv = window.visualViewport;
    const root = scrollRef.current;
    if (!vv || !root) return;
    const syncInset = () => {
      const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      root.style.paddingBottom = inset > 0 ? `${inset + 16}px` : "";
    };
    vv.addEventListener("resize", syncInset);
    vv.addEventListener("scroll", syncInset);
    syncInset();
    return () => {
      vv.removeEventListener("resize", syncInset);
      vv.removeEventListener("scroll", syncInset);
      root.style.paddingBottom = "";
    };
  }, [open]);

  const suggestionModOpenRef = useRef(false);
  suggestionModOpenRef.current = Boolean(suggestionModItem);

  useEffect(() => {
    if (!open) return;
    closeBtnRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (suggestionModOpenRef.current) return;
        closeSheet();
      }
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
    acquireScrollLock();
    return () => {
      document.removeEventListener("keydown", onKey);
      releaseScrollLock();
    };
  }, [open]);

  function closeSheet() {
    setOpen(false);
    setSheetView(1);
    setServerError("");
    setFieldErrors({});
    setLeaving(null);
    setConfirmClear(false);
    window.clearTimeout(confirmClearRef.current);
    window.setTimeout(() => openerRef.current?.focus(), 0);
  }

  function clearPedido() {
    if (count === 0) return;
    if (!confirmClear) {
      setConfirmClear(true);
      window.clearTimeout(confirmClearRef.current);
      confirmClearRef.current = window.setTimeout(() => setConfirmClear(false), 6000);
      return;
    }
    window.clearTimeout(confirmClearRef.current);
    setConfirmClear(false);
    const snapshot = lines.map((line) => ({ ...line }));
    const couponSnap = cuponApplied;
    const couponInputSnap = cuponInput;
    clear();
    setCuponApplied(null);
    setCuponInput("");
    setCuponError("");
    setCuponOpen(false);
    setSheetView(1);
    window.dispatchEvent(
      new CustomEvent("cari:toast", {
        detail: {
          label: "Pedido vaciado",
          actionLabel: "Deshacer",
          durationMs: 4500,
          onAction: () => {
            for (const line of snapshot) add(line);
            if (couponSnap) {
              setCuponApplied(couponSnap);
              setCuponInput(couponInputSnap);
              setCuponOpen(true);
            }
          },
        },
      }),
    );
  }

  function removeLine(line: CartLine) {
    const modKey = modifiersKey(line.modificadores);
    const key = `${line.id}|${line.notes || ""}|${modKey}`;
    setLeaving(key);
    window.setTimeout(() => {
      remove(line.id, line.notes || "", modKey);
      setLeaving(null);
      window.dispatchEvent(
        new CustomEvent("cari:toast", {
          detail: {
            label: `Quitado ${line.title}`,
            actionLabel: "Deshacer",
            onAction: () => add(line),
            durationMs: 4500,
          },
        }),
      );
    }, 180);
  }

  function addSuggestion(item: MenuItem) {
    if (item.modificadores && item.modificadores.length > 0) {
      setSuggestionModItem(item);
      return;
    }
    add(itemToCartLine(item));
    setJustAdded(item.id);
    window.clearTimeout(justAddedRef.current);
    justAddedRef.current = window.setTimeout(() => setJustAdded(null), 1100);
    window.dispatchEvent(new CustomEvent("cari:cart-added", { detail: { title: item.title } }));
  }

  async function sendOrder() {
    setServerError("");
    setFieldErrors({});
    if (shopOpen && !shopOpen.open) {
      setServerError(sinPedidosWeb ? AVISO_SIN_PEDIDOS_WEB : `${shopOpen.label}. Horario: ${formatHoursForCustomer(shopOpen.hours)}.`);
      return;
    }
    const errs: { nombre?: string; telefono?: string; direccion?: string; zona?: string } = {};
    if (!nombre.trim()) errs.nombre = "Ingresá tu nombre";
    if (telefono.trim().replace(/\D/g, "").length < 7) errs.telefono = "Ingresá un teléfono válido";
    if (tipo === "local" && !mesaSession?.token) {
      setServerError("Escaneá el QR de la mesa para pedir en local.");
      return;
    }
    if (tipo === "delivery" && !deliveryLocal && !repartoExterno) {
      setServerError("El delivery del local no está disponible. Elegí retiro o pick-up.");
      setSheetView(2);
      return;
    }
    if (tipo === "delivery" && !direccion.trim()) errs.direccion = "Ingresá dirección o punto de referencia";
    if (tipo === "delivery" && !repartoExterno && !zonaId) {
      errs.zona =
        zonas.length === 0
          ? "No hay zonas de delivery cargadas. Reintentá o elegí Pick-up."
          : "Seleccioná una zona de delivery";
    }
    if (errs.nombre || errs.telefono || errs.direccion || errs.zona) {
      setFieldErrors(errs);
      if ((errs.zona || errs.direccion) && !errs.nombre && !errs.telefono) {
        setSheetView(2);
      }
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
      direccion: pideDireccion && direccion.trim() ? direccion.trim() : null,
      zona_id: tipo === "delivery" && !repartoExterno ? zonaId : null,
      cupon_codigo: cuponApplied && cuponDescuento > 0 ? cuponApplied.codigo : null,
      lat: pideDireccion && pin ? pin.lat : null,
      lng: pideDireccion && pin ? pin.lng : null,
      referencia: pideDireccion && referencia.trim() ? referencia.trim() : null,
      retiro_tercero: tipo === "pickup" && retiroTercero,
      reparto_modo: tipo === "delivery" ? (repartoExterno ? "externo" : "local") : null,
      mesa_token: tipo === "local" ? mesaSession?.token ?? null : null,
    };

    try {
      const res = await fetchIdempotente("/api/pedidos", {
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

      // Never clear the cart on a phantom code: without service role the API may
      // return ok + codigo with stored:false, and the portal/POS would never see it.
      if (data.stored === false) {
        setServerError(
          "El pedido no se guardó en el sistema. Escribinos por WhatsApp con el detalle o reintentá en unos minutos.",
        );
        setSending(false);
        return;
      }

      const codigo = String(data.codigo).toUpperCase();
      if (!isPortalToken(data.portal_token)) {
        setServerError(
          `Tu pedido ${codigo} fue guardado, pero no pudimos abrir el seguimiento. Escribinos por WhatsApp con ese código para recibir el enlace seguro.`,
        );
        setSending(false);
        return;
      }
      const portalToken: string = data.portal_token;
      const serverTotal = typeof data.total === "number" ? data.total : grandTotal;
      window.dispatchEvent(
        new CustomEvent("cari:analytics", {
          detail: { event: "pedido_creado", total: serverTotal, count, codigo },
        }),
      );
      activeOrderStore.save({
        codigo,
        portalToken,
        estado: "nuevo",
        estado_label: ESTADO_LABELS.nuevo,
        total: serverTotal,
      });
      saveJustCreatedOrder({
        codigo,
        total: serverTotal,
        tipo,
        nombre: nombre.trim(),
        telefono: telefono.trim(),
        notas: notas.trim() || undefined,
        items: snapshotRef.current,
      });
      saveCustomerProfile({
        nombre: nombre.trim(),
        telefono: telefono.trim(),
        direccion: tipo === "local" ? readCustomerProfile()?.direccion || direccion : direccion,
        zonaId: tipo === "local" ? readCustomerProfile()?.zonaId || zonaId : zonaId,
        referencia: tipo === "local" ? readCustomerProfile()?.referencia || referencia : referencia,
        tipo: tipo === "pickup" ? "pickup" : tipo === "local" ? readCustomerProfile()?.tipo || "delivery" : "delivery",
        pin: tipo === "delivery" ? pin : tipo === "local" ? readCustomerProfile()?.pin ?? null : null,
      });
      clear();
      clearCheckoutDraft();
      setCuponApplied(null);
      setCuponInput("");
      setCuponError("");
      setCuponOpen(false);
      setOpen(false);
      setSheetView(1);
      releaseScrollLock();
      window.location.assign(pedidoPortalPath(portalToken));
      return;
    } catch {
      setServerError(
        "Sin conexión. Revisá tu red o escribinos por WhatsApp con el detalle del pedido.",
      );
    }
    setSending(false);
  }

  function fallbackWhatsApp() {
    const notasFull = [notas, tipo === "delivery" ? `Dir: ${direccion}` : null].filter(Boolean).join(" | ");
    const url = buildWhatsAppUrl(lines, {
      nombre,
      telefono,
      notas: notasFull,
      tipo,
      retiroTercero: tipo === "pickup" && retiroTercero,
      repartoModo: tipo === "delivery" ? (repartoExterno ? "externo" : "local") : null,
      usdVes: usdVes ?? undefined,
    });
    const opened = window.open(url, "_blank", "noopener,noreferrer");
    if (!opened) window.location.href = url;
  }

  const showBar = count > 0;
  const dockRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const root = document.documentElement;
    const dock = dockRef.current;
    if (!dock || open) {
      root.style.setProperty("--cart-dock-h", "0px");
      return;
    }
    const apply = () => {
      const top = dock.getBoundingClientRect().top;
      const clearance = Math.max(0, Math.ceil(window.innerHeight - top + 12));
      root.style.setProperty("--cart-dock-h", `${clearance}px`);
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(dock);
    window.addEventListener("resize", apply);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", apply);
      root.style.setProperty("--cart-dock-h", "0px");
    };
  }, [showBar, showActiveOrderBar, open, count]);

  if (count === 0 && !open && !showActiveOrderBar) return null;

  return (
    <>
      {(showBar || showActiveOrderBar) && (
        <>
          <div
            className="pointer-events-none fixed inset-x-0 bottom-0 z-40 h-28 bg-gradient-to-t from-[var(--color-bg)] via-[var(--color-bg)]/60 to-transparent"
            aria-hidden="true"
          />
          <div
            ref={dockRef}
            className="pointer-events-none fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-1/2 z-[45] flex w-[min(92vw,24rem)] -translate-x-1/2 flex-col items-center gap-2"
          >
            {showActiveOrderBar && activeOrder && (
              <div className="pointer-events-auto cari-frost flex w-full items-center gap-2 rounded-[var(--radius-lg)] py-2 pl-3 pr-1.5 shadow-[var(--shadow-raised)] ring-1 ring-[var(--color-orange)]/35">
                <a
                  href={pedidoPortalPath(portalAccessKey(activeOrder))}
                  aria-label={`Seguir pedido ${activeOrder.codigo}, ${activeOrder.estado_label}`}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full bg-[var(--color-orange)] motion-safe:animate-pulse"
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1 leading-tight">
                    <span className="block truncate text-[12px] font-semibold tracking-tight text-white">
                      Pedido <span className="font-mono text-[var(--color-orange)]">{activeOrder.codigo}</span>
                    </span>
                    <span className="mt-0.5 block truncate text-[11px] text-white/65">
                      {activeOrder.estado_label}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-[var(--radius-cta)] bg-[var(--color-orange)] px-2.5 py-1 text-[11.5px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)]">
                    Seguir ›
                  </span>
                </a>
                <button
                  type="button"
                  onClick={() => activeOrderStore.dismiss(activeOrder.codigo)}
                  aria-label={`Ocultar barra del pedido ${activeOrder.codigo}`}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-chip)] text-white/50 transition hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                >
                  <CariIcon name="x" size={14} />
                </button>
              </div>
            )}

            {showBar && (
              <button
                ref={openerRef}
                type="button"
                onClick={() => setOpen(true)}
                aria-label={
                  addedFlash
                    ? `Ver pedido, ${addedFlash} agregado, ${count} ${count === 1 ? "ítem" : "ítems"}, ${formatPrice(total)}`
                    : `Ver pedido, ${count} ${count === 1 ? "ítem" : "ítems"}, ${formatPrice(total)}`
                }
                className="pointer-events-auto group cari-frost flex items-center gap-3.5 rounded-[var(--radius-lg)] py-2.5 pl-3 pr-4 shadow-[var(--shadow-raised)] ring-1 ring-white/10 transition duration-[var(--duration-fast)] hover:ring-white/18 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] active:scale-[0.98]"
              >
                <span className="relative flex items-center justify-center">
                  <span className="flex h-9 w-9 items-center justify-center text-white/90">
                    <CariIcon name="bag" size={18} />
                  </span>
                  <span
                    key={count}
                    className="cari-pop absolute -right-0.5 -top-0.5 flex h-[1.125rem] min-w-[1.125rem] items-center justify-center rounded-full bg-[var(--color-orange)] px-1 text-[10px] font-bold leading-none text-black ring-2 ring-[var(--color-surface)]"
                  >
                    {count}
                  </span>
                </span>

                <span className="flex min-w-0 flex-col items-start leading-none">
                  <span className="text-[13px] font-medium tracking-tight text-white">Ver pedido</span>
                  <span
                    key={addedFlash ?? `count-${count}`}
                    className={`mt-1 max-w-[10.5rem] truncate text-[11px] ${
                      addedFlash ? "cari-pop text-white/90" : "text-white/65"
                    }`}
                  >
                    {addedFlash ?? `${count} ${count === 1 ? "ítem" : "ítems"}`}
                  </span>
                </span>

                <span
                  key={total}
                  className="cari-pop ml-1 border-l border-white/10 pl-3.5 text-[14px] font-semibold tabular-nums tracking-tight text-white"
                >
                  {formatPrice(total)}
                </span>
              </button>
            )}
          </div>
        </>
      )}

      {open && (
        <div
          className="cari-overlay fixed inset-0 z-[80] flex items-end justify-center bg-black/60 backdrop-blur-md sm:items-stretch sm:justify-end"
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
            className="cari-sheet flex h-[min(92dvh,100%)] w-full max-w-md flex-col overflow-hidden bg-[var(--color-bg)] ring-1 ring-white/10 sm:h-full sm:max-h-none"
          >
            <header className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-2.5 sm:px-5">
              <div className="min-w-0">
                <h2
                  id={titleId}
                  className="font-display text-[1.35rem] uppercase leading-none tracking-tight text-white"
                >
                  Tu pedido
                </h2>
                {count > 0 && (
                  <p className="mt-1 text-[12px] text-white/65">
                    Paso {sheetView} de 3 · {count} {count === 1 ? "ítem" : "ítems"}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {count > 0 && sheetView === 1 && (
                  <button
                    type="button"
                    onClick={clearPedido}
                    aria-label={confirmClear ? "Confirmar vaciar pedido" : "Vaciar pedido"}
                    className={`inline-flex min-h-11 items-center px-2 text-[12px] font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:min-h-8 ${
                      confirmClear ? "text-red-300" : "text-white/60 hover:text-white"
                    }`}
                  >
                    {confirmClear ? "¿Vaciar?" : "Vaciar pedido"}
                  </button>
                )}
                <button ref={closeBtnRef} type="button" aria-label="Cerrar" className={iconBtn} onClick={closeSheet}>
                  <CariIcon name="x" size={17} />
                </button>
              </div>
            </header>

            {count === 0 ? (
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-center sm:px-5">
                <p className="font-script text-[length:var(--text-xl)] text-[var(--color-orange)]">{businessName("cari")}</p>
                <p className="mt-4 font-display text-2xl uppercase text-white">Tu pedido está vacío</p>
                <p className="mt-2 max-w-[16rem] text-[13px] leading-relaxed text-white/45">
                  Agregá algo del menú — te lo armamos acá.
                </p>
                <a
                  href="/menu"
                  className={`${ctaClass} mt-5 min-h-11 w-auto px-6`}
                >
                  Ver el menú
                </a>
              </div>
            ) : (
              <>
                {shopOpen && !shopOpen.open && (
                  <p className="shrink-0 bg-amber-500/10 px-4 py-2 text-[13px] leading-relaxed text-amber-100 sm:px-5" role="status">
                    {sinPedidosWeb
                      ? AVISO_SIN_PEDIDOS_WEB
                      : <>{shopOpen.label}. Horario: {formatHoursForCustomer(shopOpen.hours)}. Los pedidos se reciben en ese horario.</>}
                  </p>
                )}
                <div
                  ref={scrollRef}
                  className="cari-scroll-ghost min-h-0 flex-1 scroll-pb-6 overflow-y-auto overscroll-contain px-4 pb-6 sm:px-5"
                  data-lenis-prevent
                >
                  {sheetView === 1 && (
                    <>
                  <ul className="pt-1.5">
                    {lines.map((line) => {
                      const modKey = modifiersKey(line.modificadores);
                      const key = `${line.id}|${line.notes || ""}|${modKey}`;
                      const live = catalogPool.find((c) => c.id === line.id);
                      const rawImg = live?.image || line.image || getItemById(line.id)?.image;
                      const img = resolveMediaSrc(rawImg);
                      const canEditMods = Boolean(live?.modificadores && live.modificadores.length > 0);
                      return (
                        <li
                          key={key}
                          className={`cari-row ${leaving === key ? "cari-row-leave" : ""} border-b border-white/[0.06] py-2 last:border-0`}
                        >
                          <div className="flex items-center gap-2.5">
                            {img ? (
                              <img
                                src={img}
                                alt=""
                                loading="lazy"
                                className="h-14 w-14 shrink-0 rounded-[var(--radius-sm)] object-cover bg-[var(--color-bg-elevated)]"
                              />
                            ) : (
                              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-white/[0.05] text-white/50">
                                <CariIcon name="bag" size={18} />
                              </span>
                            )}
                            <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-baseline justify-between gap-2">
                                  <p className="min-w-0 text-[14px] font-medium leading-snug text-white">
                                    {line.title}
                                  </p>
                                  <span className="shrink-0 font-display text-[14px] leading-none tabular-nums text-white sm:hidden">
                                    {formatPrice(line.price * line.qty)}
                                  </span>
                                </div>
                                {(line.qty > 1 || (line.modificadoresLabels && line.modificadoresLabels.length > 0)) && (
                                  <p className="mt-0.5 text-[11.5px] leading-snug text-white/60">
                                    {line.qty > 1 ? (
                                      <span className="tabular-nums">
                                        {line.qty} × {formatPrice(line.price)}
                                      </span>
                                    ) : null}
                                    {line.qty > 1 && line.modificadoresLabels && line.modificadoresLabels.length > 0
                                      ? " · "
                                      : null}
                                    {line.modificadoresLabels && line.modificadoresLabels.length > 0 ? (
                                      <span className="text-[var(--color-orange-soft)]">
                                        {line.modificadoresLabels.join(" · ")}
                                      </span>
                                    ) : null}
                                  </p>
                                )}
                                {noteEditKey === key ? (
                                  <div className="mt-1.5 flex gap-1.5">
                                    <input
                                      type="text"
                                      maxLength={200}
                                      value={noteDraft}
                                      autoFocus
                                      onChange={(e) => setNoteDraft(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter") {
                                          e.preventDefault();
                                          e.stopPropagation();
                                          setNotes(line.id, noteDraft, line.notes || "", modKey);
                                          setNoteEditKey(null);
                                        }
                                        if (e.key === "Escape") {
                                          e.preventDefault();
                                          e.stopPropagation();
                                          setNoteEditKey(null);
                                        }
                                      }}
                                      placeholder="Sin cebolla, punto extra…"
                                      aria-label={`Nota para ${line.title}`}
                                      className="min-h-9 min-w-0 flex-1 border border-white/15 bg-black/40 px-2 py-1.5 text-[13px] text-white placeholder:text-white/45 focus:border-[var(--color-orange)] focus:outline-none"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setNotes(line.id, noteDraft, line.notes || "", modKey);
                                        setNoteEditKey(null);
                                      }}
                                      className="min-h-9 shrink-0 px-2 text-[12px] font-medium text-[var(--color-orange)]"
                                    >
                                      Guardar
                                    </button>
                                  </div>
                                ) : (
                                  <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                                    {canEditMods && (
                                      <button
                                        type="button"
                                        onClick={() => setEditingLine(line)}
                                        className="shrink-0 text-[12px] font-medium text-[var(--color-orange)] transition hover:text-[var(--color-orange-soft)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                                      >
                                        Editar
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setNoteEditKey(key);
                                        setNoteDraft(line.notes || "");
                                      }}
                                      className="min-w-0 max-w-full truncate text-left text-[12px] text-white/60 transition hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                                    >
                                      {line.notes ? line.notes : "Agregar nota"}
                                    </button>
                                  </div>
                                )}
                              </div>
                              <div className="flex items-center justify-between gap-2 sm:justify-end">
                                <div className="flex shrink-0 items-center gap-1">
                                  <div className="flex items-center gap-0.5" role="group" aria-label={`Cantidad ${line.title}`}>
                                    <button
                                      type="button"
                                      className="inline-flex h-10 w-10 items-center justify-center border border-white/15 bg-white/[0.04] text-white/85 transition hover:border-white/30 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-8 sm:w-8"
                                      onClick={() => {
                                        if (line.qty === 1) removeLine(line);
                                        else setQty(line.id, line.qty - 1, line.notes || "", modKey);
                                      }}
                                      aria-label={`Menos ${line.title}`}
                                    >
                                      <CariIcon name="minus" size={12} />
                                    </button>
                                    <span
                                      key={line.qty}
                                      className="cari-pop w-6 text-center text-[13px] font-semibold tabular-nums text-white"
                                    >
                                      {line.qty}
                                    </span>
                                    <button
                                      type="button"
                                      className="inline-flex h-10 w-10 items-center justify-center border border-white/15 bg-white/[0.04] text-white/85 transition hover:border-white/30 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-8 sm:w-8"
                                      onClick={() => setQty(line.id, line.qty + 1, line.notes || "", modKey)}
                                      aria-label={`Más ${line.title}`}
                                    >
                                      <CariIcon name="plus" size={12} />
                                    </button>
                                  </div>
                                  <button
                                    type="button"
                                    className="inline-flex h-10 w-10 items-center justify-center text-white/60 transition hover:text-red-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-8 sm:w-8"
                                    onClick={() => removeLine(line)}
                                    aria-label={`Quitar ${line.title}`}
                                  >
                                    <CariIcon name="trash" size={15} />
                                  </button>
                                </div>
                                <span className="hidden min-w-[3.5rem] shrink-0 text-right font-display text-[14px] leading-none tabular-nums text-white sm:inline">
                                  {formatPrice(line.price * line.qty)}
                                </span>
                              </div>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>

                  {suggestions.length > 0 && (
                    <section className="border-t border-white/10 py-2">
                      <h3 className={kicker}>Te puede gustar</h3>
                      <ul className="mt-1">
                        {suggestions.map((s) => {
                          const live = catalogPool.find((c) => c.id === s.id);
                          const rawImg = live?.image || s.image || getItemById(s.id)?.image;
                          const img = resolveMediaSrc(rawImg);
                          const added = justAdded === s.id;
                          return (
                            <li
                              key={s.id}
                              className="flex items-center gap-2.5 border-b border-white/[0.06] py-2 last:border-0"
                            >
                              {img ? (
                                <img
                                  src={img}
                                  alt=""
                                  loading="lazy"
                                  className="h-11 w-11 shrink-0 rounded-[var(--radius-sm)] object-cover bg-[var(--color-bg-elevated)]"
                                />
                              ) : (
                                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-white/[0.04] text-white/30">
                                  <CariIcon name="bag" size={16} />
                                </span>
                              )}
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-[13px] leading-snug text-white/85">{s.title}</p>
                                <p className="mt-0.5 text-[12px] tabular-nums text-white/55">{formatPrice(s.price)}</p>
                              </div>
                              <button
                                type="button"
                                onClick={() => addSuggestion(s)}
                                aria-label={`Agregar ${s.title}`}
                                className="inline-flex h-10 w-10 shrink-0 items-center justify-center bg-[var(--color-orange)] text-black transition hover:bg-[var(--color-orange-soft)] active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                              >
                                <CariMorphIcon from="plus" to="check" active={added} size={13} />
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  )}

                  {count > 0 && cuponesOn && (
                    <section className="border-t border-white/10 py-2">
                      {cuponApplied || cuponOpen || cuponError ? (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <h3 className={kicker}>Cupón de descuento</h3>
                            {!cuponApplied && (
                              <button
                                type="button"
                                onClick={() => {
                                  setCuponOpen(false);
                                  setCuponInput("");
                                  setCuponError("");
                                }}
                                aria-label="Cerrar cupón"
                                className="inline-flex min-h-9 items-center px-1 text-[12px] font-medium text-white/60 transition hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                              >
                                Cerrar
                              </button>
                            )}
                          </div>
                          <div className="mt-1.5">
                            {cuponApplied ? (
                              <div className="flex items-center justify-between gap-2 border border-emerald-400/35 bg-emerald-500/10 px-3 py-2 text-[12px]">
                                <span className="min-w-0 truncate text-emerald-200">
                                  Cupón <strong className="font-mono">{cuponApplied.codigo}</strong> ({cuponApplied.label})
                                  {cuponDescuento <= 0 && cuponApplied.minimo_usd > 0
                                    ? ` · mín. ${formatPrice(cuponApplied.minimo_usd)}`
                                    : ""}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCuponApplied(null);
                                    setCuponInput("");
                                    setCuponError("");
                                    setCuponOpen(false);
                                  }}
                                  className="inline-flex min-h-9 shrink-0 items-center px-2 text-[12px] font-medium text-white/80 underline hover:text-white"
                                >
                                  Quitar
                                </button>
                              </div>
                            ) : (
                              <div className="flex gap-1.5">
                                <input
                                  type="text"
                                  maxLength={32}
                                  value={cuponInput}
                                  onChange={(e) => {
                                    setCuponInput(e.target.value.toUpperCase());
                                    if (cuponError) setCuponError("");
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      e.preventDefault();
                                      void applyCupon();
                                    }
                                  }}
                                  placeholder="Código de cupón"
                                  aria-label="Código de cupón"
                                  className="min-h-11 min-w-0 flex-1 border border-white/15 bg-black/40 px-3 py-2 font-mono text-base uppercase text-white placeholder:font-sans placeholder:normal-case placeholder:text-white/45 focus:border-[var(--color-orange)] focus:outline-none sm:min-h-9 sm:py-1.5 sm:text-[13px]"
                                />
                                <button
                                  type="button"
                                  disabled={cuponBusy || !cuponInput.trim()}
                                  onClick={() => void applyCupon()}
                                  className="min-h-11 shrink-0 border border-white/25 bg-white/[0.06] px-4 text-[13px] font-medium text-white transition hover:border-[var(--color-orange)] hover:text-[var(--color-orange)] disabled:opacity-40 sm:min-h-9 sm:text-[12px]"
                                >
                                  {cuponBusy ? "…" : "Aplicar"}
                                </button>
                              </div>
                            )}
                            {cuponError && (
                              <p className="mt-1.5 text-[12px] text-red-300" role="alert">
                                {cuponError}
                              </p>
                            )}
                          </div>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setCuponOpen(true)}
                          className="inline-flex min-h-11 items-center text-[13px] font-medium text-white/70 transition hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                        >
                          Tengo un cupón
                        </button>
                      )}
                    </section>
                  )}
                    </>
                  )}

                  {sheetView === 2 && (
                  <div className="space-y-3 pb-4 pt-2">
                    <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-2.5">
                      <p className="min-w-0 text-[13px] text-white/75">
                        {count} {count === 1 ? "ítem" : "ítems"} · {formatPrice(grandTotal)}
                        {mesaSession
                          ? ` · Mesa ${mesaSession.label}`
                          : tipo === "pickup"
                            ? retiroTercero
                              ? " · Retiro por delivery del cliente"
                              : " · Pick-up"
                            : selectedZona && !repartoExterno
                              ? ` · ${selectedZona.nombre}`
                              : ` · ${etiquetaEntrega({ tipo, reparto_modo: repartoExterno ? "externo" : "local" })}`}
                      </p>
                      <button
                        type="button"
                        onClick={() => setSheetView(1)}
                        className="shrink-0 text-[12px] font-medium text-[var(--color-orange)]"
                      >
                        Ver productos
                      </button>
                    </div>
                    <section>
                      <h3 className={kicker}>Modalidad</h3>
                      {mesaSession ? (
                        <div className="mt-1.5 border border-[var(--color-orange)]/35 bg-[var(--color-orange)]/10 px-3 py-3">
                          <p className="text-[13px] font-semibold text-white">En mesa {mesaSession.label}</p>
                          <p className="mt-1 text-[12px] text-white/60">
                            Pedís acá y pagás al final en caja.{" "}
                            <button
                              type="button"
                              onClick={() => {
                                mesaSessionStore.clear();
                                setTipo("pickup");
                              }}
                              className="underline decoration-white/30 underline-offset-2 hover:text-white"
                            >
                              Salir de la mesa
                            </button>
                          </p>
                        </div>
                      ) : (
                      <div className="mt-1.5 grid grid-cols-2 gap-px bg-white/10" role="group" aria-label="Modalidad de pedido">
                        {deliveryLocal && (
                          <button
                            type="button"
                            onClick={() => {
                              setTipo("delivery");
                              setRepartoExterno(false);
                              setRetiroTercero(false);
                            }}
                            aria-pressed={tipo === "delivery" && !repartoExterno}
                            className={`flex h-11 items-center justify-center gap-1.5 px-1 text-[13px] font-medium transition duration-[var(--duration-fast)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-9 sm:text-[12px] ${
                              tipo === "delivery" && !repartoExterno
                                ? "bg-[var(--color-orange)] text-black"
                                : "bg-[var(--color-bg)] text-white/60 hover:text-white"
                            }`}
                          >
                            <CariMorphIcon from="truck" to="check" active={tipo === "delivery" && !repartoExterno} size={14} />
                            Delivery
                          </button>
                        )}
                        {deliveryExternoOn && (
                          <button
                            type="button"
                            onClick={() => {
                              setTipo("delivery");
                              setRepartoExterno(true);
                              setRetiroTercero(false);
                            }}
                            aria-pressed={tipo === "delivery" && repartoExterno}
                            className={`flex h-11 items-center justify-center gap-1.5 px-1 text-[12px] font-medium transition duration-[var(--duration-fast)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-9 ${
                              tipo === "delivery" && repartoExterno
                                ? "bg-[var(--color-orange)] text-black"
                                : "bg-[var(--color-bg)] text-white/60 hover:text-white"
                            }`}
                          >
                            Motorizado externo
                          </button>
                        )}
                        {pickupOn && <button
                          type="button"
                          onClick={() => {
                            setTipo("pickup");
                            setRetiroTercero(true);
                            setRepartoExterno(false);
                          }}
                          aria-pressed={tipo === "pickup" && retiroTercero}
                          className={`flex h-11 items-center justify-center gap-1.5 px-1 text-[12px] font-medium transition duration-[var(--duration-fast)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-9 ${
                            tipo === "pickup" && retiroTercero
                              ? "bg-[var(--color-orange)] text-black"
                              : "bg-[var(--color-bg)] text-white/60 hover:text-white"
                          }`}
                        >
                          Yo mando el delivery
                        </button>}
                        {pickupOn && <button
                          type="button"
                          onClick={() => {
                            setTipo("pickup");
                            setRetiroTercero(false);
                            setRepartoExterno(false);
                          }}
                          aria-pressed={tipo === "pickup" && !retiroTercero}
                          className={`flex h-11 items-center justify-center gap-1.5 text-[13px] font-medium transition duration-[var(--duration-fast)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-9 sm:text-[12px] ${
                            tipo === "pickup" && !retiroTercero
                              ? "bg-[var(--color-orange)] text-black"
                              : "bg-[var(--color-bg)] text-white/60 hover:text-white"
                          }`}
                        >
                          <CariMorphIcon from="home" to="check" active={tipo === "pickup" && !retiroTercero} size={14} />
                          Pick-up
                        </button>}
                      </div>
                      )}
                      {tipo === "delivery" && !repartoExterno && zonas.length > 0 && (
                        <label className="mt-3 block">
                          <span className="text-[12px] font-medium text-[var(--color-muted)]">Zona de delivery</span>
                          <MenuSelect
                            label="Zona de delivery"
                            value={zonaId}
                            invalid={Boolean(fieldErrors.zona)}
                            buttonClassName={fieldErrors.zona ? fieldError : fieldOk}
                            onChange={(next) => {
                              setZonaId(next);
                              if (fieldErrors.zona) setFieldErrors((f) => ({ ...f, zona: undefined }));
                            }}
                            options={[
                              { value: "", label: "Elegí tu zona…" },
                              ...zonas.map((z) => ({ value: z.id, label: `${z.nombre} — ${formatPrice(z.costo_usd)}` })),
                            ]}
                          />
                          {fieldErrors.zona && (
                            <p className="mt-1.5 text-[12px] text-red-400">{fieldErrors.zona}</p>
                          )}
                        </label>
                      )}
                      {tipo === "delivery" && !repartoExterno && zonas.length === 0 && (
                        <div className="mt-3 border border-white/10 bg-white/[0.03] px-3 py-2.5 text-[12px] text-white/65">
                          {catalogStatus === "loading" ? (
                            <div className="h-5 w-44 motion-safe:animate-pulse bg-white/10" />
                          ) : catalogStatus === "error" ? (
                            <div className="flex items-center justify-between gap-2">
                              <span>No pudimos cargar las zonas de delivery.</span>
                              <button
                                type="button"
                                onClick={() => void fetchLiveCatalog()}
                                className="shrink-0 font-semibold text-[var(--color-orange)] underline"
                              >
                                Reintentar
                              </button>
                            </div>
                          ) : (
                            <p>
                              Delivery sin zonas activas en este momento. Elegí{" "}
                              <button
                                type="button"
                                onClick={() => setTipo("pickup")}
                                className="font-semibold text-[var(--color-orange)] underline"
                              >
                                Pick-up
                              </button>{" "}
                              o consultá por WhatsApp.
                            </p>
                          )}
                          {fieldErrors.zona && (
                            <p className="mt-1.5 text-[12px] text-red-400">{fieldErrors.zona}</p>
                          )}
                        </div>
                      )}
                      {repartoExterno && tipo === "delivery" && (
                        <p className="mt-3 text-[12px] leading-relaxed text-white/60">
                          El envío lo pagás directo al motorizado. El local solo cobra la comida.
                        </p>
                      )}
                      {retiroTercero && tipo === "pickup" && (
                        <p className="mt-3 text-[12px] leading-relaxed text-white/60">
                          El local prepara el pedido y lo entrega en mostrador. No cobra envío. La dirección es opcional, para tu motorizado.
                        </p>
                      )}
                      {pideDireccion && (
                        <label className="mt-3 block">
                          <span className="text-[12px] font-medium text-[var(--color-muted)]">
                            {retiroTercero ? "Dirección (opcional)" : "Dirección / referencia"}
                          </span>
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
                      {pideDireccion && (
                        <label className="mt-3 block">
                          <span className="text-[12px] font-medium text-[var(--color-muted)]">Referencia</span>
                          <input
                            value={referencia}
                            onChange={(e) => setReferencia(e.target.value)}
                            maxLength={240}
                            className={fieldOk}
                            placeholder="Casa verja negra, frente a la farmacia…"
                          />
                        </label>
                      )}
                      {pideDireccion && (
                        <div className="mt-3">
                          <button
                            type="button"
                            onClick={() => setMapOpen((v) => !v)}
                            className="inline-flex min-h-11 items-center text-[13px] font-medium text-[var(--color-orange)] transition hover:text-[var(--color-orange-soft)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                          >
                            {mapOpen
                              ? "Ocultar mapa"
                              : pin
                                ? "Ajustar el punto en el mapa"
                                : "Marcar en el mapa"}
                          </button>
                          <p className="mt-1 text-[12px] leading-relaxed text-white/55">
                            {pin
                              ? "Punto marcado. El repartidor lo ve al entregar."
                              : "Opcional. Ayuda al repartidor a encontrar la dirección."}
                          </p>
                          {mapOpen && (
                            <div className="mt-1.5">
                              <Suspense
                                fallback={
                                  <div className="h-[220px] w-full border border-white/10 bg-white/[0.04] motion-safe:animate-pulse" />
                                }
                              >
                                <LocationPicker value={pin} onChange={setPin} />
                              </Suspense>
                            </div>
                          )}
                        </div>
                      )}
                    </section>
                  </div>
                  )}

                  {sheetView === 3 && (
                  <div className="space-y-3 pb-4 pt-2">
                    <section className="border-b border-white/10 pb-3">
                      <div className="flex items-center justify-between gap-3">
                        <h3 className={kicker}>Resumen</h3>
                        <button
                          type="button"
                          onClick={() => setSheetView(1)}
                          className="text-[12px] font-medium text-[var(--color-orange)]"
                        >
                          Editar pedido
                        </button>
                      </div>
                      <ul className="mt-2 space-y-1.5">
                        {lines.map((line) => {
                          const modKey = modifiersKey(line.modificadores);
                          return (
                            <li key={`${line.id}|${line.notes || ""}|${modKey}`} className="flex items-start justify-between gap-3 text-[13px]">
                              <span className="min-w-0 text-white/80">
                                {line.qty}× {line.title}
                                {line.notes ? <span className="block text-[12px] text-white/55">{line.notes}</span> : null}
                                {line.modificadoresLabels && line.modificadoresLabels.length > 0 ? (
                                  <span className="block text-[12px] text-[var(--color-orange-soft)]">
                                    {line.modificadoresLabels.join(" · ")}
                                  </span>
                                ) : null}
                              </span>
                              <span className="shrink-0 tabular-nums text-white">{formatPrice(line.price * line.qty)}</span>
                            </li>
                          );
                        })}
                      </ul>
                      <div className="mt-2 flex items-start justify-between gap-3">
                        <p className="min-w-0 text-[12px] leading-relaxed text-white/60">
                          {mesaSession
                            ? `En mesa ${mesaSession.label}`
                            : tipo === "pickup"
                              ? retiroTercero
                                ? "Retiro por delivery del cliente"
                                : "Pick-up en el local"
                              : `${etiquetaEntrega({ tipo, reparto_modo: repartoExterno ? "externo" : "local" })}${!repartoExterno && selectedZona ? ` · ${selectedZona.nombre}` : ""}${direccion.trim() ? ` · ${direccion.trim()}` : ""}`}
                          {tipo === "delivery" && referencia.trim() ? ` · ${referencia.trim()}` : ""}
                        </p>
                        <button
                          type="button"
                          onClick={() => setSheetView(2)}
                          className="shrink-0 text-[12px] font-medium text-[var(--color-orange)]"
                        >
                          Editar entrega
                        </button>
                      </div>
                    </section>
                    <section>
                      <h3 className={kicker}>Tus datos</h3>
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
                    </section>

                    <section>
                      <h3 className={kicker}>Notas</h3>
                      <label className="mt-2 block">
                        <span className="sr-only">Notas</span>
                        <textarea
                          value={notas}
                          onChange={(e) => setNotas(e.target.value)}
                          onFocus={(e) => e.currentTarget.scrollIntoView({ block: "center", behavior: "smooth" })}
                          rows={2}
                          placeholder="Nota para todo el pedido…"
                          className={`${fieldOk} resize-none`}
                        />
                      </label>
                    </section>

                    {staleNotice && (
                      <p className="bg-amber-500/10 px-3 py-2 text-[13px] text-amber-200" role="status">
                        {staleNotice}
                      </p>
                    )}
                    {serverError && (
                      <div className="space-y-2 bg-[var(--color-bg-elevated)] px-3 py-2">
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
                  )}
                </div>

                <div className="shrink-0 border-t border-white/10 bg-[var(--color-bg)] px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-2.5 sm:px-5">
                  {(descuento > 0 || cuponDescuento > 0 || costoEnvio > 0) && (
                    <div className="mb-2 space-y-0.5 text-[12px] text-white/65">
                      {descuento > 0 && (
                        <div className="flex justify-between gap-3 text-emerald-300/90">
                          <span>Promo −{descuentoPct}%</span>
                          <span className="tabular-nums">−{formatPrice(descuento)}</span>
                        </div>
                      )}
                      {cuponDescuento > 0 && cuponApplied && (
                        <div className="flex justify-between gap-3 text-emerald-300">
                          <span>Cupón {cuponApplied.codigo}</span>
                          <span className="tabular-nums">−{formatPrice(cuponDescuento)}</span>
                        </div>
                      )}
                      {costoEnvio > 0 && (
                        <div className="flex justify-between gap-3">
                          <span>Envío</span>
                          <span className="tabular-nums text-white/70">{formatPrice(costoEnvio)}</span>
                        </div>
                      )}
                    </div>
                  )}
                  <div className="mb-2.5 flex items-end justify-between gap-3">
                    <div>
                      <p className={kicker}>Total</p>
                      {usdVes != null && (
                        <p className="mt-1 text-[12px] tabular-nums text-white/50">
                          Bs {formatVes(toVes(grandTotal, usdVes))}
                        </p>
                      )}
                    </div>
                    <p key={grandTotal} className="cari-pop font-display text-[1.65rem] leading-none tabular-nums text-[var(--color-orange)]">
                      {formatPrice(grandTotal)}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={
                      sinPedidosWeb ||
                      sheetView === 3 &&
                      (sending || count === 0 || Boolean(shopOpen && !shopOpen.open))
                    }
                    onClick={() => {
                      if (sheetView === 1) {
                        setSheetView(2);
                        return;
                      }
                      if (sheetView === 2) {
                        const errs: typeof fieldErrors = {};
                        if (tipo === "delivery") {
                          if (!repartoExterno && !zonaId) {
                            errs.zona =
                              zonas.length === 0
                                ? "No hay zonas de delivery cargadas. Reintentá o elegí Pick-up."
                                : "Elegí tu zona";
                          }
                          if (!direccion.trim()) errs.direccion = "Indicá la dirección";
                        }
                        if (Object.keys(errs).length) {
                          setFieldErrors(errs);
                          return;
                        }
                        setFieldErrors({});
                        setSheetView(3);
                        return;
                      }
                      void sendOrder();
                    }}
                    className={ctaClass}
                  >
                    {sheetView === 3 && sending ? (
                      <>
                        <Spinner /> Creando pedido…
                      </>
                    ) : sheetView === 3 ? (
                      <>
                        <CariIcon name="check" size={16} />
                        Confirmar pedido
                      </>
                    ) : (
                      <>Continuar</>
                    )}
                  </button>
                  {sheetView > 1 && (
                    <button
                      type="button"
                      onClick={() => setSheetView((v) => (v === 3 ? 2 : 1) as 1 | 2 | 3)}
                      className="mt-2 w-full py-1 text-center text-[13px] font-medium text-[var(--color-muted)] transition hover:text-[var(--color-white)]"
                    >
                      Volver
                    </button>
                  )}
                  <p className="mt-2 text-center text-[11px] leading-relaxed text-white/65">
                    {sheetView === 3
                      ? "Cuando el local confirme, tu enlace muestra cómo pagar y el monto en bolívares."
                      : "Podés editar antes de confirmar"}
                  </p>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {editingLine && editingItem?.modificadores && editingItem.modificadores.length > 0 && (
        <ModifierModal
          open
          item={editingItem}
          mode="edit"
          initial={{
            modificadores: editingLine.modificadores,
            notes: editingLine.notes,
            qty: editingLine.qty,
          }}
          onClose={() => setEditingLine(null)}
          onConfirm={({ qty, unitPrice, modificadores, modificadoresLabels, notes }) => {
            replaceLine(
              {
                id: editingLine.id,
                notes: editingLine.notes || "",
                modKey: modifiersKey(editingLine.modificadores),
              },
              {
                ...editingLine,
                title: editingItem.title,
                image: editingItem.image || editingLine.image,
                qty,
                price: unitPrice,
                notes: notes || undefined,
                modificadores,
                modificadoresLabels,
              },
            );
            setEditingLine(null);
          }}
        />
      )}

      {suggestionModItem && suggestionModItem.modificadores && (
        <ModifierModal
          open
          item={suggestionModItem}
          onClose={() => setSuggestionModItem(null)}
          onConfirm={({ qty, unitPrice, modificadores, modificadoresLabels, notes }) => {
            add({
              ...itemToCartLine(suggestionModItem),
              qty,
              price: unitPrice,
              notes: notes || undefined,
              modificadores,
              modificadoresLabels,
            });
            setJustAdded(suggestionModItem.id);
            window.clearTimeout(justAddedRef.current);
            justAddedRef.current = window.setTimeout(() => setJustAdded(null), 1100);
            window.dispatchEvent(new CustomEvent("cari:cart-added", { detail: { title: suggestionModItem.title } }));
            setSuggestionModItem(null);
          }}
        />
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
        .cari-sheet { animation: cari-sheet-up 340ms var(--ease-out) both; }
        @media (min-width: 640px) {
          .cari-sheet { animation-name: cari-sheet-right; }
        }

        .cari-row { transition: opacity var(--duration-fast) var(--ease-out), transform var(--duration-fast) var(--ease-out); }
        .cari-row-leave { opacity: 0; transform: translateX(-1.5rem); pointer-events: none; }

        @media (prefers-reduced-motion: reduce) {
          .cari-pop,
          .cari-overlay,
          .cari-sheet {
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
