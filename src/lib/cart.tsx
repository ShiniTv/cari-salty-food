import { useMemo, useSyncExternalStore } from "react";
import type { CartLine } from "./whatsapp";
import {
  modifiersKey,
  validateAndPriceModifiers,
  type ModifierGroup,
} from "./modificadores";

function sameCartLine(line: CartLine, id: string, notes = "", modKey = ""): boolean {
  return (
    line.id === id &&
    (line.notes || "") === notes &&
    modifiersKey(line.modificadores) === modKey
  );
}

const STORAGE_KEY = "cari-cart-v1";

type Listener = () => void;

let lines: CartLine[] = [];
const listeners = new Set<Listener>();
let clientHydrated = false;
let storageBound = false;

function readStorage(): CartLine[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CartLine[]) : [];
  } catch {
    return [];
  }
}

function notifyDom(current: CartLine[]) {
  if (typeof window === "undefined") return;
  const count = current.reduce((sum, l) => sum + l.qty, 0);
  const total = current.reduce((sum, l) => sum + l.price * l.qty, 0);
  window.dispatchEvent(new CustomEvent("cari:cart-updated", { detail: { count, total } }));
}

function ensureClientHydrated() {
  if (typeof window === "undefined") return;
  if (!clientHydrated) {
    clientHydrated = true;
    lines = readStorage();
  }
  if (!storageBound) {
    storageBound = true;
    window.addEventListener("storage", (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) cartStore.syncFromStorage();
    });
  }
}

function emit() {
  listeners.forEach((l) => l());
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(lines));
    } catch {
      /* ignore private-mode quota errors */
    }
    notifyDom(lines);
  }
}

const EMPTY: CartLine[] = [];

export const cartStore = {
  subscribe(listener: Listener) {
    ensureClientHydrated();
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getSnapshot() {
    ensureClientHydrated();
    return lines;
  },
  getServerSnapshot() {
    return EMPTY;
  },
  /** Explicit hydrate (idempotent — reads localStorage without spamming writes/events). */
  hydrate() {
    if (typeof window === "undefined") return;
    const prevHydrated = clientHydrated;
    lines = readStorage();
    clientHydrated = true;
    ensureClientHydrated();
    if (!prevHydrated) {
      listeners.forEach((l) => l());
      notifyDom(lines);
    }
  },
  /** Reload from localStorage without writing (cross-tab sync). */
  syncFromStorage() {
    lines = readStorage();
    clientHydrated = true;
    listeners.forEach((l) => l());
    notifyDom(lines);
  },
  /** Apply server catalog prices / availability / required modifiers; returns removed titles. */
  revalidate(
    catalog: {
      id: string;
      title: string;
      price: number;
      disponible: boolean;
      image?: string | null;
      modificadores?: ModifierGroup[];
    }[],
  ): string[] {
    ensureClientHydrated();
    const byId = new Map(catalog.map((c) => [c.id, c]));
    const removed: string[] = [];
    const next: CartLine[] = [];
    for (const line of lines) {
      const row = byId.get(line.id);
      if (!row || !row.disponible) {
        removed.push(line.title || line.id);
        continue;
      }
      let extraUsd = 0;
      let modificadoresLabels = line.modificadoresLabels;
      if (row.modificadores && row.modificadores.length > 0) {
        const res = validateAndPriceModifiers(row.modificadores, line.modificadores ?? []);
        if (!res.ok) {
          removed.push(line.title || line.id);
          continue;
        }
        extraUsd = res.extraUsd;
        modificadoresLabels = res.labels;
      }
      next.push({
        ...line,
        title: row.title,
        price: Math.round((row.price + extraUsd) * 100) / 100,
        image: row.image || line.image,
        modificadoresLabels,
      });
    }
    lines = next;
    emit();
    return removed;
  },
  add(item: CartLine) {
    ensureClientHydrated();
    const modKey = modifiersKey(item.modificadores);
    const existing = lines.find((l) => sameCartLine(l, item.id, item.notes || "", modKey));
    if (existing) {
      lines = lines.map((l) => (l === existing ? { ...l, qty: Math.min(50, l.qty + item.qty) } : l));
    } else {
      lines = [...lines, { ...item, qty: Math.min(50, item.qty) }];
    }
    emit();
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("cari:analytics", { detail: { event: "producto_agregado", id: item.id } }));
    }
  },
  setQty(id: string, qty: number, notes = "", modKey = "") {
    ensureClientHydrated();
    if (qty <= 0) {
      lines = lines.filter((l) => !sameCartLine(l, id, notes, modKey));
    } else {
      lines = lines.map((l) =>
        sameCartLine(l, id, notes, modKey) ? { ...l, qty: Math.min(50, qty) } : l,
      );
    }
    emit();
  },
  remove(id: string, notes = "", modKey = "") {
    ensureClientHydrated();
    lines = lines.filter((l) => !sameCartLine(l, id, notes, modKey));
    emit();
  },
  clear() {
    ensureClientHydrated();
    lines = [];
    emit();
  },
};

/**
 * Selective primitive subscription for a single product's quantity.
 * Prevents all 40+ AddToCartButton islands from re-rendering when an unrelated item changes.
 */
export function useCartItemQty(itemId: string, hasModifiers: boolean): number {
  return useSyncExternalStore(
    cartStore.subscribe,
    () => {
      const current = cartStore.getSnapshot();
      if (hasModifiers) {
        return current.filter((l) => l.id === itemId).reduce((s, l) => s + l.qty, 0);
      }
      return (
        current.find((l) => l.id === itemId && !(l.notes || "") && !l.modificadores?.length)?.qty ?? 0
      );
    },
    () => 0,
  );
}

export function useCart() {
  const snapshot = useSyncExternalStore(
    cartStore.subscribe,
    cartStore.getSnapshot,
    cartStore.getServerSnapshot,
  );

  const total = useMemo(
    () => snapshot.reduce((sum, l) => sum + l.price * l.qty, 0),
    [snapshot],
  );
  const count = useMemo(() => snapshot.reduce((sum, l) => sum + l.qty, 0), [snapshot]);

  return {
    lines: snapshot,
    total,
    count,
    add: cartStore.add,
    setQty: cartStore.setQty,
    remove: cartStore.remove,
    clear: cartStore.clear,
    revalidate: cartStore.revalidate,
  };
}
