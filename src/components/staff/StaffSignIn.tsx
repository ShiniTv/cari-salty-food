import { useEffect, useId, useRef, useState } from "react";
import { Card, Spinner } from "../gm/ui";
import { CariIcon } from "../ui/CariIcon";
import { StaffHeader } from "./StaffHeader";
import { STAFF_AUTH_LOCKED, nextStaffFailState, normalizeStaffEmail } from "../../lib/staffSignIn";

const fieldClass =
  "w-full border bg-black/50 px-4 py-3.5 text-[16px] text-white placeholder:text-white/60 transition [appearance:none] focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] disabled:opacity-50";

function fieldBorder(invalid: boolean) {
  return invalid
    ? "border-red-400/55 focus:border-red-300"
    : "border-white/15 focus:border-[var(--color-orange)]/70";
}

export function StaffChrome({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-[var(--color-bg)] text-white">
      <StaffHeader gateLabel="Acceso interno" />
      <div className="cari-scroll-ghost flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-5 pt-6 pb-[max(2rem,env(safe-area-inset-bottom))]">
        <div className="m-auto w-full flex justify-center">{children}</div>
      </div>
    </div>
  );
}

export function StaffSignIn({
  heading,
  hint,
  submitting,
  error,
  info,
  onSubmit,
  extra,
}: {
  heading: string;
  hint: string;
  submitting: boolean;
  error: string | null;
  info?: string | null;
  onSubmit: (email: string, password: string) => Promise<boolean>;
  extra?: (email: string) => React.ReactNode;
}) {
  const emailId = useId();
  const passId = useId();
  const errId = useId();
  const emailRef = useRef<HTMLInputElement | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [caps, setCaps] = useState(false);
  const [fails, setFails] = useState(0);
  const [lockedUntil, setLockedUntil] = useState(0);
  const [, setTick] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia("(pointer: fine)").matches) {
      emailRef.current?.focus();
    }
  }, []);

  const locked = Date.now() < lockedUntil;
  const waitSec = locked ? Math.max(1, Math.ceil((lockedUntil - Date.now()) / 1000)) : 0;
  const busy = submitting || locked;
  const showError = locked ? `${STAFF_AUTH_LOCKED} (${waitSec}s)` : error;

  useEffect(() => {
    if (!locked) return;
    const id = window.setInterval(() => setTick((n) => n + 1), 250);
    return () => window.clearInterval(id);
  }, [locked]);

  function noteCaps(e: React.KeyboardEvent<HTMLInputElement>) {
    setCaps(e.getModifierState("CapsLock"));
  }

  async function submit(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const nextEmail = normalizeStaffEmail(email);
    if (!nextEmail || !password) return;
    setEmail(nextEmail);
    const ok = await onSubmit(nextEmail, password);
    if (ok) {
      setFails(0);
      return;
    }
    const next = nextStaffFailState(fails);
    setFails(next.fails);
    if (next.lockedUntil) setLockedUntil(next.lockedUntil);
  }

  return (
    <StaffChrome>
      <Card className="w-full max-w-[24rem] p-6 sm:p-7">
        <h1 className="font-display text-[1.85rem] uppercase leading-none tracking-[-0.03em] text-white">
          {heading}
        </h1>
        <p className="mt-2.5 text-[14px] leading-relaxed text-white/65">{hint}</p>

        <form className="mt-6" onSubmit={(e) => void submit(e)} noValidate>
          <div className="space-y-4">
            <div>
              <label htmlFor={emailId} className="text-[13px] font-medium text-white/80">
                Correo
              </label>
              <input
                ref={emailRef}
                id={emailId}
                name="email"
                type="email"
                inputMode="email"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
                disabled={busy}
                placeholder="tu@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={Boolean(showError)}
                aria-describedby={showError ? errId : undefined}
                className={`${fieldClass} ${fieldBorder(Boolean(showError))} mt-2`}
              />
            </div>

            <div>
              <div className="flex items-baseline justify-between gap-3">
                <label htmlFor={passId} className="text-[13px] font-medium text-white/70">
                  Contraseña
                </label>
                {caps && <span className="text-[12px] text-amber-200/90">Mayúsculas activas</span>}
              </div>
              <div className="relative mt-2">
                <input
                  id={passId}
                  name="password"
                  type={showPass ? "text" : "password"}
                  autoComplete="current-password"
                  spellCheck={false}
                  required
                  disabled={busy}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={noteCaps}
                  onKeyUp={noteCaps}
                  aria-invalid={Boolean(showError)}
                  aria-describedby={showError ? errId : undefined}
                  className={`${fieldClass} ${fieldBorder(Boolean(showError))} pr-12`}
                />
                <button
                  type="button"
                  disabled={busy}
                  aria-pressed={showPass}
                  aria-label={showPass ? "Ocultar contraseña" : "Mostrar contraseña"}
                  onClick={() => setShowPass((v) => !v)}
                  className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-white/65 transition hover:text-white disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-orange)]"
                >
                  <CariIcon name={showPass ? "eyeOff" : "eye"} size={18} />
                </button>
              </div>
            </div>
          </div>

          <div className="mt-4 min-h-[3.35rem]">
            {showError && (
              <p
                id={errId}
                role="alert"
                className="border border-red-400/35 bg-red-500/10 px-3.5 py-2.5 text-[14px] leading-snug text-red-100"
              >
                {showError}
              </p>
            )}
            {!showError && info && (
              <p
                role="status"
                className="border border-white/12 bg-white/[0.04] px-3.5 py-2.5 text-[14px] leading-snug text-white/70"
              >
                {info}
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={busy || !email.trim() || !password}
            className="mt-2 flex min-h-12 w-full items-center justify-center rounded-[var(--radius-cta)] bg-[var(--color-orange)] px-5 text-[16px] font-semibold text-black transition duration-[var(--duration-fast)] hover:bg-[var(--color-orange-soft)] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
          >
            {submitting ? (
              <span className="flex items-center gap-2">
                <Spinner /> Entrando…
              </span>
            ) : locked ? (
              `Esperá ${waitSec}s`
            ) : (
              "Entrar"
            )}
          </button>
        </form>

        {extra && <div className="mt-4">{extra(normalizeStaffEmail(email))}</div>}

        <p className="mt-5 text-[13px] leading-relaxed text-white/55">
          El acceso lo asigna un administrador. No hay alta pública.
        </p>
      </Card>
    </StaffChrome>
  );
}
