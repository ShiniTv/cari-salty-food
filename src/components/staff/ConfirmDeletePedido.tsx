import { useState } from "react";
import { CariIcon } from "../ui/CariIcon";
import { Spinner } from "../gm/ui";

/**
 * Two-step delete for mistaken / duplicate orders. The first tap only arms it so a
 * cashier cannot wipe a ticket with one slip on a phone.
 */
export function ConfirmDeletePedido({
  codigo,
  busy,
  onDelete,
}: {
  codigo: string;
  busy: boolean;
  onDelete: () => void | Promise<void>;
}) {
  const [armed, setArmed] = useState(false);

  if (!armed) {
    return (
      <button
        type="button"
        disabled={busy}
        aria-label={`Eliminar pedido ${codigo}`}
        onClick={() => setArmed(true)}
        className="inline-flex min-h-11 w-full items-center justify-center gap-2 border border-white/12 text-[13px] text-white/45 transition hover:border-red-400/40 hover:text-red-300 disabled:opacity-40"
      >
        <CariIcon name="trash" size={15} />
        Eliminar
      </button>
    );
  }

  return (
    <div className="space-y-2">
      <p className="text-[12px] leading-snug text-white/45">
        Se borra {codigo}. Sale de cocina y de las cuentas. No se puede deshacer.
      </p>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setArmed(false)}
          className="min-h-11 text-[13px] text-white/40 transition hover:text-white"
        >
          Volver
        </button>
        <button
          type="button"
          disabled={busy}
          aria-label={`Confirmar borrar ${codigo}`}
          onClick={() => void onDelete()}
          className="inline-flex min-h-11 items-center justify-center gap-2 border border-red-400/40 bg-red-500/10 text-[13px] font-medium text-red-200 transition hover:bg-red-500/20 disabled:opacity-40"
        >
          {busy ? <Spinner /> : "Sí, borrar"}
        </button>
      </div>
    </div>
  );
}
