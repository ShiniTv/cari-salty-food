import { useEffect, useMemo, useSyncExternalStore } from "react";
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

function ensureClientHydrated() {
  if (clientHydrated || typeof window === "undefined") return;
  clientHydrated = true;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) lines = JSON.parse(raw) as CartLine[];
  } catch {
    lines = [];
  }
}

function emit() {
  listeners.forEach((l) => l());
  if (typeof window !== "undefined") {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(lines));
    const count = lines.reduce((sum, l) => sum + l.qty, 0);
    const total = lines.reduce((sum, l) => sum + l.price * l.qty, 0);
    window.dispatchEvent(new CustomEvent("cari:cart-updated", { detail: { count, total } }));
  }
}

function load() {
  if (typeof window === "undefined") return;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) lines = JSON.parse(raw) as CartLine[];
  } catch {
    lines = [];
  }
  clientHydrated = true;
}

const EMPTY: CartLine[] = [];

export const cartStore = {
  subscribe(listener: Listener) {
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
  hydrate() {
    load();
    emit();
  },
  /** Reload from localStorage without writing (cross-tab sync). */
  syncFromStorage() {
    load();
    listeners.forEach((l) => l());
    if (typeof window !== "undefined") {
      const count = lines.reduce((sum, l) => sum + l.qty, 0);
      const total = lines.reduce((sum, l) => sum + l.price * l.qty, 0);
      window.dispatchEvent(new CustomEvent("cari:cart-updated", { detail: { count, total } }));
    }
  },
  /** Apply server catalog prices / availability; returns ids of lines that were unavailable. */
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
      if (row.modificadores && row.modificadores.length > 0 && line.modificadores?.length) {
        const res = validateAndPriceModifiers(row.modificadores, line.modificadores);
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
    lines = lines.filter((l) => !sameCartLine(l, id, notes, modKey));
    emit();
  },
  clear() {
    lines = [];
    emit();
  },
};

export function useCart() {
  const snapshot = useSyncExternalStore(
    cartStore.subscribe,
    cartStore.getSnapshot,
    cartStore.getServerSnapshot,
  );

  useEffect(() => {
    cartStore.hydrate();
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) cartStore.syncFromStorage();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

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
