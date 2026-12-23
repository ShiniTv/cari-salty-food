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

/** Last known stock by catalog id. null / missing = sin control. */
let stockById = new Map<string, number | null>();

function qtyForId(id: string, skip?: CartLine): number {
  return lines.reduce((sum, line) => (line.id === id && line !== skip ? sum + line.qty : sum), 0);
}

function remainingFor(id: string, skip?: CartLine): number {
  const stock = stockById.get(id);
  if (stock == null) return 50;
  return Math.max(0, stock - qtyForId(id, skip));
}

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
      stock?: number | null;
    }[],
  ): string[] {
    ensureClientHydrated();
    const byId = new Map(catalog.map((c) => [c.id, c]));
    stockById = new Map(catalog.map((c) => [c.id, typeof c.stock === "number" ? c.stock : null]));
    const removed: string[] = [];
    const next: CartLine[] = [];
    for (const raw of lines) {
      let line = raw;
      const row = byId.get(line.id);
      if (!row || !row.disponible) {
        removed.push(line.title || line.id);
        continue;
      }
      const stock = typeof row.stock === "number" ? row.stock : null;
      if (stock != null) {
        const already = next.reduce((sum, kept) => (kept.id === line.id ? sum + kept.qty : sum), 0);
        const room = stock - already;
        if (room <= 0) {
          removed.push(line.title || line.id);
          continue;
        }
        if (line.qty > room) line = { ...line, qty: room };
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
      const qty = Math.min(50, existing.qty + Math.min(item.qty, remainingFor(item.id)));
      if (qty === existing.qty) return;
      lines = lines.map((l) => (l === existing ? { ...l, qty } : l));
    } else {
      const qty = Math.min(50, item.qty, remainingFor(item.id));
      if (qty <= 0) return;
      lines = [...lines, { ...item, qty }];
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
      lines = lines.map((l) => {
        if (!sameCartLine(l, id, notes, modKey)) return l;
        return { ...l, qty: Math.max(1, Math.min(50, qty, remainingFor(id, l))) };
      });
    }
    emit();
  },
  remove(id: string, notes = "", modKey = "") {
    ensureClientHydrated();
    lines = lines.filter((l) => !sameCartLine(l, id, notes, modKey));
    emit();
  },
  replaceLine(
    prev: { id: string; notes?: string; modKey?: string },
    next: CartLine,
  ) {
    ensureClientHydrated();
    const prevNotes = prev.notes || "";
    const prevModKey = prev.modKey || "";
    const idx = lines.findIndex((l) => sameCartLine(l, prev.id, prevNotes, prevModKey));
    if (idx < 0) return;
    const cleaned = (next.notes || "").trim().slice(0, 200);
    const nextLine: CartLine = {
      ...next,
      qty: Math.min(50, Math.max(1, next.qty)),
      notes: cleaned || undefined,
    };
    const nextModKey = modifiersKey(nextLine.modificadores);
    const mergeAt = lines.findIndex(
      (l, i) => i !== idx && sameCartLine(l, nextLine.id, nextLine.notes || "", nextModKey),
    );
    if (mergeAt >= 0) {
      const mergedQty = Math.min(50, lines[mergeAt].qty + nextLine.qty);
      lines = lines
        .filter((_, i) => i !== idx)
        .map((l) =>
          sameCartLine(l, nextLine.id, nextLine.notes || "", nextModKey)
            ? {
                ...l,
                qty: mergedQty,
                price: nextLine.price,
                modificadores: nextLine.modificadores,
                modificadoresLabels: nextLine.modificadoresLabels,
              }
            : l,
        );
    } else {
      lines = lines.map((l, i) => (i === idx ? nextLine : l));
    }
    emit();
  },
  setNotes(id: string, nextNotes: string, prevNotes = "", modKey = "") {
    ensureClientHydrated();
    const cleaned = nextNotes.trim().slice(0, 200);
    const idx = lines.findIndex((l) => sameCartLine(l, id, prevNotes, modKey));
    if (idx < 0) return;
    const current = lines[idx];
    if ((current.notes || "") === cleaned) return;
    const mergeAt = lines.findIndex((l, i) => i !== idx && sameCartLine(l, id, cleaned, modKey));
    if (mergeAt >= 0) {
      const mergedQty = Math.min(50, lines[mergeAt].qty + current.qty);
      lines = lines
        .filter((_, i) => i !== idx)
        .map((l) => (sameCartLine(l, id, cleaned, modKey) ? { ...l, qty: mergedQty } : l));
    } else {
      lines = lines.map((l, i) => (i === idx ? { ...l, notes: cleaned || undefined } : l));
    }
    emit();
  },
  clear() {
    ensureClientHydrated();
    lines = [];
    stockById = new Map();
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
    setNotes: cartStore.setNotes,
    replaceLine: cartStore.replaceLine,
    clear: cartStore.clear,
    revalidate: cartStore.revalidate,
  };
}
