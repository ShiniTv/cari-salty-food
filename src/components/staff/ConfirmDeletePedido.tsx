import { useState } from "react";
import { CariIcon } from "../ui/CariIcon";
import { Spinner } from "../gm/ui";
import { CheckRow } from "../gm/PanelKit";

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
    <div className="space-y-2 border border-red-400/25 bg-red-500/[0.04] p-2.5">
      <p className="text-[12px] leading-snug text-white/65">
        Se anula {codigo}. Sale de cocina y de las cuentas, y queda registrado en el historial.
      </p>
      <input
        type="text"
        value={motivo}
        maxLength={240}
        onChange={(e) => setMotivo(e.target.value)}
        placeholder="Motivo de la anulación"
        aria-label={`Motivo de anulación de ${codigo}`}
        className="h-11 w-full rounded-none border border-white/15 bg-black/40 px-3 text-base text-white placeholder:text-white/45 transition focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:text-[13px]"
      />
      <CheckRow checked={devolver} onChange={setDevolver}>
        <span className="text-[12px]">Registrar devolución del dinero si el pedido estaba cobrado</span>
      </CheckRow>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setArmed(false)}
          className="min-h-11 border border-white/12 bg-white/[0.03] text-[13px] text-white/70 transition hover:border-white/30 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
        >
          Volver
        </button>
        <button
          type="button"
          disabled={busy}
          aria-label={`Confirmar anulación de ${codigo}`}
          onClick={() => void onDelete({ ...(motivo.trim() ? { motivo: motivo.trim() } : {}), devolver })}
          className="inline-flex min-h-11 items-center justify-center gap-2 border border-red-400/40 bg-red-500/10 text-[13px] font-medium text-red-200 transition hover:bg-red-500/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] disabled:opacity-40"
        >
          {busy ? <Spinner /> : "Sí, anular"}
        </button>
      </div>
    </div>
  );
}
