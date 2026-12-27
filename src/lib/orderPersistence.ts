import { useMemo, useSyncExternalStore } from "react";
import { ESTADO_LABELS, PEDIDO_ESTADOS, type PedidoEstado } from "./orders";
import { isValidLatLng, type LatLng } from "./geo";
import { isPortalToken } from "./portalLinks";
import type { CartLine } from "./whatsapp";

const ACTIVE_ORDER_KEY = "cari-active-order-v1";
const ACTIVE_ORDER_DISMISSED_KEY = "cari-active-order-dismissed-v1";
const CHECKOUT_DRAFT_KEY = "cari-checkout-draft-v1";
const CUSTOMER_PROFILE_KEY = "cari-customer-v1";
const CHECKOUT_OPEN_KEY = "cari-checkout-open-v1";
const PAYMENT_DRAFT_PREFIX = "cari-payment-draft-v1:";
const JUST_CREATED_KEY = "cari-just-created-order-v1";

export const ORDER_PERSISTENCE_TTL_MS = 24 * 60 * 60 * 1000;
export const JUST_CREATED_TTL_MS = 15 * 60 * 1000;

const VALID_ESTADOS = new Set<string>(PEDIDO_ESTADOS);
const TERMINAL_ESTADOS = new Set<string>(["entregado", "cancelado", "no_disponible"]);

export function isTerminalPedidoEstado(estado: PedidoEstado | string | null | undefined): boolean {
  return typeof estado === "string" && TERMINAL_ESTADOS.has(estado);
}

function getStorage(kind: "local" | "session"): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return kind === "local" ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

