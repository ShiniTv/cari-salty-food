import { useEffect, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { createBrowserClient, getStaffProfile, getSupabaseEnv } from "../../lib/supabase/client";
import { ROLE_LABELS, ROUTE_LABELS, homeRouteForRole, type StaffRole, type StaffRoute } from "../../lib/roles";
import { staffAuthMessage } from "../../lib/staffSignIn";
import { PillButton } from "../gm/ui";
import { StaffShellSkeleton } from "../ui/Skeletons";
import { StaffChrome, StaffSignIn } from "./StaffSignIn";

type EntryState =
  | { kind: "loading" }
  | { kind: "signed_out" }
  | { kind: "redirecting"; target: StaffRoute }
  | { kind: "no_access"; email: string; role: StaffRole };

/**
 * Lightweight unified login & role dispatcher (`/staff`).
 * Never imports GM, POS, Salón, Cocina or Reparto bundles: once authenticated, it reads
 * `profiles.role` and immediately sends the user to their exact screen.
 */
export function StaffEntry() {
  const { configured } = getSupabaseEnv();
  const [supabase] = useState(() => createBrowserClient());
  const [state, setState] = useState<EntryState>({ kind: "loading" });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    if (!supabase) {
      setState({ kind: "signed_out" });
      return;
    }

    let alive = true;
    const sync = async (next: User | null) => {
      const seq = ++seqRef.current;
      if (!next) {
        if (alive && seq === seqRef.current) setState({ kind: "signed_out" });
        return;
      }
      setState({ kind: "loading" });
      const profile = await getStaffProfile(supabase, next.id);
      if (!alive || seq !== seqRef.current) return;
      const home = homeRouteForRole(profile.role);
      if (home) {
        setState({ kind: "redirecting", target: home });
        window.location.replace(home);
      } else {
        setState({ kind: "no_access", email: next.email ?? "", role: profile.role });
      }
    };

    supabase.auth.getSession().then(({ data }) => {
      void sync(data.session?.user ?? null);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "INITIAL_SESSION") return;
      void sync(session?.user ?? null);
    });

    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, [supabase]);

  async function login(email: string, password: string): Promise<boolean> {
    if (!supabase) return false;
    setSubmitting(true);
    setError(null);
    const { error: err } = await supabase.auth.signInWithPassword({ email, password });
    setSubmitting(false);
    if (err) {
      setError(staffAuthMessage(err));
      return false;
    }
    return true;
  }

  async function logout() {
    await supabase?.auth.signOut();
    setState({ kind: "signed_out" });
  }

  if (!configured || !supabase) {
    return (
      <StaffChrome>
        <div className="w-full max-w-[24rem]">
          <h1 className="font-display text-[1.85rem] uppercase leading-none tracking-[-0.03em]">
            Configurar Supabase
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-white/55">
            Faltan <code className="text-[var(--color-orange)]">PUBLIC_SUPABASE_URL</code> y{" "}
            <code className="text-[var(--color-orange)]">PUBLIC_SUPABASE_ANON_KEY</code> en el entorno.
          </p>
        </div>
      </StaffChrome>
    );
  }

  if (state.kind === "loading") {
    return <StaffShellSkeleton message="Verificando sesión…" />;
  }

  if (state.kind === "redirecting") {
    return (
      <StaffShellSkeleton
        route={state.target}
        message={`Abriendo ${ROUTE_LABELS[state.target].toLowerCase()}…`}
      />
    );
  }

  if (state.kind === "no_access") {
    return (
      <StaffChrome>
        <div className="w-full max-w-[24rem]">
          <h1 className="font-display text-[1.85rem] uppercase leading-none tracking-[-0.03em]">
            Sin acceso
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-white/55">
            Tu cuenta (<span className="text-white/85">{state.email}</span>) tiene el rol{" "}
            <span className="text-white/85">{ROLE_LABELS[state.role]}</span>. Pedile a un administrador
            que te asigne tu rol en el panel de equipo.
          </p>
          <div className="mt-8">
            <PillButton
              onClick={() => void logout()}
              className="min-h-11 border border-white/15 bg-white/[0.04] px-5 text-white hover:bg-white/10"
            >
              Cerrar sesión
            </PillButton>
          </div>
        </div>
      </StaffChrome>
    );
  }

  return (
    <StaffSignIn
      heading="Acceso de equipo"
      hint="Iniciá sesión y te llevamos directamente a tu pantalla (Caja, Salón, Cocina, Reparto o GM)."
      submitting={submitting}
      error={error}
      onSubmit={login}
    />
  );
}
