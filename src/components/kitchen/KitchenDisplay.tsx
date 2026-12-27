import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PedidoEstado } from "../../lib/orders";
import {
  KITCHEN_ACTIVE_ESTADOS,
  KITCHEN_DONE_ESTADOS,
  KITCHEN_ESTADOS,
  KITCHEN_QUEUE_ESTADOS,
  ROLE_LABELS,
  ROUTE_LABELS,
  canSetEstado,
  routesForRole,
} from "../../lib/roles";
import { canKitchenRecall } from "../../lib/kitchenRecall";
import { StaffAuthGate, type StaffSession } from "../staff/StaffAuthGate";
import {
  CariIcon,
  CariMorphIcon,
  StaffHeader,
  StaffIconButton,
  type StaffNavEntry,
} from "../staff/StaffHeader";
import { Badge, Spinner } from "../gm/ui";
import { KitchenBoardSkeleton } from "../ui/Skeletons";
import type { CariIconName } from "../ui/CariIcon";
import { etiquetaEntrega } from "../../lib/entrega";

/** Orders leave the "listos" column once they have been sitting there this long. */
const DONE_WINDOW_MS = 45 * 60 * 1000;
const POLL_MS = 30_000;

const SCREEN_HINTS: Partial<Record<string, string>> = {
  "/gm": "Menú, precios, ventas y equipo",
  "/pos": "Tomar pedidos y cobrar",
  "/salon": "Plano de mesas y rondas",
  "/reparto": "Entregas y GPS del repartidor",
};

type KitchenPedido = {
  id: string;
  codigo: string;
  items_json: unknown;
  nombre_cliente: string | null;
  notas: string | null;
  tipo: string | null;
  retiro_tercero?: boolean | null;
  reparto_modo?: string | null;
  mesa: string | null;
  canal: string;
  estado: PedidoEstado;
  preparacion_at: string | null;
  listo_at: string | null;
  recall_at: string | null;
  repartidor_id: string | null;
  created_at: string;
};

type Line = {
  title?: string;
  qty?: number;
  notes?: string;
  modificadoresLabels?: string[];
  componentes?: { title?: string; qty?: number }[];
};

const SELECT_COLUMNS =
  "id, codigo, items_json, nombre_cliente, notas, tipo, retiro_tercero, reparto_modo, mesa, canal, estado, preparacion_at, listo_at, recall_at, repartidor_id, created_at";
const SELECT_COLUMNS_LEGACY =
  "id, codigo, items_json, nombre_cliente, notas, tipo, mesa, canal, estado, preparacion_at, listo_at, repartidor_id, created_at";

const TIPO_ICONS: Record<string, CariIconName> = {
  delivery: "truck",
  pickup: "bag",
  local: "home",
};

function lines(pedido: KitchenPedido): Line[] {
  return Array.isArray(pedido.items_json) ? (pedido.items_json as Line[]) : [];
}

function minutesSince(iso: string, now: number): number {
  return Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
}

/** The clock the cook cares about: since it started cooking, else since it arrived. */
function referenceStamp(pedido: KitchenPedido): string {
  if (pedido.estado === "listo") return pedido.listo_at ?? pedido.created_at;
  if (pedido.estado === "en_preparacion") return pedido.preparacion_at ?? pedido.created_at;
  return pedido.created_at;
}

function urgencyClasses(minutes: number): { border: string; text: string } {
  if (minutes >= 20) return { border: "border-red-400/70", text: "text-red-300" };
  if (minutes >= 10) return { border: "border-amber-400/60", text: "text-amber-300" };
  return { border: "border-white/12", text: "text-white/50" };
}

export function KitchenDisplay({ session }: { session?: StaffSession } = {}) {
  if (session) return <Board session={session} />;
  return <StaffAuthGate route="/cocina">{(s) => <Board session={s} />}</StaffAuthGate>;
}

