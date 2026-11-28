import { useCallback, useEffect, useState } from "react";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import {
  createBrowserClient,
  getStaffProfile,
  getSupabaseEnv,
  type Database,
} from "../../lib/supabase/client";
import {
  ROLE_LABELS,
  ROUTE_LABELS,
  canAccessRoute,
  homeRouteForRole,
  type StaffRole,
  type StaffRoute,
} from "../../lib/roles";
import { staffAuthMessage } from "../../lib/staffSignIn";
import { PillButton, Spinner } from "../gm/ui";
import { StaffChrome, StaffSignIn } from "./StaffSignIn";

export type StaffSession = {
  supabase: SupabaseClient<Database>;
  user: User;
  role: StaffRole;
  displayName: string | null;
  logout: () => Promise<void>;
};

/**
 * Login + role check shared by every staff screen. The UI gate is a convenience:
 * the real boundary is RLS, so a wrong role gets nothing from the database either.
 */
export function StaffAuthGate({
  route,
  children,
}: {
  route: StaffRoute;
  children: (session: StaffSession) => React.ReactNode;
}) {
  const { configured } = getSupabaseEnv();
  const [supabase] = useState(() => createBrowserClient());
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<StaffRole>("viewer");
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [authMsg, setAuthMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    const sync = async (next: User | null) => {
      setUser(next);
      if (!next) {
        setRole("viewer");
        setDisplayName(null);
        return;
      }
      const profile = await getStaffProfile(supabase, next.id);
      setRole(profile.role);
      setDisplayName(profile.displayName);
    };
    supabase.auth.getSession().then(async ({ data }) => {
      await sync(data.session?.user ?? null);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "INITIAL_SESSION") return;
      void sync(session?.user ?? null);
    });
    return () => sub.subscription.unsubscribe();
  }, [supabase]);

  const logout = useCallback(async () => {
    await supabase?.auth.signOut();
    setRole("viewer");
  }, [supabase]);

  async function login(email: string, password: string): Promise<boolean> {
    if (!supabase) return false;
    setSubmitting(true);
    setAuthMsg(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setSubmitting(false);
    if (error) {
      setAuthMsg(staffAuthMessage(error));
      return false;
    }
    return true;
  }

  if (!configured || !supabase) {
    return (
      <StaffChrome>
        <div className="w-full max-w-[24rem]">
          <h1 className="font-display text-[1.85rem] uppercase leading-none tracking-[-0.03em]">
            Configurar Supabase
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-white/50">
            Faltan <code className="text-[var(--color-orange)]">PUBLIC_SUPABASE_URL</code> y{" "}
            <code className="text-[var(--color-orange)]">PUBLIC_SUPABASE_ANON_KEY</code> en el entorno.
          </p>
        </div>
      </StaffChrome>
    );
  }

  if (loading) {
    return (
      <StaffChrome>
        <Spinner className="h-5 w-5" />
        <span className="sr-only">Cargando</span>
      </StaffChrome>
    );
  }

  if (!user) {
    return (
      <StaffSignIn
        heading="Entrar"
        hint="Cuenta de personal. Una vez adentro, el sistema te lleva a tu pantalla."
        submitting={submitting}
        error={authMsg}
        onSubmit={login}
      />
    );
  }

  if (!canAccessRoute(role, route)) {
    const home = homeRouteForRole(role);
    return (
      <StaffChrome>
        <div className="w-full max-w-[24rem]">
          <h1 className="font-display text-[1.85rem] uppercase leading-none tracking-[-0.03em]">
            Sin acceso
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-white/50">
            Tu cuenta (<span className="text-white/80">{user.email}</span>) tiene el rol{" "}
            <span className="text-white/80">{ROLE_LABELS[role]}</span>, que no abre{" "}
            {ROUTE_LABELS[route].toLowerCase()}.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            {home && (
              <a
                href={home}
                className="inline-flex min-h-11 items-center rounded-[var(--radius-cta)] bg-[var(--color-orange)] px-5 text-[15px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)]"
              >
                Ir a {ROUTE_LABELS[home].toLowerCase()}
              </a>
            )}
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

  return <>{children({ supabase, user, role, displayName, logout })}</>;
}
