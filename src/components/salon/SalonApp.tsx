import { useCallback, useEffect, useMemo, useState } from "react";
import { isCuentaAbierta } from "../../lib/pos";
import {
  MESA_STATUS_LABELS,
  formatMesaLabel,
  mesaStatusFromEstados,
  type MesaRow,
  type MesaStatus,
} from "../../lib/mesas";
import {
  ROLE_LABELS,
  ROUTE_LABELS,
  canSetEstado,
  routesForRole,
} from "../../lib/roles";
import { ESTADO_LABELS } from "../../lib/orders";
import { Spinner } from "../gm/ui";
import { StaffAuthGate, type StaffSession } from "../staff/StaffAuthGate";
import {
  CariIcon,
  StaffHeader,
  StaffIconButton,
  type StaffNavEntry,
} from "../staff/StaffHeader";
import {
  minutesAgo,
  pedidoLines,
  usd,
  type CatalogSnapshot,
  type PosPedidoRow,
} from "../pos/types";
import { SalonOrderComposer } from "./SalonOrderComposer";

const POLL_MS = 20_000;

/* El mesero no necesita datos de cobro ni comprobantes: se piden solo las columnas del salón. */
const SALON_PEDIDO_COLUMNS =
  "id, codigo, items_json, total_estimado, subtotal, descuento, costo_envio, total_bs, nombre_cliente, notas, tipo, mesa, mesa_id, canal, estado, created_at";

const SCREEN_HINTS: Partial<Record<string, string>> = {
  "/gm": "Menú, precios, ventas y equipo",
  "/pos": "Caja, web y cobros",
  "/cocina": "Tablero de preparación",
};

const STATUS_CARD_STYLES: Record<MesaStatus, string> = {
  libre: "border-white/10 bg-white/[0.02] hover:border-white/25",
  cocina: "border-[var(--color-orange)]/45 bg-[var(--color-orange)]/[0.08] hover:border-[var(--color-orange)]/75",
  listo: "border-emerald-400/70 bg-emerald-500/[0.12] hover:border-emerald-300",
  servido: "border-sky-400/40 bg-sky-500/[0.08] hover:border-sky-300/70",
};

const STATUS_BADGE_STYLES: Record<MesaStatus, string> = {
  libre: "text-white/45",
  cocina: "text-[var(--color-orange)]",
  listo: "text-emerald-300 font-semibold",
  servido: "text-sky-300",
};

export function SalonApp() {
  return <StaffAuthGate route="/salon">{(session) => <SalonDesk session={session} />}</StaffAuthGate>;
}

