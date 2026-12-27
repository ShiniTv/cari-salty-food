import { fetchStaffCatalog } from "../../lib/catalogClient";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { Badge } from "../gm/ui";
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
import { useUsdVesRate } from "../../lib/useUsdVesRate";
import { StaffTotal } from "../staff/StaffTotal";
import { SalonFloorSkeleton } from "../ui/Skeletons";
import { SalonOrderComposer } from "./SalonOrderComposer";

const POLL_MS = 20_000;

/* El mesero no necesita datos de cobro ni comprobantes: se piden solo las columnas del salón. */
const SALON_PEDIDO_COLUMNS =
  "id, codigo, items_json, total_estimado, subtotal, descuento, costo_envio, total_bs, nombre_cliente, notas, tipo, mesa, mesa_id, canal, estado, pagado_at, created_at";

const SCREEN_HINTS: Partial<Record<string, string>> = {
  "/gm": "Menú, precios, ventas y equipo",
  "/pos": "Caja, web y cobros",
  "/cocina": "Tablero de preparación",
  "/reparto": "Entregas y GPS del repartidor",
};

const STATUS_CARD_STYLES: Record<MesaStatus, string> = {
  libre: "border-white/10 bg-[var(--color-panel)] hover:border-white/25",
  cocina: "border-[var(--color-orange)]/45 bg-[var(--color-panel)] hover:border-[var(--color-orange)]/75",
  listo: "border-emerald-400/70 bg-emerald-500/[0.08] hover:border-emerald-300",
  servido: "border-sky-400/40 bg-[var(--color-panel)] hover:border-sky-300/70",
};

const STATUS_BADGE_TONE: Record<MesaStatus, "neutral" | "orange" | "green" | "blue"> = {
  libre: "neutral",
  cocina: "orange",
  listo: "green",
  servido: "blue",
};

export function SalonApp({ session }: { session?: StaffSession } = {}) {
  if (session) return <SalonDesk session={session} />;
  return <StaffAuthGate route="/salon">{(s) => <SalonDesk session={s} />}</StaffAuthGate>;
}

