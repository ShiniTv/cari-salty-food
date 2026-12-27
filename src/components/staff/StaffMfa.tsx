import { useCallback, useEffect, useId, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { hasAal2 } from "../../lib/mfa";
import { Card } from "../gm/ui";
import { StaffChrome } from "./StaffSignIn";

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

  async function verify(e: React.FormEvent) {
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
  const secondary =
    "min-h-11 border border-white/15 px-4 text-[14px] text-white hover:bg-white/10 disabled:opacity-50 rounded-[var(--radius-cta)]";

  return (
    <StaffChrome>
      <Card className="w-full max-w-[24rem] p-6 sm:p-7">
        <h1 className="font-display text-[1.85rem] uppercase leading-none tracking-[-0.03em] text-white">
          Verificación en dos pasos
        </h1>
        <p className="mt-3 text-[14px] leading-relaxed text-white/65">
          {mode === "enroll"
            ? "Las cuentas de administración requieren una aplicación de autenticación, como Google Authenticator, Microsoft Authenticator o 1Password."
            : "Ingresá el código de tu aplicación de autenticación para continuar."}
        </p>

        {mode === "loading" && (
          <p role="status" className="mt-5 text-[14px] text-white/65">
            Consultando tu configuración…
          </p>
        )}

        {mode === "enroll" && !enrollment && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void startEnrollment()}
            className="mt-6 min-h-12 w-full rounded-[var(--radius-cta)] bg-[var(--color-orange)] px-5 font-semibold text-black disabled:opacity-50"
          >
            {busy ? "Preparando…" : "Configurar autenticador"}
          </button>
        )}

        {enrollment && (
          <div className="mt-5 space-y-3">
            <p className="text-[14px] text-white/80">Escaneá este código QR con tu aplicación.</p>
            <img
              src={enrollment.qr}
              alt="Código QR para configurar el autenticador"
              className="mx-auto h-44 w-44 bg-white p-2"
            />
            <p className="text-[13px] text-white/65">
              O ingresá esta clave manualmente:
              <code className="mt-1 block select-all break-all text-[14px] text-white">{enrollment.secret}</code>
            </p>
          </div>
        )}

        {showCode && (
          <form className="mt-5 space-y-4" onSubmit={(e) => void verify(e)}>
            {factors.length > 1 && (
              <label className="block text-[13px] text-white/80">
                Autenticador
                <select
                  value={factorId}
                  onChange={(e) => setFactorId(e.target.value)}
                  className="mt-2 w-full border border-white/15 bg-black px-3 py-3 text-white"
                >
                  {factors.map((f, i) => (
                    <option key={f.id} value={f.id}>
                      {f.friendly_name || `Autenticador ${i + 1}`}
                    </option>
                  ))}
                </select>
              </label>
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
                value={code}
                disabled={busy}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                className="mt-2 w-full border border-white/15 bg-black/50 px-4 py-3.5 text-center text-[20px] tracking-[0.3em] text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-orange)]"
              />
            </div>
            <button
              type="submit"
              disabled={busy || code.length !== 6}
              className="min-h-12 w-full rounded-[var(--radius-cta)] bg-[var(--color-orange)] px-5 font-semibold text-black disabled:opacity-50"
            >
              {busy ? "Verificando…" : "Verificar"}
            </button>
          </form>
        )}

        {error && (
          <p role="alert" className="mt-4 border border-red-400/35 bg-red-500/10 px-3.5 py-2.5 text-[14px] text-red-100">
            {error}
          </p>
        )}

        {mode === "verify" && (
          <p className="mt-4 text-[13px] leading-relaxed text-white/55">
            Si perdiste el acceso a tu aplicación, pedí a otro administrador que restablezca tu segundo factor.
          </p>
        )}

        <div className="mt-6 flex flex-wrap gap-3">
          {mode === "error" && (
            <button type="button" className={secondary} onClick={() => void load()}>
              Reintentar
            </button>
          )}
          <button type="button" className={secondary} disabled={busy} onClick={() => void onLogout()}>
            Cerrar sesión
          </button>
        </div>
      </Card>
    </StaffChrome>
  );
}
