import { useCallback, useEffect, useRef, useState } from "react";

type ToastKind = "success" | "error" | "info";
type ToastAction = { label: string; onAction: () => void };

export type Toast = {
  id: number;
  kind: ToastKind;
  message: string;
  action?: ToastAction;
};

function toastTone(kind: ToastKind) {
  if (kind === "success") return "border-emerald-400/30 bg-emerald-500/10 text-emerald-200";
  if (kind === "error") return "border-red-400/30 bg-red-500/10 text-red-200";
  return "border-white/15 bg-white/[0.06] text-white/80";
}

function toastBar(kind: ToastKind) {
  if (kind === "success") return "bg-emerald-400";
  if (kind === "error") return "bg-red-400";
  return "bg-[var(--color-orange)]";
}

/* ---- Toast host: renders a fixed stack bottom-right ---- */
export function ToastHost({
  toasts,
  onDismiss,
  onAction,
}: {
  toasts: Toast[];
  onDismiss: (id: number) => void;
  onAction: (id: number) => void;
}) {
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[70] flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className={`pointer-events-auto flex items-start gap-3 border p-3.5 shadow-2xl backdrop-blur-xl ${toastTone(t.kind)}`}
        >
          <span className={`mt-1 h-2 w-2 shrink-0 ${toastBar(t.kind)}`} aria-hidden="true" />
          <p className="min-w-0 flex-1 text-[13px] leading-snug">{t.message}</p>
          {t.action && (
            <button
              type="button"
              onClick={() => onAction(t.id)}
              className="shrink-0 text-[13px] font-semibold text-white underline underline-offset-4 transition hover:opacity-70"
            >
              {t.action.label}
            </button>
          )}
          <button
            type="button"
            onClick={() => onDismiss(t.id)}
            aria-label="Cerrar aviso"
            className="shrink-0 text-white/50 transition hover:text-white"
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}

/* ---- Hook: manage toast lifecycle (auto-dismiss with optional action) ---- */
export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const counter = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (kind: ToastKind, message: string, action?: ToastAction, duration = 4500) => {
      const id = ++counter.current;
      setToasts((prev) => [...prev, { id, kind, message, action }]);
      window.setTimeout(() => dismiss(id), action ? Math.max(duration, 8000) : duration);
    },
    [dismiss],
  );

  const success = useCallback((msg: string, action?: ToastAction) => push("success", msg, action), [push]);
  const error = useCallback((msg: string, action?: ToastAction) => push("error", msg, action, 6000), [push]);
  const info = useCallback((msg: string, action?: ToastAction) => push("info", msg, action), [push]);

  useEffect(() => () => setToasts([]), []);

  return { toasts, dismiss, success, error, info };
}