function SalonDesk({ session }: { session: StaffSession }) {
  const { supabase, user, role, displayName, logout } = session;
  const usdVes = useUsdVesRate();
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
  const [soundOn, setSoundOn] = useState(() => {
    if (typeof window === "undefined") return true;
    return localStorage.getItem("cari-salon-sound") !== "0";
  });
  const soundOnRef = useRef(soundOn);
  soundOnRef.current = soundOn;
  const knownReady = useRef<Set<string>>(new Set());
  const firstSalonLoad = useRef(true);
  const [avisoListo, setAvisoListo] = useState("");

  useEffect(() => {
    const id = window.setInterval(() => {
      if (!document.hidden) setNow(Date.now());
    }, 30_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!flash) return;
    const id = window.setTimeout(() => setFlash(null), 4000);
    return () => window.clearTimeout(id);
  }, [flash]);

  /* Deep-link from mesa QR: /salon?mesa=<uuid> */
  useEffect(() => {
    if (mesas.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const mesaParam = params.get("mesa");
    if (!mesaParam) return;
    const found = mesas.find((m) => m.id === mesaParam);
    if (found) {
      setSelectedMesaId(found.id);
      setComposing(true);
    }
  }, [mesas]);

  /* ---- Catalog ---- */
  const loadCatalog = useCallback(async () => {
    try {
      const r = await fetchStaffCatalog();
      const data = await r.json();
      if (data?.ok) {
        setCatalog({
          items: Array.isArray(data?.items) ? data.items : [],
          descuento_pct: Number(data?.descuento_pct ?? 0),
          zonas: Array.isArray(data?.zonas) ? data.zonas : [],
          ...(Array.isArray(data?.categories) ? { categories: data.categories } : {}),
        });
      } else {
        setError("No pudimos cargar el menú.");
      }
    } catch {
      setError("No pudimos cargar el menú.");
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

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
      setError("No pudimos cargar las mesas. Reintentá.");
    } else {
      setMesas((mesasRes.data ?? []) as MesaRow[]);
    }

    if (pedidosRes.error) {
      setError("No pudimos cargar los pedidos. Reintentá.");
    } else {
      setPedidos((pedidosRes.data ?? []) as PosPedidoRow[]);
    }
    setLoading(false);
    if (!pedidosRes.error) {
      const ready = ((pedidosRes.data ?? []) as PosPedidoRow[]).filter((p) => p.mesa_id && p.estado === "listo");
      const fresh = ready.filter((p) => !knownReady.current.has(p.id));
      knownReady.current = new Set(ready.map((p) => p.id));
      if (!firstSalonLoad.current && fresh.length > 0) {
        if (soundOnRef.current) {
          try {
            const ctx = new AudioContext();
            const o = ctx.createOscillator();
            const g = ctx.createGain();
            o.type = "sine";
            o.frequency.value = 880;
            g.gain.value = 0.06;
            o.connect(g);
            g.connect(ctx.destination);
            o.start();
            o.stop(ctx.currentTime + 0.16);
            window.setTimeout(() => void ctx.close(), 400);
          } catch {
            /* autoplay blocked until the screen is touched once */
          }
        }
        setAvisoListo(fresh.length === 1 ? `${fresh[0]!.codigo} está listo` : `${fresh.length} pedidos listos`);
        setFlash(fresh.length === 1 ? `${fresh[0]!.codigo} está listo` : `${fresh.length} pedidos listos`);
      }
      firstSalonLoad.current = false;
    }
  }, [supabase]);

  useEffect(() => {
    void loadData();
    let timer: number | undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void loadData(), 350);
    };
    const poll = window.setInterval(() => {
      if (!document.hidden) void loadData();
    }, POLL_MS);
    const onVis = () => {
      if (!document.hidden) void loadData();
    };
    document.addEventListener("visibilitychange", onVis);
    const channel = supabase
      .channel("salon-pedidos-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "pedidos", filter: "tipo=eq.local" }, schedule)
      .on("postgres_changes", { event: "*", schema: "public", table: "mesas" }, schedule)
      .subscribe();
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(poll);
      document.removeEventListener("visibilitychange", onVis);
      void supabase.removeChannel(channel);
    };
  }, [loadData, supabase]);

  /* ---- Tickets still on the floor, and unpaid tabs for the bill ---- */
  const ticketsByMesa = useMemo(() => {
    const map = new Map<string, PosPedidoRow[]>();
    for (const p of pedidos) {
      if (!p.mesa_id) continue;
      if (p.estado === "cancelado" || p.estado === "no_disponible") continue;
      if (p.pagado_at && p.estado === "entregado") continue;
      const list = map.get(p.mesa_id) ?? [];
      list.push(p);
      map.set(p.mesa_id, list);
    }
    return map;
  }, [pedidos]);

  const openByMesa = useMemo(() => {
    const map = new Map<string, PosPedidoRow[]>();
    for (const p of pedidos) {
      if (!p.mesa_id) continue;
      if (!isCuentaAbierta(p.estado, p.canal, p.pagado_at)) continue;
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
  const selectedOrders = selectedMesa ? ticketsByMesa.get(selectedMesa.id) ?? [] : [];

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
      setError("No pudimos marcar el pedido como entregado. Reintentá.");
      return;
    }
    setFlash(`Pedido ${pedido.codigo} marcado como entregado`);
    await loadData();
  }

  const otherRoutes = routesForRole(role).filter((r) => r !== "/salon");
  const navEntries: StaffNavEntry[] = [
    {
      kind: "link",
      item: {
        id: "mesas",
        label: "Mesas",
        description: "Plano de mesas y rondas",
        badge: readyCount > 0 ? readyCount : undefined,
      },
    },
    ...(otherRoutes.length
      ? [
          {
            kind: "group" as const,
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
      : []),
  ];

  function openMesa(mesa: MesaRow) {
    setSelectedMesaId(mesa.id);
    const open = ticketsByMesa.get(mesa.id) ?? [];
    setComposing(open.length === 0);
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-[var(--color-bg)] text-white">
      <StaffHeader
        homeHref="/salon"
        eyebrow="Salón"
        nav={navEntries}
        activeId="mesas"
        onSelect={() => {
          setSelectedMesaId(null);
          setComposing(false);
        }}
        user={{ email: user.email ?? "", name: displayName, roleLabel: ROLE_LABELS[role] }}
        actions={
          <>
            <StaffIconButton
              label={soundOn ? "Silenciar avisos" : "Activar avisos"}
              pressed={soundOn}
              onClick={() => {
                const next = !soundOn;
                setSoundOn(next);
                localStorage.setItem("cari-salon-sound", next ? "1" : "0");
              }}
            >
              <CariIcon name={soundOn ? "volume" : "volumeOff"} size={16} />
            </StaffIconButton>
            <StaffIconButton
              label="Actualizar salón"
              onClick={() => {
                void loadData();
                if (!catalog) void loadCatalog();
              }}
            >
              <CariIcon name="refresh" size={16} />
            </StaffIconButton>
            <StaffIconButton label="Salir" onClick={() => void logout()}>
              <CariIcon name="logout" size={17} />
            </StaffIconButton>
          </>
        }
      />

      <div className="relative mx-auto flex min-h-0 w-[var(--container-wide)] flex-1 flex-col overflow-hidden">
        <h1 className="sr-only">Salón · Mesas</h1>
        <p className="sr-only" aria-live="polite">{avisoListo}</p>

        {(error || flash) && (
          <div className="shrink-0 pt-2">
            {error && (
              <div className="flex items-center justify-between gap-3 border border-red-400/40 bg-red-500/10 px-3 py-2 text-[13px] text-red-200" role="alert">
                <span>{error}</span>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    void loadData();
                    if (!catalog) void loadCatalog();
                  }}
                  className="shrink-0 font-semibold underline hover:text-white"
                >
                  Reintentar
                </button>
              </div>
            )}
            {flash && (
              <p className="border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-[13px] text-emerald-200" role="status">
                {flash}
              </p>
            )}
          </div>
        )}

        {loading ? (
          <SalonFloorSkeleton />
        ) : selectedMesa && composing && !catalog ? (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="text-[14px] text-white/70">Cargando el menú para esta mesa…</p>
            <button
              type="button"
              onClick={() => void loadCatalog()}
              className="min-h-11 bg-[var(--color-orange)] px-5 text-[13px] font-bold text-black transition hover:bg-[var(--color-orange-soft)]"
            >
              Reintentar menú
            </button>
          </div>
        ) : selectedMesa && composing && catalog ? (
          <SalonOrderComposer
            supabase={supabase}
            mesa={selectedMesa}
            catalog={catalog}
            usdVes={usdVes}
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
          <div className="flex min-h-0 flex-1 flex-col py-3">
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-b border-white/10 pb-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedMesaId(null);
                    setComposing(false);
                  }}
                  className="inline-flex min-h-11 items-center border border-white/15 bg-white/[0.04] px-3 text-[13px] font-semibold text-white/85 transition hover:border-white/30 hover:text-white"
                >
                  ← Mesas
                </button>
                <div>
                  <p className="text-[11px] uppercase tracking-[0.14em] text-white/65">
                    {selectedMesa.zona}
                  </p>
                  <h2 className="font-display text-[20px] uppercase leading-none tracking-tight text-white">
                    Mesa {formatMesaLabel(selectedMesa)}
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setComposing(true)}
                className="inline-flex min-h-11 items-center rounded-[var(--radius-cta)] bg-[var(--color-orange)] px-4 text-[13px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)] sm:min-h-10"
              >
                + Nueva ronda
              </button>
            </div>

            <div className="cari-scroll-ghost min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain py-3 md:pr-2">
              {selectedOrders.length === 0 ? (
                <div className="border border-white/10 bg-[var(--color-panel)] p-8 text-center">
                  <p className="text-[14px] text-white/65">Esta mesa está libre.</p>
                  <div className="mt-4">
                    <button
                      type="button"
                      onClick={() => setComposing(true)}
                      className="inline-flex min-h-10 items-center rounded-[var(--radius-cta)] bg-[var(--color-orange)] px-5 text-[13px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)]"
                    >
                      Tomar pedido
                    </button>
                  </div>
                </div>
              ) : (
                selectedOrders.map((p) => {
                  const items = pedidoLines(p);
                  const mins = minutesAgo(p.created_at, now);
                  const isReady = p.estado === "listo";
                  return (
                    <article
                      key={p.id}
                      className={`border p-4 ${
                        isReady
                          ? "border-emerald-400/60 bg-emerald-500/[0.08]"
                          : "border-white/10 bg-[var(--color-panel)]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span className="font-display text-[15px] tracking-tight text-white">
                            {p.codigo}
                          </span>
                          <span className="text-[12px] tabular-nums text-white/45">hace {mins} min</span>
                        </div>
                        <Badge tone={isReady ? "green" : p.estado === "en_preparacion" ? "orange" : "blue"}>
                          {ESTADO_LABELS[p.estado] ?? p.estado}
                        </Badge>
                      </div>

                      <ul className="mt-3 space-y-1.5 text-[13px] text-white/85">
                        {items.map((line, idx) => (
                          <li key={`${line.id}-${idx}`} className="flex justify-between gap-2">
                            <span>
                              <strong className="tabular-nums text-white">{line.qty}×</strong> {line.title}
                              {line.modificadoresLabels && line.modificadoresLabels.length > 0 && (
                                <span className="block text-[11px] text-white/45">
                                  {line.modificadoresLabels.join(" · ")}
                                </span>
                              )}
                              {line.notes && (
                                <span className="block text-[11px] text-amber-300/80">{line.notes}</span>
                              )}
                            </span>
                            <span className="tabular-nums text-white/55">{usd(line.price * line.qty)}</span>
                          </li>
                        ))}
                      </ul>

                      {p.notas && (
                        <p className="mt-2.5 border-t border-white/10 pt-2 text-[12px] text-white/60">
                          Nota: {p.notas}
                        </p>
                      )}

                      <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3">
                        <StaffTotal usdAmount={Number(p.total_estimado)} tasa={usdVes} storedBs={p.total_bs} />
                        {isReady && canSetEstado(role, p.estado, "entregado") && (
                          <button
                            type="button"
                            disabled={busyId === p.id}
                            onClick={() => void markEntregado(p)}
                            className="inline-flex min-h-9 items-center rounded-[var(--radius-cta)] bg-emerald-400 px-4 text-[13px] font-semibold text-black transition hover:brightness-110 disabled:opacity-50"
                          >
                            {busyId === p.id ? "Guardando..." : "Marcar entregado"}
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })
              )}
            </div>

            <div className="shrink-0 border-t border-white/10 pt-2.5 text-[12px] text-white/45">
              El cobro de la cuenta se realiza en caja / recepción.
            </div>
          </div>
        ) : (
          /* ---- Floor plan ---- */
          <div className="cari-scroll-ghost min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain py-3 pr-2">
            {mesas.length === 0 ? (
              <div className="border border-white/10 bg-[var(--color-panel)] p-8 text-center text-[13px] text-white/60">
                No hay mesas activas configuradas. Un administrador puede crearlas en GM → Salón.
              </div>
            ) : (
              mesasByZona.map(([zona, list]) => (
                <section key={zona} className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-[15px] uppercase leading-none tracking-tight text-white">
                      {zona}
                    </h2>
                    <Badge tone="neutral">{list.length}</Badge>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
                    {list.map((mesa) => {
                      const tickets = ticketsByMesa.get(mesa.id) ?? [];
                      const open = openByMesa.get(mesa.id) ?? [];
                      const status = mesaStatusFromEstados(tickets.map((o) => o.estado));
                      const totalMesa = open.reduce((acc, o) => acc + o.total_estimado, 0);
                      return (
                        <button
                          key={mesa.id}
                          type="button"
                          onClick={() => openMesa(mesa)}
                          className={`flex flex-col justify-between border p-3 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:p-4 ${STATUS_CARD_STYLES[status]}`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-1.5 sm:gap-2">
                            <div>
                              <p className="font-display text-[18px] uppercase leading-none tracking-tight text-white">
                                Mesa {mesa.numero}
                              </p>
                              {mesa.etiqueta && (
                                <p className="mt-1 text-[12px] text-white/50">{mesa.etiqueta}</p>
                              )}
                            </div>
                            <Badge tone={STATUS_BADGE_TONE[status]}>
                              {MESA_STATUS_LABELS[status]}
                            </Badge>
                          </div>

                          <div className="mt-5 flex items-baseline justify-between gap-2 border-t border-white/8 pt-2.5">
                            {tickets.length > 0 ? (
                              <>
                                <span className="text-[12px] text-white/55">
                                  {tickets.length} {tickets.length === 1 ? "ronda" : "rondas"}
                                </span>
                                <span className="font-display text-[15px] tabular-nums text-white">
                                  {usd(totalMesa)}
                                </span>
                              </>
                            ) : (
                              <span className="text-[12px] text-white/70">
                                {mesa.capacidad ? `${mesa.capacidad} personas` : "Disponible"}
                              </span>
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
    </div>
  );
}