function safeGet(kind: "local" | "session", key: string): string | null {
  const s = getStorage(kind);
  if (!s) return null;
  try {
    return s.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(kind: "local" | "session", key: string, value: string): void {
  const s = getStorage(kind);
  if (!s) return;
  try {
    s.setItem(key, value);
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function safeRemove(kind: "local" | "session", key: string): void {
  const s = getStorage(kind);
  if (!s) return;
  try {
    s.removeItem(key);
  } catch {
    // Ignore private-mode errors
  }
}

function normalizeCodigo(codigo: string): string {
  return codigo.trim().toUpperCase();
}

export interface ActiveOrderRecord {
  codigo: string;
  portalToken?: string;
  estado: PedidoEstado;
  estado_label: string;
  total: number;
  createdAt: number;
  updatedAt: number;
}

function parseActiveOrder(raw: string | null, now = Date.now()): ActiveOrderRecord | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ActiveOrderRecord> | null;
    if (!parsed || typeof parsed !== "object") return null;
    const codigo = typeof parsed.codigo === "string" ? normalizeCodigo(parsed.codigo) : "";
    if (!codigo) return null;
    const estado = typeof parsed.estado === "string" && VALID_ESTADOS.has(parsed.estado)
      ? (parsed.estado as PedidoEstado)
      : null;
    if (!estado || isTerminalPedidoEstado(estado)) return null;
    const createdAt = typeof parsed.createdAt === "number" && Number.isFinite(parsed.createdAt)
      ? parsed.createdAt
      : 0;
    const updatedAt = typeof parsed.updatedAt === "number" && Number.isFinite(parsed.updatedAt)
      ? parsed.updatedAt
      : createdAt;
    if (!createdAt || now - createdAt > ORDER_PERSISTENCE_TTL_MS) return null;
    const total = typeof parsed.total === "number" && Number.isFinite(parsed.total) && parsed.total >= 0
      ? parsed.total
      : 0;
    const estado_label =
      typeof parsed.estado_label === "string" && parsed.estado_label.trim()
        ? parsed.estado_label.trim()
        : ESTADO_LABELS[estado];
    return {
      codigo,
      ...(isPortalToken(parsed.portalToken) ? { portalToken: parsed.portalToken } : {}),
      estado,
      estado_label,
      total,
      createdAt,
      updatedAt,
    };
  } catch {
    return null;
  }
}

type Listener = () => void;

let cachedOrder: ActiveOrderRecord | null = null;
let cachedDismissed: string | null = null;
let hydrated = false;
let storageListenerBound = false;
const listeners = new Set<Listener>();

function emitActiveOrder() {
  listeners.forEach((l) => l());
}

function readDismissedFromSession(): string | null {
  const raw = safeGet("session", ACTIVE_ORDER_DISMISSED_KEY);
  if (!raw) return null;
  const code = normalizeCodigo(raw);
  return code || null;
}

function ensureHydrated(now = Date.now()) {
  if (typeof window === "undefined") return;
  if (!hydrated) {
    hydrated = true;
    const raw = safeGet("local", ACTIVE_ORDER_KEY);
    cachedOrder = parseActiveOrder(raw, now);
    if (raw && !cachedOrder) {
      safeRemove("local", ACTIVE_ORDER_KEY);
    }
    cachedDismissed = readDismissedFromSession();
  }
  if (!storageListenerBound) {
    storageListenerBound = true;
    window.addEventListener("storage", (e: StorageEvent) => {
      if (e.key === ACTIVE_ORDER_KEY || e.key === null) {
        activeOrderStore.syncFromStorage();
      }
    });
  }
}

export const activeOrderStore = {
  subscribe(listener: Listener) {
    ensureHydrated();
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  getSnapshot(): ActiveOrderRecord | null {
    ensureHydrated();
    return cachedOrder;
  },

  getServerSnapshot(): ActiveOrderRecord | null {
    return null;
  },

  getDismissedSnapshot(): string | null {
    ensureHydrated();
    return cachedDismissed;
  },

  getDismissedServerSnapshot(): string | null {
    return null;
  },

  syncFromStorage(now = Date.now()) {
    hydrated = true;
    const raw = safeGet("local", ACTIVE_ORDER_KEY);
    const next = parseActiveOrder(raw, now);
    if (raw && !next) {
      safeRemove("local", ACTIVE_ORDER_KEY);
    }
    cachedOrder = next;
    cachedDismissed = readDismissedFromSession();
    emitActiveOrder();
  },

  save(
    input: {
      codigo: string;
      portalToken?: string;
      estado: PedidoEstado;
      estado_label?: string;
      total: number;
      createdAt?: number;
      updatedAt?: number;
    },
    now = Date.now(),
  ): ActiveOrderRecord | null {
    ensureHydrated(now);
    const codigo = normalizeCodigo(input.codigo);
    if (!codigo || !VALID_ESTADOS.has(input.estado)) return null;
    if (isTerminalPedidoEstado(input.estado)) {
      this.clearIfMatches(codigo);
      return null;
    }

    const prev = cachedOrder && cachedOrder.codigo === codigo ? cachedOrder : null;
    const createdAt = input.createdAt ?? prev?.createdAt ?? now;
    const updatedAt = input.updatedAt ?? now;
    const portalToken = isPortalToken(input.portalToken) ? input.portalToken : prev?.portalToken;
    const record: ActiveOrderRecord = {
      codigo,
      ...(portalToken ? { portalToken } : {}),
      estado: input.estado,
      estado_label: input.estado_label?.trim() || ESTADO_LABELS[input.estado] || input.estado,
      total: Number.isFinite(input.total) && input.total >= 0 ? input.total : prev?.total ?? 0,
      createdAt,
      updatedAt,
    };

    cachedOrder = record;
    safeSet("local", ACTIVE_ORDER_KEY, JSON.stringify(record));

    if (cachedDismissed && cachedDismissed !== codigo) {
      cachedDismissed = null;
      safeRemove("session", ACTIVE_ORDER_DISMISSED_KEY);
    }

    emitActiveOrder();
    return record;
  },

  syncStatus(
    codigo: string,
    estado: PedidoEstado,
    estado_label?: string,
    total?: number,
    now = Date.now(),
  ): ActiveOrderRecord | null {
    ensureHydrated(now);
    const norm = normalizeCodigo(codigo);
    if (!norm) return null;
    if (isTerminalPedidoEstado(estado)) {
      this.clearIfMatches(norm);
      return null;
    }
    const baseTotal = total ?? (cachedOrder?.codigo === norm ? cachedOrder.total : 0);
    return this.save({ codigo: norm, estado, estado_label, total: baseTotal }, now);
  },

  clear() {
    hydrated = true;
    cachedOrder = null;
    cachedDismissed = null;
    safeRemove("local", ACTIVE_ORDER_KEY);
    safeRemove("session", ACTIVE_ORDER_DISMISSED_KEY);
    emitActiveOrder();
  },

  clearIfMatches(codigo: string) {
    ensureHydrated();
    const norm = normalizeCodigo(codigo);
    if (!norm) return;
    if (cachedOrder?.codigo === norm) {
      this.clear();
    } else if (cachedDismissed === norm) {
      cachedDismissed = null;
      safeRemove("session", ACTIVE_ORDER_DISMISSED_KEY);
      emitActiveOrder();
    }
  },

  dismiss(codigo: string) {
    ensureHydrated();
    const norm = normalizeCodigo(codigo);
    if (!norm) return;
    cachedDismissed = norm;
    safeSet("session", ACTIVE_ORDER_DISMISSED_KEY, norm);
    emitActiveOrder();
  },

  /** Reset in-memory cache (for unit tests). */
  resetForTests() {
    cachedOrder = null;
    cachedDismissed = null;
    hydrated = false;
  },
};

export function useActiveOrder(): { order: ActiveOrderRecord | null; dismissed: boolean } {
  const order = useSyncExternalStore(
    activeOrderStore.subscribe,
    activeOrderStore.getSnapshot,
    activeOrderStore.getServerSnapshot,
  );
  const dismissedCodigo = useSyncExternalStore(
    activeOrderStore.subscribe,
    activeOrderStore.getDismissedSnapshot,
    activeOrderStore.getDismissedServerSnapshot,
  );

  return useMemo(
    () => ({
      order,
      dismissed: Boolean(order && dismissedCodigo === order.codigo),
    }),
    [order, dismissedCodigo],
  );
}

export interface CheckoutCouponDraft {
  codigo: string;
  tipo: "pct" | "fijo";
  valor: number;
  minimo_usd: number;
  label: string;
}

export interface CheckoutDraft {
  sheetView: 1 | 2 | 3;
  tipo: "delivery" | "pickup" | "local";
  zonaId: string;
  direccion: string;
  pin: LatLng | null;
  referencia: string;
  nombre: string;
  telefono: string;
  notas: string;
  cuponInput: string;
  cuponApplied: CheckoutCouponDraft | null;
  savedAt: number;
}

function parseCouponDraft(raw: unknown): CheckoutCouponDraft | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const codigo = typeof obj.codigo === "string" ? obj.codigo.trim().toUpperCase() : "";
  const tipo = obj.tipo === "pct" || obj.tipo === "fijo" ? obj.tipo : null;
  const valor = typeof obj.valor === "number" && Number.isFinite(obj.valor) ? obj.valor : null;
  const minimo_usd =
    typeof obj.minimo_usd === "number" && Number.isFinite(obj.minimo_usd) ? obj.minimo_usd : 0;
  const label = typeof obj.label === "string" ? obj.label : "";
  if (!codigo || !tipo || valor == null || valor <= 0) return null;
  return { codigo, tipo, valor, minimo_usd, label };
}

export function readCheckoutDraft(now = Date.now()): CheckoutDraft | null {
  const raw = safeGet("local", CHECKOUT_DRAFT_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== "object") return null;
    const savedAt = typeof parsed.savedAt === "number" && Number.isFinite(parsed.savedAt)
      ? parsed.savedAt
      : 0;
    if (!savedAt || now - savedAt > ORDER_PERSISTENCE_TTL_MS) {
      safeRemove("local", CHECKOUT_DRAFT_KEY);
      return null;
    }
    const rawView = parsed.sheetView;
    const sheetView: 1 | 2 | 3 = rawView === 2 || rawView === 3 ? rawView : 1;
    const tipo: "delivery" | "pickup" | "local" =
      parsed.tipo === "pickup" ? "pickup" : parsed.tipo === "local" ? "local" : "delivery";
    const rawPin = parsed.pin as { lat?: number; lng?: number } | null | undefined;
    const pin: LatLng | null =
      rawPin && isValidLatLng({ lat: rawPin.lat, lng: rawPin.lng })
        ? { lat: rawPin.lat as number, lng: rawPin.lng as number }
        : null;
    return {
      sheetView,
      tipo,
      zonaId: typeof parsed.zonaId === "string" ? parsed.zonaId : "",
      direccion: typeof parsed.direccion === "string" ? parsed.direccion : "",
      pin,
      referencia: typeof parsed.referencia === "string" ? parsed.referencia : "",
      nombre: typeof parsed.nombre === "string" ? parsed.nombre : "",
      telefono: typeof parsed.telefono === "string" ? parsed.telefono : "",
      notas: typeof parsed.notas === "string" ? parsed.notas : "",
      cuponInput: typeof parsed.cuponInput === "string" ? parsed.cuponInput : "",
      cuponApplied: parseCouponDraft(parsed.cuponApplied),
      savedAt,
    };
  } catch {
    safeRemove("local", CHECKOUT_DRAFT_KEY);
    return null;
  }
}

export function saveCheckoutDraft(
  draft: Omit<CheckoutDraft, "savedAt">,
  now = Date.now(),
): void {
  const payload: CheckoutDraft = { ...draft, savedAt: now };
  safeSet("local", CHECKOUT_DRAFT_KEY, JSON.stringify(payload));
}

export function clearCheckoutDraft(): void {
  safeRemove("local", CHECKOUT_DRAFT_KEY);
  safeRemove("session", CHECKOUT_OPEN_KEY);
}

export interface CustomerProfile {
  nombre: string;
  telefono: string;
  direccion: string;
  zonaId: string;
  referencia: string;
  tipo: "delivery" | "pickup";
  pin: LatLng | null;
  savedAt: number;
}

function clip(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function readCustomerProfile(): CustomerProfile | null {
  const raw = safeGet("local", CUSTOMER_PROFILE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== "object") return null;
    const nombre = clip(parsed.nombre, 80);
    const telefono = clip(parsed.telefono, 30);
    const direccion = clip(parsed.direccion, 240);
    if (!nombre && !telefono && !direccion) {
      safeRemove("local", CUSTOMER_PROFILE_KEY);
      return null;
    }
    const rawPin = parsed.pin as { lat?: number; lng?: number } | null | undefined;
    const pin: LatLng | null =
      rawPin && isValidLatLng({ lat: rawPin.lat, lng: rawPin.lng })
        ? { lat: rawPin.lat as number, lng: rawPin.lng as number }
        : null;
    const savedAt = typeof parsed.savedAt === "number" && Number.isFinite(parsed.savedAt)
      ? parsed.savedAt
      : 0;
    return {
      nombre,
      telefono,
      direccion,
      zonaId: clip(parsed.zonaId, 80),
      referencia: clip(parsed.referencia, 240),
      tipo: parsed.tipo === "pickup" ? "pickup" : "delivery",
      pin,
      savedAt,
    };
  } catch {
    safeRemove("local", CUSTOMER_PROFILE_KEY);
    return null;
  }
}

export function saveCustomerProfile(
  input: Omit<CustomerProfile, "savedAt">,
  now = Date.now(),
): void {
  const nombre = clip(input.nombre, 80);
  const telefono = clip(input.telefono, 30);
  const direccion = clip(input.direccion, 240);
  if (!nombre && !telefono && !direccion) return;
  const pin =
    input.pin && isValidLatLng(input.pin) ? { lat: input.pin.lat, lng: input.pin.lng } : null;
  const payload: CustomerProfile = {
    nombre,
    telefono,
    direccion,
    zonaId: clip(input.zonaId, 80),
    referencia: clip(input.referencia, 240),
    tipo: input.tipo === "pickup" ? "pickup" : "delivery",
    pin,
    savedAt: now,
  };
  safeSet("local", CUSTOMER_PROFILE_KEY, JSON.stringify(payload));
}

export function readCheckoutWasOpen(): boolean {
  return safeGet("session", CHECKOUT_OPEN_KEY) === "1";
}

export function setCheckoutWasOpen(open: boolean): void {
  if (open) {
    safeSet("session", CHECKOUT_OPEN_KEY, "1");
  } else {
    safeRemove("session", CHECKOUT_OPEN_KEY);
  }
}

export interface PaymentDraft {
  metodoPagoId: string | null;
  referencia: string;
  savedAt: number;
}

function paymentDraftKey(codigo: string): string {
  return `${PAYMENT_DRAFT_PREFIX}${normalizeCodigo(codigo)}`;
}

export function readPaymentDraft(codigo: string, now = Date.now()): PaymentDraft | null {
  const norm = normalizeCodigo(codigo);
  if (!norm) return null;
  const key = paymentDraftKey(norm);
  const raw = safeGet("session", key);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== "object") return null;
    const savedAt = typeof parsed.savedAt === "number" && Number.isFinite(parsed.savedAt)
      ? parsed.savedAt
      : 0;
    if (!savedAt || now - savedAt > ORDER_PERSISTENCE_TTL_MS) {
      safeRemove("session", key);
      return null;
    }
    return {
      metodoPagoId: typeof parsed.metodoPagoId === "string" && parsed.metodoPagoId.trim()
        ? parsed.metodoPagoId.trim()
        : null,
      referencia: typeof parsed.referencia === "string" ? parsed.referencia : "",
      savedAt,
    };
  } catch {
    safeRemove("session", key);
    return null;
  }
}

