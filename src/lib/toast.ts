/** Unified toast for add-to-cart, undo, and errors — hero chrome material. */

export type ToastKind = "default" | "success" | "error";

export type ToastOptions = {
  label: string;
  kind?: ToastKind;
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
};

let hideTimer: number | undefined;
let bound = false;

function getEls() {
  return {
    toast: document.getElementById("cari-toast"),
    label: document.getElementById("cari-toast-label"),
    action: document.getElementById("cari-toast-action") as HTMLButtonElement | null,
  };
}

export function hideToast() {
  const { toast } = getEls();
  if (!toast) return;
  toast.classList.remove("cari-toast-visible");
  window.clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => {
    toast.hidden = true;
  }, 280);
}

export function showToast(opts: ToastOptions) {
  const { toast, label, action } = getEls();
  if (!toast || !label) return;

  label.textContent = opts.label;
  toast.dataset.kind = opts.kind ?? "default";

  if (action) {
    const hasAction = Boolean(opts.actionLabel && opts.onAction);
    action.hidden = !hasAction;
    if (hasAction) {
      action.textContent = opts.actionLabel!;
      action.onclick = () => {
        opts.onAction?.();
        hideToast();
      };
    } else {
      action.onclick = null;
    }
  }

  toast.hidden = false;
  requestAnimationFrame(() => toast.classList.add("cari-toast-visible"));
  window.clearTimeout(hideTimer);
  hideTimer = window.setTimeout(hideToast, opts.durationMs ?? 3200);
}

export function bindToastChrome() {
  if (bound) return;
  bound = true;
  document.getElementById("cari-toast-close")?.addEventListener("click", hideToast);

  window.addEventListener("cari:cart-added", ((e: CustomEvent) => {
    const title = e.detail?.title || "Producto";
    const live = document.getElementById("cart-live");
    if (live) live.textContent = `${title} agregado al pedido`;
    showToast({
      label: `${title} agregado`,
      kind: "success",
      actionLabel: "Ver pedido",
      onAction: () => window.dispatchEvent(new CustomEvent("cari:cart-open")),
    });
  }) as EventListener);

  window.addEventListener("cari:toast", ((e: CustomEvent) => {
    const d = e.detail ?? {};
    showToast({
      label: d.label ?? "",
      kind: d.kind,
      actionLabel: d.actionLabel,
      onAction: d.onAction,
      durationMs: d.durationMs,
    });
  }) as EventListener);
}
