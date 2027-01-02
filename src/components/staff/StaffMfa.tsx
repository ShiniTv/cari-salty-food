import { useCallback, useEffect, useId, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { hasAal2 } from "../../lib/mfa";
import { Card, Spinner } from "../gm/ui";
import { MenuSelect } from "../gm/MenuSelect";
import { CariIcon } from "../ui/CariIcon";
import { StaffChrome } from "./StaffSignIn";

/* Same scale as StaffSignIn, the step immediately before this one. */
const focus =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]";
const primary = `flex min-h-12 w-full items-center justify-center gap-2 rounded-[var(--radius-cta)] bg-[var(--color-orange)] px-5 text-[16px] font-semibold text-black transition duration-[var(--duration-fast)] hover:bg-[var(--color-orange-soft)] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40 ${focus}`;
const secondary = `inline-flex min-h-11 items-center justify-center gap-2 px-2 text-[14px] font-medium text-white/60 transition hover:text-white disabled:opacity-40 ${focus}`;
const gateField = `w-full border border-white/15 bg-black/50 px-4 py-3.5 text-white transition focus:border-[var(--color-orange)]/70 focus:outline-none disabled:opacity-50 ${focus}`;

/** Enrollments are named "Autenticador <timestamp>". */
function factorLabel(name: string | undefined, index: number): string {
  const stamp = /^Autenticador (\d{13})$/.exec(name ?? "")?.[1];
  if (stamp) return `Autenticador del ${new Date(Number(stamp)).toLocaleDateString("es-VE")}`;
  return name || `Autenticador ${index + 1}`;
}

type Mode = "loading" | "enroll" | "verify" | "error";
type Enrollment = { factorId: string; qr: string; secret: string };

