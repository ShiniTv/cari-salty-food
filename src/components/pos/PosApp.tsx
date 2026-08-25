import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PedidoEstado } from "../../lib/orders";
import { isCuentaAbierta, type MetodoPago } from "../../lib/pos";
import { ROLE_LABELS } from "../../lib/roles";
import { Badge, PillButton, ScriptLogo, Spinner, Toggle } from "../gm/ui";
import { StaffAuthGate, type StaffSession } from "../staff/StaffAuthGate";
import { Register } from "./Register";
import { OpenTabs } from "./OpenTabs";
import { WEB_INBOX_ESTADOS, WebOrders } from "./WebOrders";
import { PEDIDO_COLUMNS, type CatalogSnapshot, type PosPedidoRow } from "./types";

const POLL_MS = 30_000;

type View = "caja" | "web" | "cuentas";

const VIEWS: { id: View; label: string }[] = [
  { id: "caja", label: "Nuevo pedido" },
  { id: "web", label: "Pedidos web" },
  { id: "cuentas", label: "Cuentas abiertas" },
];

export function PosApp() {
  return <StaffAuthGate route="/pos">{(session) => <Desk session={session} />}</StaffAuthGate>;
}

function Desk({ session }: { session: StaffSession }) {
  const { supabase, user, role, logout } = session;
  const [view, setView] = useState<View>("caja");
  const [catalog, setCatalog] = useState<CatalogSnapshot | null>(null);
  const [pedidos, setPedidos] = useState<PosPedidoRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [soundOn, setSoundOn] = useState(() => {
    if (typeof window === "undefined") return true;
    return localStorage.getItem("cari-pos-sound") !== "0";
  });
  const knownWebIds = useRef<Set<string>>(new Set());
  const firstLoad = useRef(true);

  const playPing = useCallback(() => {
    if (!soundOn) return;
    try {
      const ctx = new AudioContext();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = 940;
      g.gain.value = 0.06;
      o.connect(g);
      g.connect(ctx.destination);
      o.start();
      o.stop(ctx.currentTime + 0.16);
      window.setTimeout(() => void ctx.close(), 400);
    } catch {
      /* autoplay blocked until the screen is touched once */
    }
  }, [soundOn]);

  /* ---- Catalog (public endpoint, same source the website prices from) ---- */
  useEffect(() => {
    let alive = true;
    fetch("/api/catalog")
      .then((r) => r.json())
      .then((data) => {
        if (!alive) return;
        if (data?.ok) {
          setCatalog({ items: data.items ?? [], descuento_pct: data.descuento_pct ?? 0, zonas: data.zonas ?? [] });
        } else {
          setError("No pudimos cargar el catálogo");
        }
      })
      .catch(() => alive && setError("No pudimos cargar el catálogo"));
    return () => {
      alive = false;
    };
  }, []);

  const loadPedidos = useCallback(async () => {
    const since = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    const { data, error: err } = await supabase
      .from("pedidos")
      .select(PEDIDO_COLUMNS)
      .gte("created_at", since)
      .order("created_at", { ascending: false });

    if (err) {
      setError(err.message);
      setLoading(false);
      return;
    }

    const rows = (data ?? []) as unknown as PosPedidoRow[];
    const incoming = rows.filter((p) => p.canal === "web" && p.estado === "nuevo");
    if (!firstLoad.current && incoming.some((p) => !knownWebIds.current.has(p.id))) playPing();
    knownWebIds.current = new Set(incoming.map((p) => p.id));
    firstLoad.current = false;

    setError(null);
    setPedidos(rows);
    setLoading(false);
  }, [supabase, playPing]);

  useEffect(() => {
    void loadPedidos();
  }, [loadPedidos]);

  useEffect(() => {
    const channel = supabase
      .channel("pos-pedidos")
      .on("postgres_changes", { event: "*", schema: "public", table: "pedidos" }, () => {
        void loadPedidos();
      })
      .subscribe();
    const poll = window.setInterval(() => void loadPedidos(), POLL_MS);
    return () => {
      void supabase.removeChannel(channel);
      window.clearInterval(poll);
    };
  }, [supabase, loadPedidos]);

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    localStorage.setItem("cari-pos-sound", soundOn ? "1" : "0");
  }, [soundOn]);

  useEffect(() => {
    if (!flash) return;
    const t = window.setTimeout(() => setFlash(null), 4000);
    return () => window.clearTimeout(t);
  }, [flash]);

  /* ---- Actions ---- */

  const createPedido = useCallback(
    async (payload: Record<string, unknown>) => {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return { ok: false as const, error: "Sesión expirada. Volvé a entrar." };

      try {
        const res = await fetch("/api/pos/pedidos", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify(payload),
        });
        const json = await res.json();
        if (!res.ok || !json?.ok) {
          return { ok: false as const, error: json?.error || `Error ${res.status}` };
        }
        void loadPedidos();
        return { ok: true as const, codigo: json.codigo as string, total: json.total as number };
      } catch {
        return { ok: false as const, error: "Sin conexión con el servidor" };
      }
    },
    [supabase, loadPedidos],
  );

  const setEstado = useCallback(
    async (pedido: PosPedidoRow, estado: PedidoEstado, motivo?: string) => {
      setBusyId(pedido.id);
      const patch: { estado: PedidoEstado; motivo?: string } = { estado };
      if (motivo) patch.motivo = motivo;
      const { error: err } = await supabase.from("pedidos").update(patch).eq("id", pedido.id);
      if (err) setError(err.message);
      else {
        setPedidos((prev) => prev.map((p) => (p.id === pedido.id ? { ...p, estado } : p)));
        setFlash(`${pedido.codigo} → ${estado.replace(/_/g, " ")}`);
      }
      setBusyId(null);
    },
    [supabase],
  );

  const cobrar = useCallback(
    async (pedido: PosPedidoRow, metodo: MetodoPago) => {
      setBusyId(pedido.id);
      const { error: err } = await supabase
        .from("pedidos")
        .update({ estado: "pagado", metodo_pago: metodo })
        .eq("id", pedido.id);
      if (err) setError(err.message);
      else {
        setPedidos((prev) =>
          prev.map((p) => (p.id === pedido.id ? { ...p, estado: "pagado", metodo_pago: metodo } : p)),
        );
        setFlash(`${pedido.codigo} cobrado`);
      }
      setBusyId(null);
    },
    [supabase],
  );

  const signProof = useCallback(
    async (pedido: PosPedidoRow) => {
      if (!pedido.comprobante_url) return null;
      const { data } = await supabase.storage
        .from("payment-proofs")
        .createSignedUrl(pedido.comprobante_url, 300);
      return data?.signedUrl ?? null;
    },
    [supabase],
  );

  /* ---- Derived lists ---- */

  const webInbox = useMemo(
    () => pedidos.filter((p) => p.canal !== "pos" && WEB_INBOX_ESTADOS.includes(p.estado)),
    [pedidos],
  );
  const cuentas = useMemo(() => pedidos.filter((p) => isCuentaAbierta(p.estado, p.canal)), [pedidos]);
  const nuevos = useMemo(() => webInbox.filter((p) => p.estado === "nuevo").length, [webInbox]);

  const counts: Record<View, number | null> = {
    caja: null,
    web: webInbox.length,
    cuentas: cuentas.length,
  };

  return (
    <div className="flex min-h-svh flex-1 flex-col bg-[var(--color-bg)] text-white">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[var(--color-bg)]/90 backdrop-blur-xl">
        <div className="mx-auto flex min-h-16 w-[var(--container)] flex-wrap items-center justify-between gap-3 py-2">
          <div className="flex items-center gap-3">
            <ScriptLogo size="text-2xl" />
            <div>
              <p className="text-[11px] uppercase tracking-[0.16em] text-white/30">Caja</p>
              <h1 className="font-display text-xl uppercase leading-none tracking-tight">Recepción</h1>
            </div>
            {loading && <Spinner className="h-4 w-4" />}
          </div>
          <div className="flex items-center gap-4">
            {nuevos > 0 && <Badge tone="orange">{nuevos} nuevo{nuevos > 1 ? "s" : ""} de la web</Badge>}
            <label className="flex items-center gap-2 text-[13px] text-white/50">
              <Toggle checked={soundOn} onChange={() => setSoundOn((s) => !s)} label="Aviso sonoro" />
              Sonido
            </label>
            <a href="/cocina" className="hidden text-[13px] text-[var(--color-link)] hover:underline sm:inline">
              Cocina
            </a>
            <span className="hidden text-[13px] text-white/35 lg:inline">
              {ROLE_LABELS[role]} · {user.email}
            </span>
            <PillButton
              onClick={() => void logout()}
              className="min-h-10 border border-white/15 bg-white/[0.04] px-4 text-[14px] text-white/80 hover:bg-white/10"
            >
              Salir
            </PillButton>
          </div>
        </div>

        <nav className="mx-auto flex w-[var(--container)] gap-1 pb-1" aria-label="Vistas">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => setView(v.id)}
              aria-current={view === v.id ? "page" : undefined}
              className={`flex min-h-11 items-center gap-2 px-4 text-[14px] font-medium transition duration-[var(--duration-fast)] ${
                view === v.id ? "text-white" : "text-white/45 hover:text-white"
              }`}
            >
              {v.label}
              {counts[v.id] ? <Badge tone={v.id === "web" && nuevos > 0 ? "orange" : "neutral"}>{counts[v.id]}</Badge> : null}
              <span
                className={`absolute bottom-0 h-[2px] w-6 ${view === v.id ? "bg-[var(--color-orange)]" : "bg-transparent"}`}
                aria-hidden="true"
              />
            </button>
          ))}
        </nav>
      </header>

      {(error || flash) && (
        <div className="mx-auto mt-4 w-[var(--container)]">
          {error && (
            <p className="border border-red-400/40 bg-red-500/10 px-4 py-3 text-sm text-red-200" role="alert">
              {error}
            </p>
          )}
          {flash && (
            <p className="border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200" role="status">
              {flash}
            </p>
          )}
        </div>
      )}

      <main className="mx-auto w-[var(--container)] flex-1 py-6">
        {view === "caja" &&
          (catalog ? (
            <Register
              catalog={catalog}
              onSubmit={createPedido}
              onDone={(codigo) => setFlash(`Pedido ${codigo} registrado`)}
            />
          ) : (
            <div className="flex min-h-64 items-center justify-center">
              <Spinner className="h-6 w-6" />
            </div>
          ))}

        {view === "web" && (
          <WebOrders
            pedidos={webInbox}
            now={now}
            busyId={busyId}
            onEstado={setEstado}
            onProof={signProof}
          />
        )}

        {view === "cuentas" && (
          <OpenTabs pedidos={cuentas} now={now} busyId={busyId} onCobrar={cobrar} />
        )}
      </main>
    </div>
  );
}
