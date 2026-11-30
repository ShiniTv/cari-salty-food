import { useEffect, useState, type RefObject } from "react";

let lockCount = 0;
let savedOverflow = "";

function lockBodyScroll() {
  if (typeof document === "undefined") return;
  if (lockCount === 0) {
    savedOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.dispatchEvent(new CustomEvent("cari:scroll-lock", { detail: { locked: true } }));
  }
  lockCount += 1;
}

function unlockBodyScroll() {
  if (typeof document === "undefined" || lockCount === 0) return;
  lockCount -= 1;
  if (lockCount === 0) {
    document.body.style.overflow = savedOverflow;
    window.dispatchEvent(new CustomEvent("cari:scroll-lock", { detail: { locked: false } }));
  }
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
 * Shared accessible modal behavior: reference-counted body scroll lock (with Lenis pause),
 * `Tab`/`Shift+Tab` focus trap, `Escape` dismissal, focus restoration on close, and optional
 * `visualViewport` keyboard inset tracking for iOS/Android bottom sheets.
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

  useEffect(() => {
    if (!open || !lockScroll) return;
    lockBodyScroll();
    return () => unlockBodyScroll();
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

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && onClose) {
        e.preventDefault();
        onClose();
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
      if (prevFocused && document.contains(prevFocused)) {
        prevFocused.focus({ preventScroll: true });
      }
    };
  }, [open, containerRef, onClose, autoFocus]);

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
