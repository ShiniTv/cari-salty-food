import { useCallback, useRef, useState } from "react";
import { useModalLock } from "../../lib/useModalLock";
import { Spinner } from "./ui";

export type ConfirmRequest = {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => Promise<void> | void;
};

/* ---- Custom confirm dialog (replaces native window.confirm) ---- */
export function ConfirmDialog({
  request,
  onClose,
}: {
  request: ConfirmRequest | null;
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const handleClose = useCallback(() => onCloseRef.current(), []);
  useModalLock({
    open: Boolean(request),
    containerRef: panelRef,
    onClose: handleClose,
  });

  if (!request) return null;
  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cari-confirm-title"
      aria-describedby="cari-confirm-message"
    >
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={handleClose} />
      <div
        ref={panelRef}
        className="relative w-full max-w-sm border border-white/10 bg-[var(--color-panel)] p-6 shadow-2xl"
      >
        <h3 id="cari-confirm-title" className="font-display text-lg uppercase tracking-tight text-white">
          {request.title}
        </h3>
        <p id="cari-confirm-message" className="mt-2 text-sm leading-relaxed text-[var(--color-muted)]">
          {request.message}
        </p>
        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={handleClose}
            className="inline-flex h-10 items-center justify-center border border-white/15 bg-white/[0.04] px-4 text-sm font-medium text-white/80 transition hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
          >
            Cancelar
          </button>
          <ConfirmButton request={request} onClose={handleClose} />
        </div>
      </div>
    </div>
  );
}

function ConfirmButton({ request, onClose }: { request: ConfirmRequest; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const dangerCls = request.danger
    ? "bg-red-500 text-white hover:bg-red-400"
    : "bg-[var(--color-orange)] text-black hover:bg-[var(--color-orange-soft)]";
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await request.onConfirm();
          onClose();
        } catch {
          /* Keep the dialog open so the operator can retry or cancel. */
        } finally {
          setBusy(false);
        }
      }}
      className={`inline-flex h-10 min-w-[7rem] items-center justify-center gap-2 px-4 text-sm font-semibold shadow-[var(--shadow-cta)] transition disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] ${dangerCls}`}
    >
      {busy && <Spinner />}
      {request.confirmLabel || "Confirmar"}
    </button>
  );
}
