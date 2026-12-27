import { useState } from "react";
import { CariIcon } from "../ui/CariIcon";
import { Spinner } from "../gm/ui";

export type OpcionesAnulacion = { motivo?: string; devolver?: boolean };

/**
 * Two-step annulment for mistaken / duplicate orders. The first tap only arms it so a
 * cashier cannot cancel a ticket with one slip on a phone.
 */
export function ConfirmDeletePedido({
  codigo,
  busy,
  onDelete,
}: {
  codigo: string;
  busy: boolean;
  onDelete: (opciones: OpcionesAnulacion) => void | Promise<void>;
}) {
  const [armed, setArmed] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [devolver, setDevolver] = useState(false);

  if (!armed) {
    return (
      <button
        type="button"
        disabled={busy}
        aria-label={`Anular pedido ${codigo}`}
        onClick={() => setArmed(true)}
        className="inline-flex min-h-11 w-full items-center justify-center gap-2 border border-white/12 text-[13px] text-white/45 transition hover:border-red-400/40 hover:text-red-300 disabled:opacity-40"
      >
        <CariIcon name="trash" size={15} />
        Anular
      </button>
    );
  }

  return (
    <div className="space-y-2">
      <p className="text-[12px] leading-snug text-white/45">
        Se anula {codigo}. Sale de cocina y de las cuentas, y queda registrado en el historial.
      </p>
      <input
        type="text"
        value={motivo}
        maxLength={240}
        onChange={(e) => setMotivo(e.target.value)}
        placeholder="Motivo de la anulación"
        aria-label={`Motivo de anulación de ${codigo}`}
        className="min-h-11 w-full border border-white/15 bg-transparent px-3 text-[13px] text-white"
      />
      <label className="flex min-h-11 items-center gap-2 text-[13px] text-white/70">
        <input type="checkbox" checked={devolver} onChange={(e) => setDevolver(e.target.checked)} />
        Registrar devolución del dinero si el pedido estaba cobrado
      </label>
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
          aria-label={`Confirmar anulación de ${codigo}`}
          onClick={() => void onDelete({ ...(motivo.trim() ? { motivo: motivo.trim() } : {}), devolver })}
          className="inline-flex min-h-11 items-center justify-center gap-2 border border-red-400/40 bg-red-500/10 text-[13px] font-medium text-red-200 transition hover:bg-red-500/20 disabled:opacity-40"
        >
          {busy ? <Spinner /> : "Sí, anular"}
        </button>
      </div>
    </div>
  );
}
