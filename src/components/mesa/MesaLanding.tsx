import { businessName } from "../../lib/installation";
import { useEffect, useState } from "react";
import { createBrowserClient, getStaffProfile } from "../../lib/supabase/client";
import { mesaSessionStore } from "../../lib/mesaSession";
import { canAccessRoute, homeRouteForRole, type StaffRole } from "../../lib/roles";
import { CariIcon } from "../ui/CariIcon";

/**
 * Resolves a table QR: staff with salon access go to `/salon?mesa=`, everyone else
 * binds the mesa session and continues to the public menu as a local order.
 */
export function MesaLanding({ token }: { token: string }) {
  const [error, setError] = useState("");
  const [label, setLabel] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function run() {
      try {
        const res = await fetch(`/api/mesas/${encodeURIComponent(token)}`);
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.ok || !data.mesa) {
          if (!cancelled) setError(data?.error || "Mesa no encontrada");
          return;
        }

        const mesa = data.mesa as {
          id: string;
          numero: number;
          label: string;
          token: string;
        };
        if (!cancelled) setLabel(mesa.label);

        const supabase = createBrowserClient();
        if (supabase) {
          const { data: sessionData } = await supabase.auth.getSession();
          const userId = sessionData.session?.user?.id;
          if (userId) {
            const profile = await getStaffProfile(supabase, userId);
            const role = profile.role as StaffRole;
            if (canAccessRoute(role, "/salon")) {
              window.location.replace(`/salon?mesa=${encodeURIComponent(mesa.id)}`);
              return;
            }
            // Other staff (cocina/repartidor): send them to their home, not customer flow.
            if (role !== "viewer") {
              const home = homeRouteForRole(role);
              if (home) {
                window.location.replace(home);
                return;
              }
            }
          }
        }

        mesaSessionStore.set({
          token: mesa.token,
          mesaId: mesa.id,
          label: mesa.label,
          numero: mesa.numero,
        });
        window.location.replace("/menu?mesa=1");
      } catch {
        if (!cancelled) setError("No se pudo abrir la mesa. Revisá tu conexión.");
      }
    }

    void run();
    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <div className="mx-auto flex min-h-[50vh] w-[var(--container)] max-w-md flex-col items-center justify-center py-16 text-center">
      <p className="font-script text-2xl leading-none text-[var(--color-orange)]">{businessName("cari")}</p>
      {error ? (
        <>
          <p className="mt-6 font-display text-2xl uppercase text-white">Mesa no disponible</p>
          <p className="mt-3 text-[15px] text-white/55">{error}</p>
          <a
            href="/menu"
            className="mt-8 inline-flex min-h-11 items-center justify-center rounded-[var(--radius-cta)] bg-[var(--color-orange)] px-6 text-[14px] font-semibold text-black"
          >
            Ir al menú
          </a>
        </>
      ) : (
        <>
          <p className="mt-6 font-display text-2xl uppercase text-white">
            {label ? `Mesa ${label}` : "Abriendo mesa…"}
          </p>
          <p className="mt-3 flex items-center gap-2 text-[14px] text-white/50">
            <CariIcon name="clock" size={14} />
            Un momento
          </p>
        </>
      )}
    </div>
  );
}
