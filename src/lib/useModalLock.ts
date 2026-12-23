import { useEffect, useRef, useState, type RefObject } from "react";

type GlobalScrollLockState = {
  count: number;
  savedOverflow: string;
};

type CariLockWindow = Window & {
  __cariScrollLockState?: GlobalScrollLockState;
  __cariScrollLockAcquire?: () => void;
  __cariScrollLockRelease?: () => void;
  __cariEscapeStack?: Array<() => void>;
};

function getGlobalState(): GlobalScrollLockState {
  const w = window as CariLockWindow;
  if (!w.__cariScrollLockState) {
    w.__cariScrollLockState = { count: 0, savedOverflow: "" };
  }
  return w.__cariScrollLockState;
}

export function acquireScrollLock(): void {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  const st = getGlobalState();
  if (st.count === 0) {
    st.savedOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.dispatchEvent(new CustomEvent("cari:scroll-lock", { detail: { locked: true } }));
  }
  st.count += 1;
}

export function releaseScrollLock(): void {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  const st = getGlobalState();
  if (st.count <= 0) return;
  st.count -= 1;
  if (st.count === 0) {
    document.body.style.overflow = st.savedOverflow;
    window.dispatchEvent(new CustomEvent("cari:scroll-lock", { detail: { locked: false } }));
  }
}

// Expose helpers on window so Astro inline scripts (Header.astro) share the exact same counter.
if (typeof window !== "undefined") {
  const w = window as CariLockWindow;
  w.__cariScrollLockAcquire = acquireScrollLock;
  w.__cariScrollLockRelease = releaseScrollLock;
}

function getEscapeStack(): Array<() => void> {
  const w = window as CariLockWindow;
  if (!w.__cariEscapeStack) w.__cariEscapeStack = [];
  return w.__cariEscapeStack;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export type UseModalLockOptions = {
  open: boolean;
  containerRef: RefObject<HTMLElement | null>;
  onClose?: () => void;
  /** Lock body scroll + pause Lenis while open. Defaults to true. */
  lockScroll?: boolean;
  /** Track mobile virtual keyboard height via visualViewport. Defaults to false. */
  trackKeyboard?: boolean;
  /** Move initial focus into the container when opened. Defaults to true. */
  autoFocus?: boolean;
};

/**
 * Shared accessible modal behavior: reference-counted global body scroll lock (shared with
 * Header.astro and pausing Lenis), LIFO `Escape` stack (closes only the topmost modal),
 * `Tab`/`Shift+Tab` focus trap, focus restoration on close, and optional `visualViewport`
 * keyboard inset tracking for iOS/Android bottom sheets.
 */
export function useModalLock({
  open,
  containerRef,
  onClose,
  lockScroll = true,
  trackKeyboard = false,
  autoFocus = true,
}: UseModalLockOptions): { keyboardInset: number } {
  const [keyboardInset, setKeyboardInset] = useState(0);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const hasOnClose = Boolean(onClose);

  useEffect(() => {
    if (!open || !lockScroll) return;
    acquireScrollLock();
    return () => releaseScrollLock();
  }, [open, lockScroll]);

  useEffect(() => {
    if (!open) return;
    const prevFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (autoFocus) {
      requestAnimationFrame(() => {
        const root = containerRef.current;
        if (!root) return;
        if (root.contains(document.activeElement)) return;
        const first = root.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
        (first ?? root).focus({ preventScroll: true });
      });
    }

    const stack = getEscapeStack();
    const escHandler = hasOnClose ? () => onCloseRef.current?.() : null;
    if (escHandler) stack.push(escHandler);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && escHandler) {
        if (stack[stack.length - 1] !== escHandler) return;
        e.preventDefault();
        e.stopPropagation();
        escHandler();
        return;
      }
      if (e.key !== "Tab") return;
      const root = containerRef.current;
      if (!root) return;
      const nodes = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first || !root.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last || !root.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (escHandler) {
        const idx = stack.lastIndexOf(escHandler);
        if (idx !== -1) stack.splice(idx, 1);
      }
      if (prevFocused && document.contains(prevFocused)) {
        prevFocused.focus({ preventScroll: true });
      }
    };
  }, [open, containerRef, hasOnClose, autoFocus]);

  useEffect(() => {
    if (!open || !trackKeyboard) {
      setKeyboardInset(0);
      return;
    }
    const vv = window.visualViewport;
    if (!vv) return;
    const sync = () => {
      const inset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      setKeyboardInset(inset > 80 ? inset : 0);
    };
    sync();
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    return () => {
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
      setKeyboardInset(0);
    };
  }, [open, trackKeyboard]);

  return { keyboardInset };
}