export function StaffMfa({
  supabase,
  userId,
  onVerified,
  onLogout,
}: {
  supabase: SupabaseClient<Database>;
  userId: string;
  onVerified: () => void;
  onLogout: () => Promise<void>;
}) {
  const [mode, setMode] = useState<Mode>("loading");
  const [factors, setFactors] = useState<{ id: string; friendly_name?: string }[]>([]);
  const [factorId, setFactorId] = useState("");
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputId = useId();

  const load = useCallback(async () => {
    setMode("loading");
    setError(null);
    try {
      const { data, error: err } = await supabase.auth.mfa.listFactors();
      if (err || !data) throw err ?? new Error("No factors response");
      const verified = data.totp.filter((f) => f.status === "verified");
      setFactors(verified.map((f) => ({ id: f.id, friendly_name: f.friendly_name })));
      setFactorId(verified[0]?.id ?? "");
      setEnrollment(null);
      setMode(verified.length ? "verify" : "enroll");
    } catch {
      setError("No pudimos consultar la verificación en dos pasos. Reintentá.");
      setMode("error");
    }
  }, [supabase]);

  useEffect(() => {
    void load();
  }, [load, userId]);

  async function startEnrollment() {
    setBusy(true);
    setError(null);
    try {
      const listed = await supabase.auth.mfa.listFactors();
      if (listed.error || !listed.data) throw listed.error ?? new Error("No factors response");
      if (listed.data.totp.some((f) => f.status === "verified")) {
        await load();
        return;
      }
      // Remove only abandoned, unverified enrollments.
      for (const factor of listed.data.all) {
        if (factor.factor_type === "totp" && factor.status === "unverified") {
          const removed = await supabase.auth.mfa.unenroll({ factorId: factor.id });
          if (removed.error) throw removed.error;
        }
      }
      const { data, error: err } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: `Autenticador ${Date.now()}`,
      });
      if (err || !data) throw err ?? new Error("No enrollment response");
      setEnrollment({ factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
      setFactorId(data.id);
      setCode("");
    } catch {
      setError("No pudimos iniciar la configuración. Reintentá o contactá al administrador.");
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!factorId || !/^\d{6}$/.test(code)) {
      setError("Escribí el código de 6 dígitos de tu aplicación.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { data, error: err } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
      if (err || !data || !hasAal2(data.access_token, userId)) {
        setCode("");
        setError("El código no es válido o venció. Probá con un código nuevo.");
        return;
      }
      setEnrollment(null);
      setCode("");
      onVerified();
    } catch {
      setError("No pudimos verificar el código. Reintentá.");
    } finally {
      setBusy(false);
    }
  }

  const showCode = mode === "verify" || (mode === "enroll" && enrollment !== null);
  const errorBox = error && (
    <p role="alert" className="mt-4 border border-red-400/35 bg-red-500/10 px-3.5 py-2.5 text-[14px] leading-snug text-red-100">
      {error}
    </p>
  );

  return (
    <StaffChrome>
      <Card className="w-full max-w-[24rem] p-6 sm:p-7">
        <h1 className="font-display text-[1.85rem] uppercase leading-none tracking-[-0.03em] text-white">
          Verificación en dos pasos
        </h1>
        <p className="mt-2.5 text-[14px] leading-relaxed text-white/65">
          {mode === "enroll"
            ? "Las cuentas de administración requieren una aplicación de autenticación, como Google Authenticator, Microsoft Authenticator o 1Password."
            : "Ingresá el código de tu aplicación de autenticación para continuar."}
        </p>

        {mode === "loading" && (
          <p role="status" className="mt-5 flex items-center gap-2 text-[14px] text-white/65">
            <Spinner />
            Consultando tu configuración…
          </p>
        )}

        {!showCode && errorBox}

        {mode === "enroll" && !enrollment && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void startEnrollment()}
            className={`mt-6 ${primary}`}
          >
            {busy && <Spinner />}
            {busy ? "Preparando…" : "Configurar autenticador"}
          </button>
        )}

        {enrollment && (
          <div className="mt-5 space-y-3">
            <p className="text-[13px] font-medium text-white/80">Escaneá este código QR con tu aplicación.</p>
            <div className="flex justify-center border border-white/10 bg-white/[0.03] p-4">
              <img
                src={enrollment.qr}
                alt="Código QR para configurar el autenticador"
                className="h-40 w-40 bg-white p-2"
              />
            </div>
            <p className="text-[13px] text-white/65">
              O ingresá esta clave manualmente:
              <code className="mt-1.5 block select-all break-all border border-white/10 bg-black/40 px-3 py-2.5 font-mono text-[13px] tracking-wider text-white">{enrollment.secret}</code>
            </p>
          </div>
        )}

        {showCode && (
          <form className="mt-5" onSubmit={(e) => void verify(e)}>
            <div className="space-y-4">
              {factors.length > 1 && (
                <div>
                  <label htmlFor={`${inputId}-factor`} className="text-[13px] font-medium text-white/80">
                    Autenticador
                  </label>
                  <MenuSelect
                    id={`${inputId}-factor`}
                    className="mt-2"
                    label="Autenticador"
                    value={factorId}
                    onChange={setFactorId}
                    buttonClassName={`${gateField} text-[16px] hover:border-white/30`}
                    options={factors.map((f, i) => ({ value: f.id, label: factorLabel(f.friendly_name, i) }))}
                  />
                </div>
              )}
              <div>
                <label htmlFor={inputId} className="text-[13px] font-medium text-white/80">
                  Código de verificación
                </label>
                <input
                  id={inputId}
                  name="totp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  placeholder="000000"
                  value={code}
                  disabled={busy}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  className={`mt-2 block text-center text-[20px] tabular-nums tracking-[0.3em] placeholder:text-white/25 ${gateField}`}
                />
              </div>
            </div>
            {errorBox}
            <button
              type="submit"
              disabled={busy || code.length !== 6}
              className={`mt-4 ${primary}`}
            >
              {busy && <Spinner />}
              {busy ? "Verificando…" : "Verificar"}
            </button>
          </form>
        )}

        {mode === "error" && (
          <button type="button" className={`mt-4 ${primary}`} onClick={() => void load()}>
            Reintentar
          </button>
        )}

        {mode === "verify" && (
          <p className="mt-5 text-[13px] leading-relaxed text-white/55">
            Si perdiste el acceso a tu aplicación, pedí a otro administrador que restablezca tu segundo factor.
          </p>
        )}

        <div className="-ml-2 mt-3">
          <button type="button" className={secondary} disabled={busy} onClick={() => void onLogout()}>
            <CariIcon name="logout" size={15} />
            Cerrar sesión
          </button>
        </div>
      </Card>
    </StaffChrome>
  );
}
