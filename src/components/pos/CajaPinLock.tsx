import { useState, type SyntheticEvent } from "react";

export function CajaPinLock({
  bloqueado,
  error,
  busy,
  onUnlock,
}: {
  bloqueado: boolean;
  error: string | null;
  busy: boolean;
  onUnlock: (pin: string) => void;
}) {
  const [pin, setPin] = useState("");

  function submit(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || bloqueado) return;
    onUnlock(pin);
    setPin("");
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 px-4">
      <form
        onSubmit={submit}
        className="w-full max-w-sm border border-white/15 bg-[#121212] p-5"
        aria-labelledby="caja-pin-title"
      >
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--color-orange)]">Caja</p>
        <h2 id="caja-pin-title" className="mt-1 font-display text-2xl uppercase tracking-tight text-white">
          Caja bloqueada
        </h2>
        <p className="mt-2 text-[13px] leading-snug text-white/70">
          {bloqueado
            ? "Hubo demasiados intentos. Esperá 5 minutos antes de volver a probar."
            : "Ingresá el PIN de esta caja para seguir cobrando."}
        </p>
        <label className="mt-4 block text-[11px] uppercase tracking-[0.14em] text-white/55" htmlFor="caja-pin">
          PIN
        </label>
        <input
          id="caja-pin"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={6}
          value={pin}
          disabled={busy || bloqueado}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
          className="mt-1 h-12 w-full border border-white/15 bg-black/40 px-3 text-center text-2xl tracking-[0.4em] text-white outline-none focus:border-[var(--color-orange)]"
        />
        {error && (
          <p className="mt-2 text-[13px] text-red-200" role="alert">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy || bloqueado || pin.length < 4}
          className="mt-4 inline-flex min-h-11 w-full items-center justify-center bg-[var(--color-orange)] px-4 text-[13px] font-bold text-black disabled:opacity-40"
        >
          {busy ? "Verificando…" : "Desbloquear"}
        </button>
      </form>
    </div>
  );
}
