import { useState } from "react";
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
  if (!request) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={request.title}>
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-sm border border-white/10 bg-[var(--color-panel)] p-6 shadow-2xl">
        <h3 className="font-display text-lg uppercase tracking-tight text-white">{request.title}</h3>
        <p className="mt-2 text-sm leading-relaxed text-white/55">{request.message}</p>
        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            autoFocus
            className="inline-flex h-10 items-center justify-center border border-white/15 bg-white/[0.04] px-4 text-sm font-medium text-white/80 transition hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
          >
            Cancelar
          </button>
          <ConfirmButton request={request} onClose={onClose} />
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
        } finally {
          onClose();
        }
      }}
      className={`inline-flex h-10 min-w-[7rem] items-center justify-center gap-2 px-4 text-sm font-semibold shadow-[var(--shadow-cta)] transition disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] ${dangerCls}`}
    >
      {busy && <Spinner />}
      {request.confirmLabel || "Confirmar"}
    </button>
  );
}
