import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import type { CartLine } from "../whatsapp";

const STORAGE_KEY = "cari-cart-v1";

type Listener = () => void;

let lines: CartLine[] = [];
const listeners = new Set<Listener>();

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
}

const EMPTY: CartLine[] = [];

export const cartStore = {
  subscribe(listener: Listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getSnapshot() {
    return lines;
  },
  getServerSnapshot() {
    return EMPTY;
  },
  hydrate() {
    load();
    emit();
  },
  add(item: CartLine) {
    const existing = lines.find((l) => l.id === item.id && (l.notes || "") === (item.notes || ""));
    if (existing) {
      lines = lines.map((l) =>
        l === existing ? { ...l, qty: l.qty + item.qty } : l,
      );
    } else {
      lines = [...lines, item];
    }
    emit();
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("cari:analytics", { detail: { event: "producto_agregado", id: item.id } }));
    }
  },
  setQty(id: string, qty: number, notes = "") {
    if (qty <= 0) {
      lines = lines.filter((l) => !(l.id === id && (l.notes || "") === notes));
    } else {
      lines = lines.map((l) =>
        l.id === id && (l.notes || "") === notes ? { ...l, qty } : l,
      );
    }
    emit();
  },
  remove(id: string, notes = "") {
    lines = lines.filter((l) => !(l.id === id && (l.notes || "") === notes));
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
    const sync = () => cartStore.hydrate();
    window.addEventListener("cari:cart-added", sync);
    return () => window.removeEventListener("cari:cart-added", sync);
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
  };
}

const CartContext = createContext<ReturnType<typeof useCart> | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const value = useCart();
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCartContext() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCartContext must be used within CartProvider");
  return ctx;
}
