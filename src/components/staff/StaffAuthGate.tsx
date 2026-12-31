import { useCallback, useEffect, useRef, useState } from "react";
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
import { PillButton } from "../gm/ui";
import { StaffShellSkeleton } from "../ui/Skeletons";
import { StaffChrome, StaffSignIn } from "./StaffSignIn";
import { StaffMfa } from "./StaffMfa";
import { hasAal2 } from "../../lib/mfa";
import { mensajeModuloInactivo, moduloDeRutaStaff } from "../../lib/modulos";
import { cargarModulos, useModulos } from "../../lib/useModulos";

export type StaffSession = {
  supabase: SupabaseClient<Database>;
  user: User;
  role: StaffRole;
  displayName: string | null;
  logout: () => Promise<void>;
};

type AuthState = {
  status: "loading" | "signed_out" | "mfa" | "ready";
  user: User | null;
  role: StaffRole;
  displayName: string | null;
};

/**
 * Login + role check shared by every staff screen.
 * - Resolves session + `profiles.role` atomically before transitioning state (no "Sin acceso" flash).
 * - Automatically redirects authenticated staff to their own `homeRouteForRole(role)` when they open
 *   a route belonging to another role.
 * - Children are only invoked once the user is verified for `route`.
 */
export function StaffAuthGate({
  route,
  allowMagicLink = false,
  children,
}: {
  route: StaffRoute;
  allowMagicLink?: boolean;
  children: (session: StaffSession) => React.ReactNode;
}) {
  const { configured } = getSupabaseEnv();
  const [supabase] = useState(() => createBrowserClient());
  const [auth, setAuth] = useState<AuthState>({
    status: "loading",
    user: null,
    role: "viewer",
    displayName: null,
  });
  const [authMsg, setAuthMsg] = useState<string | null>(null);
  const [authInfo, setAuthInfo] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const seqRef = useRef(0);
  const modulos = useModulos();

  useEffect(() => {
    if (!supabase) {
      setAuth({ status: "signed_out", user: null, role: "viewer", displayName: null });
      return;
    }

    let alive = true;
    const sync = async (next: User | null) => {
      const seq = ++seqRef.current;
      if (!next) {
        if (alive && seq === seqRef.current) {
          setAuth({ status: "signed_out", user: null, role: "viewer", displayName: null });
        }
        return;
      }
      // Keep loading state while resolving the profile so UI never flashes "Sin acceso".
      setAuth((prev) =>
        prev.user?.id === next.id && (prev.status === "ready" || prev.status === "mfa")
          ? prev
          : { ...prev, status: "loading" },
      );
      const [profile] = await Promise.all([getStaffProfile(supabase, next.id), cargarModulos(supabase)]);
      if (!alive || seq !== seqRef.current) return;
      let mfaRequired = false;
      if (profile.role === "gm") {
        try {
          const { data, error } = await supabase.auth.getSession();
          mfaRequired = Boolean(error) || !hasAal2(data.session?.access_token, next.id);
        } catch {
          mfaRequired = true;
        }
      }
      if (!alive || seq !== seqRef.current) return;
      setAuth({
        status: mfaRequired ? "mfa" : "ready",
        user: next,
        role: profile.role,
        displayName: profile.displayName,
      });
    };

    supabase.auth.getSession().then(({ data }) => {
      void sync(data.session?.user ?? null);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "INITIAL_SESSION") return;
      // Avoid calling Supabase Auth while its state-change callback holds the lock.
      setTimeout(() => {
        if (alive) void sync(session?.user ?? null);
      }, 0);
    });

    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, [supabase]);

  const home = auth.status === "ready" ? homeRouteForRole(auth.role) : null;
  const shouldRedirect =
    auth.status === "ready" &&
    auth.user !== null &&
    !canAccessRoute(auth.role, route) &&
    home !== null &&
    home !== route;

  useEffect(() => {
    if (!shouldRedirect || !home) return;
    window.location.replace(home);
  }, [shouldRedirect, home]);

  const logout = useCallback(async () => {
    await supabase?.auth.signOut();
    setAuth({ status: "signed_out", user: null, role: "viewer", displayName: null });
  }, [supabase]);

  async function login(email: string, password: string): Promise<boolean> {
    if (!supabase) return false;
    setSubmitting(true);
    setAuthMsg(null);
    setAuthInfo(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setSubmitting(false);
    if (error) {
      setAuthMsg(staffAuthMessage(error));
      return false;
    }
    return true;
  }

  async function magicLink(email: string) {
    if (!supabase) return;
    const clean = email.trim();
    if (!clean) {
      setAuthMsg("Escribí tu correo para enviarte el enlace.");
      return;
    }
    setSubmitting(true);
    setAuthMsg(null);
    setAuthInfo(null);
    const { error } = await supabase.auth.signInWithOtp({
      email: clean,
      options: {
        emailRedirectTo: `${window.location.origin}${route}`,
        shouldCreateUser: false,
      },
    });
    setSubmitting(false);
    if (error) {
      setAuthMsg(staffAuthMessage(error));
    } else {
      setAuthInfo("Si el correo está autorizado, te llegará un enlace de acceso.");
    }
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

  if (auth.status === "loading") {
    return <StaffShellSkeleton route={route} />;
  }

  if (!auth.user) {
    return (
      <StaffSignIn
        heading={route === "/gm" ? "Entrar al panel" : "Entrar"}
        hint="Cuenta de personal. Una vez adentro, el sistema te lleva automáticamente a tu pantalla."
        submitting={submitting}
        error={authMsg}
        info={authInfo}
        onSubmit={login}
        extra={
          allowMagicLink
            ? (mail) => (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void magicLink(mail)}
                  className="min-h-11 px-2 text-[14px] font-medium text-white/55 transition hover:text-white disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                >
                  Enviar enlace al correo
                </button>
              )
            : undefined
        }
      />
    );
  }

  if (auth.status === "mfa") {
    return (
      <StaffMfa
        key={auth.user.id}
        supabase={supabase}
        userId={auth.user.id}
        onLogout={logout}
        onVerified={() => {
          const user = auth.user;
          if (!user) return;
          void supabase.auth.getSession().then(({ data, error }) => {
            if (!error && hasAal2(data.session?.access_token, user.id)) {
              setAuth((prev) =>
                prev.user?.id === user.id ? { ...prev, status: "ready" } : prev,
              );
            }
          });
        }}
      />
    );
  }

  if (shouldRedirect && home) {
    return (
      <StaffShellSkeleton
        route={home}
        message={`Llevándote a ${ROUTE_LABELS[home].toLowerCase()}…`}
      />
    );
  }

  if (!canAccessRoute(auth.role, route)) {
    return (
      <StaffChrome>
        <div className="w-full max-w-[24rem]">
          <h1 className="font-display text-[1.85rem] uppercase leading-none tracking-[-0.03em]">
            Sin acceso
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-white/55">
            Tu cuenta (<span className="text-white/85">{auth.user.email}</span>) tiene el rol{" "}
            <span className="text-white/85">{ROLE_LABELS[auth.role]}</span>, sin acceso al sistema.
            Pedile a un administrador que active tu rol en el panel de equipo.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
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

  const modulo = moduloDeRutaStaff(route);
  if (modulo && !modulos[modulo]) {
    return (
      <StaffChrome>
        <div className="w-full max-w-[24rem]">
          <h1 className="font-display text-[1.85rem] uppercase leading-none tracking-[-0.03em]">
            Módulo desactivado
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-white/55">
            {mensajeModuloInactivo(modulo)}{" "}
            {auth.role === "gm" ? "Podés activarlo desde Módulos." : "Consultá con un administrador."}
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            {auth.role === "gm" && (
              <a href="/gm?tab=modulos" className="inline-flex min-h-11 items-center bg-[var(--color-orange)] px-5 text-[14px] font-semibold text-black">
                Ir a Módulos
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

  return (
    <>
      {children({
        supabase,
        user: auth.user,
        role: auth.role,
        displayName: auth.displayName,
        logout,
      })}
    </>
  );
}