function Board({ session }: { session: StaffSession }) {
  const { supabase, user, role, displayName, logout } = session;
  const [pedidos, setPedidos] = useState<KitchenPedido[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [mobileCol, setMobileCol] = useState<"cola" | "preparando" | "listos">("cola");
  const [now, setNow] = useState(() => Date.now());
  const [soundOn, setSoundOn] = useState(() => {
    if (typeof window === "undefined") return true;
    return localStorage.getItem("cari-cocina-sound") !== "0";
  });
  const soundOnRef = useRef(soundOn);
  soundOnRef.current = soundOn;
  const knownIds = useRef<Set<string>>(new Set());
  const firstLoad = useRef(true);
  const [avisoNuevo, setAvisoNuevo] = useState("");

  const playPing = useCallback(() => {
    if (!soundOnRef.current) return;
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
  }, []);

  const load = useCallback(async () => {
    const query = (columns: string) =>
      supabase
        .from("pedidos")
        .select(columns)
        .in("estado", KITCHEN_ESTADOS as unknown as string[])
        .gte("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
        .order("created_at", { ascending: true });

    let { data, error: err } = await query(SELECT_COLUMNS);
    if (err) {
      const fallback = await query(SELECT_COLUMNS_LEGACY);
      data = fallback.data;
      err = fallback.error;
    }

    if (err) {
      setError("No pudimos cargar la cocina. Reintentá.");
      setLoading(false);
      return;
    }

    const rows = ((data ?? []) as unknown as KitchenPedido[]).map((row) => ({
      ...row,
      recall_at: row.recall_at ?? null,
    }));
    const fresh = rows.filter((p) => !knownIds.current.has(p.id));
    knownIds.current = new Set(rows.map((p) => p.id));
    const nuevos = fresh.filter((p) => KITCHEN_QUEUE_ESTADOS.includes(p.estado));
    if (!firstLoad.current && nuevos.length > 0) {
      playPing();
      setAvisoNuevo(
        nuevos.length === 1 ? `Nuevo pedido ${nuevos[0]!.codigo}` : `${nuevos.length} pedidos nuevos`,
      );
    }
    firstLoad.current = false;

    setError(null);
    setPedidos(rows);
    setLoading(false);
  }, [supabase, playPing]);

  useEffect(() => {
    void load();
  }, [load]);

  // Realtime is the fast path; the interval is the safety net if the socket drops.
  useEffect(() => {
    let timer: number | undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void load(), 350);
    };
    const channel = supabase
      .channel("cocina-pedidos")
      .on("postgres_changes", { event: "*", schema: "public", table: "pedidos" }, schedule)
      .subscribe();
    const poll = window.setInterval(() => {
      if (!document.hidden) void load();
    }, POLL_MS);
    const onVis = () => {
      if (!document.hidden) void load();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVis);
      void supabase.removeChannel(channel);
      window.clearInterval(poll);
    };
  }, [supabase, load]);

  // Drives the elapsed-time counters.
  useEffect(() => {
    const t = window.setInterval(() => {
      if (!document.hidden) setNow(Date.now());
    }, 15_000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    localStorage.setItem("cari-cocina-sound", soundOn ? "1" : "0");
  }, [soundOn]);

  const advance = useCallback(
    async (pedido: KitchenPedido, to: PedidoEstado) => {
      if (!canSetEstado(role, pedido.estado, to)) return;
      setBusyId(pedido.id);
      const { error: err } = await supabase.from("pedidos").update({ estado: to }).eq("id", pedido.id);
      if (err) setError("No pudimos actualizar el pedido. Reintentá.");
      else setPedidos((prev) => prev.map((p) => (p.id === pedido.id ? { ...p, estado: to } : p)));
      setBusyId(null);
    },
    [supabase, role],
  );

  const columns = useMemo(() => {
    const inList = (p: KitchenPedido, list: readonly PedidoEstado[]) => list.includes(p.estado);
    return [
      {
        id: "cola" as const,
        title: "En cola",
        tone: "orange" as const,
        action: "Empezar",
        next: "en_preparacion" as PedidoEstado,
        rows: pedidos.filter((p) => inList(p, KITCHEN_QUEUE_ESTADOS)),
      },
      {
        id: "preparando" as const,
        title: "Preparando",
        tone: "blue" as const,
        action: "Listo",
        next: "listo" as PedidoEstado,
        rows: pedidos.filter((p) => inList(p, KITCHEN_ACTIVE_ESTADOS)),
      },
      {
        id: "listos" as const,
        title: "Listos",
        tone: "green" as const,
        action: null,
        next: null,
        rows: pedidos.filter(
          (p) =>
            inList(p, KITCHEN_DONE_ESTADOS) &&
            now - new Date(p.listo_at ?? p.created_at).getTime() < DONE_WINDOW_MS,
        ),
      },
    ];
  }, [pedidos, now]);

  const activeCount = columns
    .filter((c) => c.id !== "listos")
    .reduce((n, c) => n + c.rows.length, 0);

  const otherScreens = routesForRole(role).filter((r) => r !== "/cocina");
  const navEntries: StaffNavEntry[] = otherScreens.length
    ? [
        {
          kind: "group",
          id: "pantallas",
          label: "Pantallas",
          items: otherScreens.map((route) => ({
            id: route,
            label: ROUTE_LABELS[route],
            description: SCREEN_HINTS[route],
            href: route,
          })),
        },
      ]
    : [];

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-[var(--color-bg)] text-white">
      <StaffHeader
        homeHref="/cocina"
        eyebrow="Cocina"
        nav={navEntries}
        user={{ email: user.email ?? "", name: displayName, roleLabel: ROLE_LABELS[role] }}
        actions={
          <>
            <StaffIconButton
              label={soundOn ? "Silenciar avisos" : "Activar avisos"}
              pressed={soundOn}
              onClick={() => setSoundOn((s) => !s)}
            >
              <CariMorphIcon from="volume" to="volumeOff" active={!soundOn} size={17} />
            </StaffIconButton>
            <StaffIconButton label="Salir" onClick={() => void logout()}>
              <CariIcon name="logout" size={17} />
            </StaffIconButton>
          </>
        }
      />

      <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden px-3 md:px-4">
        <h1 className="sr-only">Cocina en vivo, {activeCount} en curso</h1>
        <p className="sr-only" aria-live="polite">
          {avisoNuevo}
        </p>

        {error && (
          <div className="flex shrink-0 items-center justify-between gap-3 border border-red-400/40 bg-red-500/10 px-3 py-2 text-[13px] text-red-200" role="alert">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void load()}
              className="shrink-0 font-semibold underline hover:text-white"
            >
              Reintentar
            </button>
          </div>
        )}

        {loading && pedidos.length === 0 ? (
          <KitchenBoardSkeleton />
        ) : (
          <>
            <nav
              aria-label="Columnas de cocina"
              className="grid shrink-0 grid-cols-3 border-b border-white/10 bg-[#0d0d0d] md:hidden"
            >
              {columns.map((col) => {
                const active = mobileCol === col.id;
                return (
                  <button
                    key={col.id}
                    type="button"
                    onClick={() => setMobileCol(col.id as "cola" | "preparando" | "listos")}
                    aria-current={active ? "page" : undefined}
                    className={`flex min-h-11 items-center justify-center gap-1.5 border-b-2 px-2 text-[12px] font-semibold transition ${
                      active
                        ? "border-[var(--color-orange)] text-[var(--color-orange)]"
                        : "border-transparent text-white/65 hover:text-white"
                    }`}
                  >
                    <span className="truncate">{col.title}</span>
                    <Badge tone={col.tone}>{col.rows.length}</Badge>
                  </button>
                );
              })}
            </nav>

            <div className="staff-kds">
              {columns.map((col) => {
                const isMobileActive = mobileCol === col.id;
                return (
                  <section
                    key={col.id}
                    aria-label={col.title}
                    className={`${isMobileActive ? "flex" : "hidden md:flex"} h-full min-h-0 min-w-0 flex-col overflow-hidden`}
                  >
                    <div className="hidden shrink-0 items-center justify-between gap-2 pb-2 md:flex">
                      <h2 className="font-display text-[15px] uppercase leading-none tracking-tight">{col.title}</h2>
                      <Badge tone={col.tone}>{col.rows.length}</Badge>
                    </div>

                    <div className="cari-scroll-ghost min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[max(0.75rem,env(safe-area-inset-bottom))] md:pr-3">
                      {col.rows.length === 0 ? (
                        <div className="flex h-full min-h-0 items-center justify-center">
                          <KitchenEmpty
                            title={
                              col.id === "cola"
                                ? "Nada pendiente"
                                : col.id === "preparando"
                                  ? "Nada en el fuego"
                                  : "Sin entregas recientes"
                            }
                          />
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {col.rows.map((pedido) => (
                            <Ticket
                              key={pedido.id}
                              pedido={pedido}
                              now={now}
                              action={col.action}
                              next={col.next}
                              busy={busyId === pedido.id}
                              onAdvance={advance}
                              canRecall={
                                (role === "cocina" || role === "gm") &&
                                canKitchenRecall({
                                  estado: pedido.estado,
                                  listoAt: pedido.listo_at,
                                  repartidorId: pedido.repartidor_id,
                                  nowMs: now,
                                })
                              }
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </section>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function KitchenEmpty({ title }: { title: string }) {
  return (
    <div className="w-full border border-dashed border-white/12 bg-[var(--color-panel)] px-4 py-8 text-center">
      <span className="inline-flex h-10 w-10 items-center justify-center bg-white/[0.06] text-[var(--color-orange)]">
        <CariIcon name="bag" size={18} />
      </span>
      <p className="mt-3 text-[13px] text-white/40">{title}</p>
    </div>
  );
}

function Ticket({
  pedido,
  now,
  action,
  next,
  busy,
  onAdvance,
  canRecall,
}: {
  pedido: KitchenPedido;
  now: number;
  action: string | null;
  next: PedidoEstado | null;
  busy: boolean;
  onAdvance: (pedido: KitchenPedido, to: PedidoEstado) => Promise<void>;
  canRecall: boolean;
}) {
  const minutes = minutesSince(referenceStamp(pedido), now);
  const urgency = urgencyClasses(pedido.estado === "listo" ? 0 : minutes);
  const items = lines(pedido);

  return (
    <article className={`border ${urgency.border} bg-[var(--color-panel)] p-2.5`}>
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-display text-[1.45rem] uppercase leading-none tracking-tight">{pedido.codigo}</p>
          <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-white/45">
            {pedido.tipo && (
              <Badge tone="neutral">
                <CariIcon name={TIPO_ICONS[pedido.tipo] ?? "bag"} size={11} />
                {etiquetaEntrega(pedido)}
              </Badge>
            )}
            {pedido.mesa && <Badge tone="orange">Mesa {pedido.mesa}</Badge>}
            {pedido.canal === "pos" && <Badge tone="neutral">Mostrador</Badge>}
            {pedido.recall_at && <Badge tone="orange">Recall</Badge>}
            {pedido.nombre_cliente && <span className="truncate">{pedido.nombre_cliente}</span>}
          </p>
        </div>
        <p className={`inline-flex shrink-0 items-center gap-1 text-[12px] font-semibold tabular-nums ${urgency.text}`}>
          <CariIcon name="clock" size={13} />
          {minutes}m
        </p>
      </header>

      <ul className="mt-2 space-y-0.5">
        {items.map((line, i) => (
          <li key={`${pedido.id}-${i}`} className="flex gap-2 text-[16px] leading-snug">
            <span className="min-w-6 font-semibold text-[var(--color-orange)] tabular-nums">
              {line.qty ?? 1}×
            </span>
            <span className="min-w-0">
              <span className="text-white">{line.title ?? "Ítem"}</span>
              {line.modificadoresLabels && line.modificadoresLabels.length > 0 && (
                <span className="mt-0.5 block text-[12px] font-medium text-sky-200/90">
                  {line.modificadoresLabels.join(" · ")}
                </span>
              )}
              {line.notes && <span className="mt-0.5 block text-[12px] text-amber-300/90">{line.notes}</span>}
              {line.componentes && line.componentes.length > 0 && (
                <span className="mt-0.5 block text-[12px] text-white/60">
                  {line.componentes.map((c) => `${c.qty ?? 1}× ${c.title ?? "Ítem"}`).join(" · ")}
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>

      {pedido.notas && (
        <p
          className={`mt-2 whitespace-pre-wrap px-2.5 py-1.5 text-[13px] leading-snug ${
            pedido.notas.includes("Cambio pedido:")
              ? "bg-[var(--color-orange)]/12 text-orange-100"
              : "bg-amber-400/[0.07] text-amber-100/90"
          }`}
        >
          {pedido.notas}
        </p>
      )}

      {action && next && (
        <button
          type="button"
          disabled={busy}
          aria-label={`${action} ${pedido.codigo}`}
          onClick={() => void onAdvance(pedido, next)}
          className="mt-2.5 flex min-h-12 w-full items-center justify-center gap-2 bg-[var(--color-orange)] text-[15px] font-bold text-black transition duration-[var(--duration-fast)] hover:bg-[var(--color-orange-soft)] disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
        >
          {busy ? <Spinner /> : <CariIcon name="check" size={15} />}
          {action}
        </button>
      )}

      {canRecall && (
        <button
          type="button"
          disabled={busy}
          aria-label={`Recall ${pedido.codigo}`}
          onClick={() => void onAdvance(pedido, "en_preparacion")}
          className="mt-2.5 flex min-h-12 w-full items-center justify-center gap-2 border border-white/20 text-[15px] font-bold text-white transition hover:border-[var(--color-orange)] disabled:opacity-50"
        >
          {busy ? <Spinner /> : <CariIcon name="refresh" size={15} />}
          Recall
        </button>
      )}
    </article>
  );
}