function SalonDesk({ session }: { session: StaffSession }) {
  const { supabase, user, role, displayName, logout } = session;
  const [mesas, setMesas] = useState<MesaRow[]>([]);
  const [pedidos, setPedidos] = useState<PosPedidoRow[]>([]);
  const [catalog, setCatalog] = useState<CatalogSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedMesaId, setSelectedMesaId] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!flash) return;
    const id = window.setTimeout(() => setFlash(null), 4000);
    return () => window.clearTimeout(id);
  }, [flash]);

  /* ---- Catalog ---- */
  useEffect(() => {
    let alive = true;
    fetch("/api/catalog")
      .then((r) => r.json())
      .then((data) => {
        if (!alive) return;
        setCatalog({
          items: Array.isArray(data?.items) ? data.items : [],
          descuento_pct: Number(data?.descuento_pct ?? 0),
          zonas: Array.isArray(data?.zonas) ? data.zonas : [],
        });
      })
      .catch(() => {
        if (alive) setError("No pudimos cargar el menú.");
      });
    return () => {
      alive = false;
    };
  }, []);

  /* ---- Mesas + pedidos ---- */
  const loadData = useCallback(async () => {
    const since = new Date(Date.now() - 18 * 60 * 60 * 1000).toISOString();
    const [mesasRes, pedidosRes] = await Promise.all([
      supabase
        .from("mesas")
        .select("*")
        .eq("activa", true)
        .order("sort_order", { ascending: true })
        .order("numero", { ascending: true }),
      supabase
        .from("pedidos")
        .select(SALON_PEDIDO_COLUMNS)
        .eq("tipo", "local")
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(200),
    ]);

    if (mesasRes.error) {
      setError(mesasRes.error.message);
    } else {
      setMesas((mesasRes.data ?? []) as MesaRow[]);
    }

    if (pedidosRes.error) {
      setError(pedidosRes.error.message);
    } else {
      setPedidos((pedidosRes.data ?? []) as PosPedidoRow[]);
    }
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    void loadData();
    const poll = window.setInterval(() => void loadData(), POLL_MS);
    const channel = supabase
      .channel("salon-pedidos-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "pedidos" }, () => {
        void loadData();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "mesas" }, () => {
        void loadData();
      })
      .subscribe();
    return () => {
      window.clearInterval(poll);
      void supabase.removeChannel(channel);
    };
  }, [loadData, supabase]);

  /* ---- Open orders grouped by mesa_id ---- */
  const openByMesa = useMemo(() => {
    const map = new Map<string, PosPedidoRow[]>();
    for (const p of pedidos) {
      if (!p.mesa_id) continue;
      if (!isCuentaAbierta(p.estado, p.canal)) continue;
      const list = map.get(p.mesa_id) ?? [];
      list.push(p);
      map.set(p.mesa_id, list);
    }
    return map;
  }, [pedidos]);

  const mesasByZona = useMemo(() => {
    const groups = new Map<string, MesaRow[]>();
    for (const m of mesas) {
      const z = m.zona || "salon";
      const list = groups.get(z) ?? [];
      list.push(m);
      groups.set(z, list);
    }
    return Array.from(groups.entries());
  }, [mesas]);

  const readyCount = useMemo(
    () => pedidos.filter((p) => p.mesa_id && p.estado === "listo").length,
    [pedidos],
  );

  const selectedMesa = useMemo(
    () => mesas.find((m) => m.id === selectedMesaId) ?? null,
    [mesas, selectedMesaId],
  );
  const selectedOrders = selectedMesa ? openByMesa.get(selectedMesa.id) ?? [] : [];

  async function markEntregado(pedido: PosPedidoRow) {
    if (!canSetEstado(role, pedido.estado, "entregado")) return;
    setBusyId(pedido.id);
    setError(null);
    const { error: err } = await supabase
      .from("pedidos")
      .update({ estado: "entregado" })
      .eq("id", pedido.id);
    setBusyId(null);
    if (err) {
      setError(err.message);
      return;
    }
    setFlash(`Pedido ${pedido.codigo} marcado como entregado`);
    await loadData();
  }

  const otherRoutes = routesForRole(role).filter((r) => r !== "/salon");
  const navEntries: StaffNavEntry[] = otherRoutes.length
    ? [
        {
          kind: "group",
          id: "pantallas",
          label: "Pantallas",
          items: otherRoutes.map((r) => ({
            id: r,
            label: ROUTE_LABELS[r],
            href: r,
            description: SCREEN_HINTS[r],
          })),
        },
      ]
    : [];

  function openMesa(mesa: MesaRow) {
    setSelectedMesaId(mesa.id);
    const open = openByMesa.get(mesa.id) ?? [];
    setComposing(open.length === 0);
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-[#0b0b0c] text-white">
      <StaffHeader
        eyebrow="Salón"
        nav={navEntries}
        activeId=""
        onSelect={() => {}}
        user={{ email: user.email ?? "", name: displayName, roleLabel: ROLE_LABELS[role] }}
        actions={
          <div className="flex items-center gap-2">
            {readyCount > 0 && (
              <span className="border border-emerald-400/50 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
                {readyCount} {readyCount === 1 ? "listo" : "listos"}
              </span>
            )}
            <StaffIconButton label="Salir" onClick={() => void logout()}>
              <CariIcon name="logout" size={17} />
            </StaffIconButton>
          </div>
        }
      />

      <h1 className="sr-only">Salón · Mesas</h1>

      {flash && (
        <div
          role="status"
          className="border-b border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-[12px] text-emerald-200"
        >
          {flash}
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="border-b border-red-500/30 bg-red-500/10 px-4 py-2 text-[12px] text-red-200"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex flex-1 items-center justify-center">
          <Spinner />
        </div>
      ) : selectedMesa && composing && catalog ? (
        <SalonOrderComposer
          supabase={supabase}
          mesa={selectedMesa}
          catalog={catalog}
          onCancel={() => {
            if (selectedOrders.length > 0) {
              setComposing(false);
            } else {
              setSelectedMesaId(null);
              setComposing(false);
            }
          }}
          onCreated={(codigo) => {
            setFlash(`Ronda ${codigo} enviada a cocina · Mesa ${formatMesaLabel(selectedMesa)}`);
            setComposing(false);
            void loadData();
          }}
        />
      ) : selectedMesa ? (
        /* ---- Table detail (open rounds) ---- */
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setSelectedMesaId(null);
                  setComposing(false);
                }}
                className="border border-white/15 px-3 py-1.5 text-[12px] font-medium text-white/80 hover:border-white/30 hover:text-white"
              >
                ← Mesas
              </button>
              <div>
                <p className="text-[11px] uppercase tracking-[0.14em] text-white/45">
                  {selectedMesa.zona}
                </p>
                <h2 className="text-[17px] font-semibold text-white">
                  Mesa {formatMesaLabel(selectedMesa)}
                </h2>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setComposing(true)}
              className="bg-[var(--color-orange)] px-3.5 py-2 text-[12px] font-semibold uppercase tracking-[0.08em] text-black hover:brightness-110"
            >
              + Nueva ronda
            </button>
          </div>

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
            {selectedOrders.length === 0 ? (
              <div className="border border-white/10 bg-white/[0.02] p-6 text-center">
                <p className="text-[14px] text-white/70">Esta mesa está libre.</p>
                <button
                  type="button"
                  onClick={() => setComposing(true)}
                  className="mt-3 bg-[var(--color-orange)] px-4 py-2 text-[12px] font-semibold uppercase tracking-[0.08em] text-black"
                >
                  Tomar pedido
                </button>
              </div>
            ) : (
              selectedOrders.map((p) => {
                const items = pedidoLines(p);
                const mins = minutesAgo(p.created_at, now);
                const isReady = p.estado === "listo";
                return (
                  <div
                    key={p.id}
                    className={`border p-4 ${
                      isReady
                        ? "border-emerald-400/60 bg-emerald-500/[0.08]"
                        : "border-white/10 bg-white/[0.02]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[13px] font-semibold text-white">
                          {p.codigo}
                        </span>
                        <span className="text-[11px] text-white/45">hace {mins} min</span>
                      </div>
                      <span
                        className={`text-[11px] font-semibold uppercase tracking-[0.1em] ${
                          isReady
                            ? "text-emerald-300"
                            : p.estado === "en_preparacion"
                              ? "text-[var(--color-orange)]"
                              : "text-sky-300"
                        }`}
                      >
                        {ESTADO_LABELS[p.estado] ?? p.estado}
                      </span>
                    </div>

                    <ul className="mt-3 space-y-1 text-[13px] text-white/85">
                      {items.map((line, idx) => (
                        <li key={`${line.id}-${idx}`} className="flex justify-between gap-2">
                          <span>
                            <strong className="text-white">{line.qty}×</strong> {line.title}
                            {line.notes && (
                              <span className="block text-[11px] text-white/50">{line.notes}</span>
                            )}
                          </span>
                          <span className="text-white/55">{usd(line.price * line.qty)}</span>
                        </li>
                      ))}
                    </ul>

                    {p.notas && (
                      <p className="mt-2 border-t border-white/10 pt-2 text-[12px] text-white/60">
                        Nota: {p.notas}
                      </p>
                    )}

                    <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3">
                      <span className="text-[13px] font-semibold text-white">
                        {usd(p.total_estimado)}
                      </span>
                      {isReady && canSetEstado(role, p.estado, "entregado") && (
                        <button
                          type="button"
                          disabled={busyId === p.id}
                          onClick={() => void markEntregado(p)}
                          className="bg-emerald-400 px-3.5 py-2 text-[12px] font-semibold uppercase tracking-[0.08em] text-black hover:brightness-110 disabled:opacity-50"
                        >
                          {busyId === p.id ? "Guardando..." : "Marcar entregado"}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="border-t border-white/10 bg-black/50 px-4 py-2.5 text-[12px] text-white/50">
            El cobro de la cuenta se realiza en caja / recepción.
          </div>
        </div>
      ) : (
        /* ---- Floor plan ---- */
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-4">
          {mesas.length === 0 ? (
            <div className="border border-white/10 bg-white/[0.02] p-6 text-center text-[13px] text-white/60">
              No hay mesas activas configuradas. Un administrador puede crearlas en GM → Salón.
            </div>
          ) : (
            mesasByZona.map(([zona, list]) => (
              <section key={zona} className="space-y-3">
                <h2 className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/45">
                  {zona}
                </h2>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                  {list.map((mesa) => {
                    const open = openByMesa.get(mesa.id) ?? [];
                    const status = mesaStatusFromEstados(open.map((o) => o.estado));
                    const totalMesa = open.reduce((acc, o) => acc + o.total_estimado, 0);
                    return (
                      <button
                        key={mesa.id}
                        type="button"
                        onClick={() => openMesa(mesa)}
                        className={`flex flex-col justify-between border p-4 text-left transition ${STATUS_CARD_STYLES[status]}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-[18px] font-semibold text-white">
                              Mesa {mesa.numero}
                            </p>
                            {mesa.etiqueta && (
                              <p className="text-[12px] text-white/55">{mesa.etiqueta}</p>
                            )}
                          </div>
                          {status === "listo" && (
                            <span
                              className="mt-1 h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-400 motion-reduce:animate-none"
                              aria-label="Pedido listo"
                            />
                          )}
                        </div>

                        <div className="mt-4 space-y-1">
                          <p className={`text-[12px] ${STATUS_BADGE_STYLES[status]}`}>
                            {MESA_STATUS_LABELS[status]}
                          </p>
                          {open.length > 0 ? (
                            <p className="text-[12px] text-white/65">
                              {open.length} {open.length === 1 ? "ronda" : "rondas"} ·{" "}
                              {usd(totalMesa)}
                            </p>
                          ) : (
                            mesa.capacidad && (
                              <p className="text-[11px] text-white/35">
                                {mesa.capacidad} personas
                              </p>
                            )
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>
      )}
    </div>
  );
}