export function savePaymentDraft(
  codigo: string,
  patch: { metodoPagoId?: string | null; referencia?: string },
  now = Date.now(),
): void {
  const norm = normalizeCodigo(codigo);
  if (!norm) return;
  const prev = readPaymentDraft(norm, now);
  const next: PaymentDraft = {
    metodoPagoId: patch.metodoPagoId !== undefined ? patch.metodoPagoId : (prev?.metodoPagoId ?? null),
    referencia: patch.referencia !== undefined ? patch.referencia : (prev?.referencia ?? ""),
    savedAt: now,
  };
  safeSet("session", paymentDraftKey(norm), JSON.stringify(next));
}

export function clearPaymentDraft(codigo: string): void {
  const norm = normalizeCodigo(codigo);
  if (!norm) return;
  safeRemove("session", paymentDraftKey(norm));
}

export interface JustCreatedOrder {
  codigo: string;
  total: number;
  tipo: "delivery" | "pickup" | "local";
  nombre: string;
  telefono: string;
  notas?: string;
  items: CartLine[];
  createdAt: number;
}

export function saveJustCreatedOrder(
  order: Omit<JustCreatedOrder, "createdAt">,
  now = Date.now(),
): void {
  const codigo = normalizeCodigo(order.codigo);
  if (!codigo) return;
  const payload: JustCreatedOrder = {
    ...order,
    codigo,
    createdAt: now,
  };
  safeSet("session", JUST_CREATED_KEY, JSON.stringify(payload));
}

