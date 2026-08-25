import { useCallback, useEffect, useState } from "react";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import {
  createBrowserClient,
  getStaffRole,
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
import { Card, PillButton, ScriptLogo, Spinner, inputClass, labelClass } from "../gm/ui";

export type StaffSession = {
  supabase: SupabaseClient<Database>;
  user: User;
  role: StaffRole;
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
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authMsg, setAuthMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    const sync = async (next: User | null) => {
      setUser(next);
      setRole(next ? await getStaffRole(supabase, next.id) : "viewer");
    };
    supabase.auth.getSession().then(async ({ data }) => {
      await sync(data.session?.user ?? null);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      void sync(session?.user ?? null);
    });
    return () => sub.subscription.unsubscribe();
  }, [supabase]);

  const logout = useCallback(async () => {
    await supabase?.auth.signOut();
    setRole("viewer");
  }, [supabase]);

  async function login(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setSubmitting(true);
    setAuthMsg(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setAuthMsg(error.message);
    setSubmitting(false);
  }

  if (!configured || !supabase) {
    return (
      <Shell title="Configurar Supabase">
        <p className="max-w-md text-[15px] leading-relaxed text-[var(--color-muted)]">
          Faltan <code className="text-[var(--color-orange)]">PUBLIC_SUPABASE_URL</code> y{" "}
          <code className="text-[var(--color-orange)]">PUBLIC_SUPABASE_ANON_KEY</code> en el entorno.
        </p>
      </Shell>
    );
  }

  if (loading) {
    return (
      <Shell title="Cargando">
        <Spinner className="h-5 w-5" />
      </Shell>
    );
  }

  if (!user) {
    return (
      <div className="relative flex min-h-svh flex-1 flex-col items-center justify-center overflow-hidden px-5 py-12">
        <div
          className="pointer-events-none absolute -top-40 left-1/2 h-96 w-96 -translate-x-1/2 rounded-full opacity-25 blur-3xl"
          style={{ background: "radial-gradient(circle, var(--color-orange), transparent 70%)" }}
        />
        <div className="relative w-full max-w-[24rem] text-center">
          <ScriptLogo size="text-4xl" />
          <p className="mt-3 text-[12px] font-semibold uppercase tracking-[0.24em] text-[var(--color-muted)]">
            {ROUTE_LABELS[route]}
          </p>
          <h1 className="font-display mt-4 text-[clamp(2rem,6vw,2.75rem)] uppercase leading-[0.95] text-white">
            Entrar
          </h1>

          <Card className="mt-8 p-6 text-left sm:p-7">
            <form className="space-y-5" onSubmit={login}>
              <label className="block">
                <span className={labelClass}>Email</span>
                <input
                  type="email"
                  required
                  autoComplete="username"
                  placeholder="tu@email.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={`${inputClass} mt-2`}
                />
              </label>
              <label className="block">
                <span className={labelClass}>Password</span>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={`${inputClass} mt-2`}
                />
              </label>
              <button
                type="submit"
                disabled={submitting}
                className="flex min-h-12 w-full items-center justify-center bg-[var(--color-orange)] px-5 text-[15px] font-semibold text-black transition duration-[var(--duration-fast)] hover:bg-[var(--color-orange-soft)] disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
              >
                {submitting ? "Entrando…" : "Continuar"}
              </button>
            </form>
            {authMsg && (
              <p
                className="mt-5 border border-[var(--color-orange)]/30 bg-[var(--color-orange)]/10 px-4 py-2.5 text-center text-sm text-[var(--color-orange-soft)]"
                role="status"
              >
                {authMsg}
              </p>
            )}
          </Card>
        </div>
      </div>
    );
  }

  if (!canAccessRoute(role, route)) {
    const home = homeRouteForRole(role);
    return (
      <Shell title="Sin acceso">
        <p className="max-w-sm text-[15px] leading-relaxed text-[var(--color-muted)]">
          Tu cuenta (<span className="text-white/80">{user.email}</span>) tiene el rol{" "}
          <span className="text-white/80">{ROLE_LABELS[role]}</span>, que no abre{" "}
          {ROUTE_LABELS[route].toLowerCase()}.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          {home && (
            <a
              href={home}
              className="inline-flex min-h-11 items-center bg-[var(--color-orange)] px-5 text-[15px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)]"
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
      </Shell>
    );
  }

  return <>{children({ supabase, user, role, logout })}</>;
}

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-svh flex-1 flex-col items-center justify-center px-5 text-center text-white">
      <ScriptLogo size="text-4xl" />
      <h1 className="font-display mt-5 text-3xl uppercase leading-none">{title}</h1>
      <div className="mt-4 flex flex-col items-center">{children}</div>
    </div>
  );
}