export function readJustCreatedOrder(codigo: string, now = Date.now()): JustCreatedOrder | null {
  const norm = normalizeCodigo(codigo);
  if (!norm) return null;
  const raw = safeGet("session", JUST_CREATED_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<JustCreatedOrder> | null;
    if (!parsed || typeof parsed !== "object") return null;
    const savedCode = typeof parsed.codigo === "string" ? normalizeCodigo(parsed.codigo) : "";
    const createdAt = typeof parsed.createdAt === "number" && Number.isFinite(parsed.createdAt)
      ? parsed.createdAt
      : 0;
    if (!savedCode || !createdAt || now - createdAt > JUST_CREATED_TTL_MS) {
      safeRemove("session", JUST_CREATED_KEY);
      return null;
    }
    if (savedCode !== norm) return null;
    return {
      codigo: savedCode,
      total: typeof parsed.total === "number" && Number.isFinite(parsed.total) ? parsed.total : 0,
      tipo:
        parsed.tipo === "pickup" ? "pickup" : parsed.tipo === "local" ? "local" : "delivery",
      nombre: typeof parsed.nombre === "string" ? parsed.nombre : "",
      telefono: typeof parsed.telefono === "string" ? parsed.telefono : "",
      notas: typeof parsed.notas === "string" && parsed.notas ? parsed.notas : undefined,
      items: Array.isArray(parsed.items) ? (parsed.items as CartLine[]) : [],
      createdAt,
    };
  } catch {
    safeRemove("session", JUST_CREATED_KEY);
    return null;
  }
}

export function clearJustCreatedOrder(codigo?: string): void {
  if (!codigo) {
    safeRemove("session", JUST_CREATED_KEY);
    return;
  }
  const existing = readJustCreatedOrder(codigo);
  if (existing) {
    safeRemove("session", JUST_CREATED_KEY);
  }
}
