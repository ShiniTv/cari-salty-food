import { fetchStaffCatalog } from "../../lib/catalogClient";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchIdempotente } from "../../lib/idempotenciaClient";
import type { OpcionesAnulacion } from "../staff/ConfirmDeletePedido";
import type { PartePago } from "./CobroPanel";
import type { PedidoEstado } from "../../lib/orders";
import { cobrarStaffPedidos, DESPACHO_CAJA_ESTADOS, isCuentaAbierta, isDespachoCaja, deleteStaffPedido, type MetodoPago } from "../../lib/pos";
import type { MesaRow } from "../../lib/mesas";
import { ROLE_LABELS, ROUTE_LABELS, routesForRole } from "../../lib/roles";
import { useUsdVesRate } from "../../lib/useUsdVesRate";
import { StaffAuthGate, type StaffSession } from "../staff/StaffAuthGate";
import {
  CariMorphIcon,
  CariIcon,
  StaffHeader,
  StaffIconButton,
  type StaffNavEntry,
} from "../staff/StaffHeader";
import { PosCardsSkeleton, PosRegisterSkeleton } from "../ui/Skeletons";
import { Register } from "./Register";
import { OpenTabs } from "./OpenTabs";
import { CajaArqueo } from "./CajaArqueo";
import { RecibosRecientes } from "./RecibosRecientes";
import { StockPanel } from "./StockPanel";
import { ClienteFicha } from "../staff/ClienteFicha";
import { WEB_INBOX_ESTADOS, WebOrders } from "./WebOrders";
import { PEDIDO_COLUMNS, PEDIDO_COLUMNS_LEGACY, type CatalogSnapshot, type PosPedidoRow } from "./types";
import { CajaPinLock } from "./CajaPinLock";
import { cajaAuthHeaders, clearCajaUnlockToken, saveCajaUnlockToken } from "../../lib/cajaPinClient";
import { PIN_IDLE_MS } from "../../lib/cajaPinShared";
import { AvisoSuscripcion, IndicadorConexion, informarConexion, useConexion } from "../staff/EstadoConexion";
import { limpiarBorradoresPosVencidos } from "../../lib/posBorrador";
import { cuerpoEnvioDiferido, encolarPedido, requiereRevision, stockReservado, type PedidoEnCola, type ResultadoEnvio } from "../../lib/posCola";
import { ColaSinConexion, useColaPos } from "./ColaSinConexion";
import { useModulos } from "../../lib/useModulos";

const POLL_MS = 30_000;
const SIN_MESAS: MesaRow[] = [];
const ERROR_CARGA_PEDIDOS = "No pudimos cargar los pedidos. Reintentá.";

type View = "caja" | "web" | "cuentas" | "arqueo";

const VIEWS: { id: View; nav: string; label: string }[] = [
  { id: "caja", nav: "Nuevo", label: "Nuevo pedido" },
  { id: "web", nav: "Web", label: "Pedidos web" },
  { id: "cuentas", nav: "Cuentas", label: "Cuentas abiertas" },
  { id: "arqueo", nav: "Arqueo", label: "Arqueo de caja" },
];

const SCREEN_HINTS: Partial<Record<string, string>> = {
  "/gm": "Menú, precios, ventas y equipo",
  "/salon": "Plano de mesas y rondas",
  "/cocina": "Tablero de preparación",
  "/reparto": "Entregas y GPS del repartidor",
};

export function PosApp({ session }: { session?: StaffSession } = {}) {
  if (session) return <Desk session={session} />;
  return <StaffAuthGate route="/pos">{(s) => <Desk session={s} />}</StaffAuthGate>;
}

function Desk({ session }: { session: StaffSession }) {
  const { supabase, user, role, displayName, logout } = session;
  const modulos = useModulos();
  const [view, setView] = useState<View>("caja");
  const [arqueoPane, setArqueoPane] = useState<"caja" | "inventario" | "cliente">("caja");
  const [catalog, setCatalog] = useState<CatalogSnapshot | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [mesas, setMesas] = useState<MesaRow[]>([]);
  const [metodoNames, setMetodoNames] = useState<Record<string, string>>({});
  const [repartidores, setRepartidores] = useState<
    { user_id: string; display_name: string | null; alcance_reparto?: string | null }[]
  >([]);
  const [pedidos, setPedidos] = useState<PosPedidoRow[]>([]);
  const [loadingPedidos, setLoadingPedidos] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [pinRequired, setPinRequired] = useState(false);
  const [pinLocked, setPinLocked] = useState(false);
  const [pinBlocked, setPinBlocked] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinBusy, setPinBusy] = useState(false);
  const lastActive = useRef(Date.now());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const usdVes = useUsdVesRate();
  const [soundOn, setSoundOn] = useState(() => {
    if (typeof window === "undefined") return true;
    return localStorage.getItem("cari-pos-sound") !== "0";
  });
  const soundOnRef = useRef(soundOn);
  soundOnRef.current = soundOn;
  const knownWebIds = useRef<Set<string>>(new Set());
  const firstLoad = useRef(true);

  const playPing = useCallback(() => {
    if (!soundOnRef.current) return;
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
  }, []);

  /* ---- Catalog (public endpoint, same source the website prices from) ---- */
  const loadCatalog = useCallback(async () => {
    setCatalogError(null);
    try {
      const r = await fetchStaffCatalog();
      const data = await r.json();
      if (data?.ok) {
        setCatalog({ items: data.items ?? [], descuento_pct: data.descuento_pct ?? 0, zonas: data.zonas ?? [], ...(Array.isArray(data.categories) ? { categories: data.categories } : {}) });
      } else {
        setCatalogError("No pudimos cargar el catálogo");
      }
    } catch {
      setCatalogError("Sin conexión al cargar el catálogo");
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const alReconectar = useRef<() => void>(() => {});
  const reconectar = useCallback(() => alReconectar.current(), []);
  const { conexion, comprobar } = useConexion(reconectar);

  useEffect(() => {
    limpiarBorradoresPosVencidos();
  }, []);

  const refreshPin = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    try {
      const res = await fetch("/api/pos/pin", { headers: cajaAuthHeaders(token) });
      const body = (await res.json().catch(() => null)) as {
        ok?: boolean;
        required?: boolean;
        locked?: boolean;
        bloqueado?: boolean;
      } | null;
      if (!res.ok || !body?.ok) return;
      setPinRequired(Boolean(body.required));
      setPinLocked(Boolean(body.required && body.locked));
      setPinBlocked(Boolean(body.bloqueado));
      if (!body.locked) lastActive.current = Date.now();
    } catch {
      // Si el PIN no responde, la caja sigue usable hasta que el servidor rechace una escritura.
    }
  }, [supabase]);

  useEffect(() => {
    void refreshPin();
  }, [refreshPin]);

  // Atajos de teclado operativos para cambiar de vista (F1-F4)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (pinLocked || e.ctrlKey || e.metaKey || e.altKey) return;
      const keyMap: Record<string, View> = { F1: "caja", F2: "web", F3: "cuentas", F4: "arqueo" };
      const target = keyMap[e.key];
      if (!target) return;
      e.preventDefault();
      setView(target);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pinLocked]);

  const lockCaja = useCallback(async () => {
    clearCajaUnlockToken();
    setPinLocked(true);
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    await fetch("/api/pos/pin", {
      method: "POST",
      headers: cajaAuthHeaders(token, true),
      body: JSON.stringify({ action: "bloquear" }),
    }).catch(() => {});
  }, [supabase]);

  useEffect(() => {
    if (!pinRequired || pinLocked) return;
    const mark = () => {
      lastActive.current = Date.now();
    };
    window.addEventListener("pointerdown", mark);
    window.addEventListener("keydown", mark);
    const idle = window.setInterval(() => {
      if (Date.now() - lastActive.current >= PIN_IDLE_MS) void lockCaja();
    }, 5_000);
    const beat = window.setInterval(() => {
      void supabase.auth.getSession().then(({ data }) => {
        const token = data.session?.access_token;
        if (!token) return;
        return fetch("/api/pos/pin", {
          method: "POST",
          headers: cajaAuthHeaders(token, true),
          body: JSON.stringify({ action: "actividad" }),
        }).then((res) => {
          if (res.status === 423) {
            clearCajaUnlockToken();
            setPinLocked(true);
          }
        }).catch(() => {});
      });
    }, 30_000);
    return () => {
      window.removeEventListener("pointerdown", mark);
      window.removeEventListener("keydown", mark);
      window.clearInterval(idle);
      window.clearInterval(beat);
    };
  }, [pinRequired, pinLocked, lockCaja, supabase]);

  const unlockCaja = useCallback(
    async (pin: string) => {
      setPinBusy(true);
      setPinError(null);
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) {
        setPinError("Sesión expirada. Volvé a entrar.");
        setPinBusy(false);
        return;
      }
      try {
        const res = await fetch("/api/pos/pin", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ action: "desbloquear", pin }),
        });
        const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; token?: string } | null;
        if (!res.ok || !body?.ok || !body.token) {
          setPinError(body?.error || "PIN incorrecto");
          if (res.status === 423) setPinBlocked(true);
          return;
        }
        saveCajaUnlockToken(body.token);
        setPinLocked(false);
        setPinBlocked(false);
        lastActive.current = Date.now();
      } catch {
        setPinError("Sin conexión con el servidor");
      } finally {
        setPinBusy(false);
      }
    },
    [supabase],
  );

  /* ---- Payment method names (id -> nombre) for proof verification ---- */
  useEffect(() => {
    let alive = true;
    supabase.auth.getSession().then(({ data }) => {
      const token = data.session?.access_token;
      if (!token || !alive) return;
      fetch("/api/pos/metodos-pago", { headers: cajaAuthHeaders(token) })
        .then((r) => r.json())
        .then((body) => {
          if (!alive || !body?.ok || !Array.isArray(body.metodos)) return;
          const map: Record<string, string> = {};
          for (const m of body.metodos as { id: string; nombre: string }[]) {
            map[m.id] = m.nombre;
          }
          setMetodoNames(map);
        })
        .catch(() => {});
      fetch("/api/pos/repartidores", { headers: cajaAuthHeaders(token) })
        .then((r) => r.json())
        .then((body) => {
          if (!alive || !body?.ok || !Array.isArray(body.repartidores)) return;
          setRepartidores(
            body.repartidores as { user_id: string; display_name: string | null; alcance_reparto?: string | null }[],
          );
        })
        .catch(() => {});
    });
    return () => {
      alive = false;
    };
  }, [supabase]);

  const loadPedidos = useCallback(async () => {
    const since = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    let { data, error: err } = await supabase
      .from("pedidos")
      .select(PEDIDO_COLUMNS)
      .gte("created_at", since)
      .order("created_at", { ascending: false });
    if (err) {
      const fallback = await supabase
        .from("pedidos")
        .select(PEDIDO_COLUMNS_LEGACY)
        .gte("created_at", since)
        .order("created_at", { ascending: false });
      data = fallback.data as typeof data;
      err = fallback.error;
    }

    if (err) {
      setError(ERROR_CARGA_PEDIDOS);
      setLoadingPedidos(false);
      return;
    }

    const rows = (data ?? []) as unknown as PosPedidoRow[];
    const incoming = rows.filter(
      (p) => (p.canal === "web" || p.canal === "mesa") && (p.estado === "nuevo" || p.estado === "ajuste_pendiente"),
    );
    if (!firstLoad.current && incoming.some((p) => !knownWebIds.current.has(p.id))) playPing();
    knownWebIds.current = new Set(incoming.map((p) => p.id));
    firstLoad.current = false;

    setError(null);
    setPedidos(rows);
    setLoadingPedidos(false);
  }, [supabase, playPing]);

  useEffect(() => {
    void loadPedidos();
  }, [loadPedidos]);

  const loadMesas = useCallback(async () => {
    const { data } = await supabase
      .from("mesas")
      .select("*")
      .eq("activa", true)
      .order("sort_order", { ascending: true })
      .order("numero", { ascending: true });
    if (data) setMesas(data as MesaRow[]);
  }, [supabase]);

  useEffect(() => {
    void loadMesas();
  }, [loadMesas]);

  useEffect(() => {
    let pedTimer: number | undefined;
    let mesaTimer: number | undefined;
    const schedulePedidos = () => {
      window.clearTimeout(pedTimer);
      pedTimer = window.setTimeout(() => void loadPedidos(), 350);
    };
    const scheduleMesas = () => {
      window.clearTimeout(mesaTimer);
      mesaTimer = window.setTimeout(() => void loadMesas(), 350);
    };
    const channel = supabase
      .channel("pos-pedidos")
      .on("postgres_changes", { event: "*", schema: "public", table: "pedidos" }, schedulePedidos)
      .on("postgres_changes", { event: "*", schema: "public", table: "mesas" }, scheduleMesas)
      .subscribe();
    const poll = window.setInterval(() => {
      if (!document.hidden) void loadPedidos();
    }, POLL_MS);
    const onVis = () => {
      if (!document.hidden) {
        void loadPedidos();
        void loadMesas();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearTimeout(pedTimer);
      window.clearTimeout(mesaTimer);
      document.removeEventListener("visibilitychange", onVis);
      void supabase.removeChannel(channel);
      window.clearInterval(poll);
    };
  }, [supabase, loadPedidos, loadMesas]);

  useEffect(() => {
    const t = window.setInterval(() => {
      if (!document.hidden) setNow(Date.now());
    }, 15_000);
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

  alReconectar.current = () => {
    void loadCatalog();
    void loadPedidos();
    void loadMesas();
  };

  /* ---- Actions ---- */

  const enviarDiferido = useCallback(
    async (item: PedidoEnCola): Promise<ResultadoEnvio> => {
      const { data, error: sessionError } = await supabase.auth.getSession();
      const session = data.session;
      if (!session?.access_token) {
        return sessionError && sessionError.name === "AuthRetryableFetchError"
          ? { ok: false, error: "Sin conexión con el servidor" }
          : { ok: false, error: "Sesión expirada. Volvé a entrar para enviar los pedidos.", status: 401 };
      }
      // La clave de idempotencia pertenece al usuario que tomó el pedido.
      if (session.user.id !== user.id) {
        return { ok: false, error: "La sesión cambió. Entrá con el usuario que tomó el pedido.", status: 401 };
      }
      const res = await fetchIdempotente("/api/pos/pedidos", {
        method: "POST",
        headers: cajaAuthHeaders(session.access_token, true),
        body: JSON.stringify(cuerpoEnvioDiferido(item)),
        signal: AbortSignal.timeout(20_000),
      }, { persistente: true, clave: item.clave });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.ok && typeof json.codigo === "string") return { ok: true, codigo: json.codigo };
      if (res.status === 423) {
        clearCajaUnlockToken();
        setPinRequired(true);
        setPinLocked(true);
      }
      // Una respuesta sin JSON viene de un intermediario, no de la aplicación.
      if (!json || typeof json.error !== "string") {
        return { ok: false, error: `No se pudo enviar (error ${res.status}). Se reintenta solo.` };
      }
      return {
        ok: false,
        error: json.error,
        status: res.status,
        totalActual: json.code === "total_cambio" && typeof json.total_actual === "number" ? json.total_actual : undefined,
      };
    },
    [supabase, user.id],
  );

  const colaPos = useColaPos({
    userId: user.id,
    conexion,
    pausada: pinRequired && pinLocked,
    enviar: enviarDiferido,
    onEnviados: (codigos) => {
      setFlash(codigos.length === 1 ? `Pedido guardado enviado: ${codigos[0]}` : `${codigos.length} pedidos guardados enviados`);
      void loadPedidos();
      void loadCatalog();
    },
  });

  const { refrescar: refrescarCola } = colaPos;
  const guardarEnCola = useCallback(
    (item: PedidoEnCola) => {
      const r = encolarPedido(user.id, item);
      if (r.ok) {
        refrescarCola();
        setFlash(item.incierto
          ? `No hubo confirmación. ${item.referencia} quedó guardado y se reenvía solo, sin duplicarse.`
          : `Pedido ${item.referencia} guardado en este dispositivo`);
      }
      return r;
    },
    [user.id, refrescarCola],
  );

  const catalogoCaja = useMemo(() => {
    if (!catalog || colaPos.cola.length === 0) return catalog;
    const reservado = stockReservado(colaPos.cola);
    return {
      ...catalog,
      items: catalog.items.map((i) => {
        const r = reservado.get(i.id);
        return r && i.stock != null ? { ...i, stock: Math.max(0, i.stock - r) } : i;
      }),
    };
  }, [catalog, colaPos.cola]);

  const createPedido = useCallback(
    async (payload: Record<string, unknown>, clave?: string) => {
      let token: string | undefined;
      try {
        const { data } = await supabase.auth.getSession();
        token = data.session?.access_token;
      } catch {
        return { ok: false as const, error: "No pudimos verificar la sesión. El borrador se conserva." };
      }
      if (!token) {
        if (!navigator.onLine) {
          informarConexion("offline");
          return { ok: false as const, error: "Sin conexión con el servidor", incierto: true };
        }
        return { ok: false as const, error: "Sesión expirada. Volvé a entrar." };
      }

      try {
        const res = await fetchIdempotente("/api/pos/pedidos", {
          method: "POST",
          headers: cajaAuthHeaders(token, true),
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(20_000),
        }, { persistente: true, clave });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.ok) {
          const incierto = res.status >= 500 || res.status === 408 || res.status === 429 || res.ok;
          if (res.status >= 500) informarConexion("offline");
          return {
            ok: false as const,
            error: json?.error || `Error ${res.status}. El borrador se conserva.`,
            incierto,
          };
        }
        informarConexion("online");
        void loadPedidos();
        return { ok: true as const, codigo: json.codigo as string, total: json.total as number };
      } catch {
        informarConexion("offline");
        return {
          ok: false as const,
          error: "No se pudo confirmar el envío. El borrador se conserva; reintentá el mismo pedido.",
          incierto: true,
        };
      }
    },
    [supabase, loadPedidos],
  );

  const setEstado = useCallback(
    async (pedido: PosPedidoRow, estado: PedidoEstado, motivo?: string) => {
      setBusyId(pedido.id);
      const patch: { estado: PedidoEstado; motivo?: string; devolver?: boolean } = { estado };
      if (motivo) patch.motivo = motivo;
      if (
        (estado === "cancelado" || estado === "no_disponible") &&
        pedido.pagado_at &&
        pedido.estado !== "cancelado" &&
        pedido.estado !== "no_disponible"
      ) {
        patch.devolver = window.confirm(
          `${pedido.codigo} ya está cobrado. ¿Se devuelve el dinero al cliente?\n\nAceptar registra la devolución. Cancelar conserva el cobro original.`,
        );
      }
      if (estado === "en_camino" && !pedido.repartidor_id) {
        setError("Asigná un repartidor antes de marcar En camino.");
        setBusyId(null);
        return;
      }
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) {
        setError("Sesión expirada. Volvé a entrar.");
        setBusyId(null);
        return;
      }
      try {
        const res = await fetchIdempotente("/api/pos/pedidos/estado", {
          method: "PATCH",
          headers: cajaAuthHeaders(token, true),
          body: JSON.stringify({ id: pedido.id, estado_anterior: pedido.estado, ...patch }),
        });
        const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
        if (!res.ok || !json?.ok) {
          setError(json?.error || "No pudimos actualizar el pedido. Reintentá.");
          if (res.status === 423) setPinLocked(true);
        } else {
          setPedidos((prev) => prev.map((p) => (p.id === pedido.id ? { ...p, estado } : p)));
          setFlash(`${pedido.codigo} → ${estado.replace(/_/g, " ")}`);
        }
      } catch {
        setError("Sin conexión al actualizar el pedido");
      }
      setBusyId(null);
    },
    [supabase],
  );

  const pedirAjuste = useCallback(
    async (
      pedido: PosPedidoRow,
      lineas: { index: number; motivo: string }[],
      marcarAgotados: boolean,
    ): Promise<{ ok: true; waUrl?: string } | { ok: false; error: string }> => {
      setBusyId(pedido.id);
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData.session?.access_token;
        if (!token) return { ok: false, error: "Sesión expirada" };
        const res = await fetchIdempotente("/api/pos/pedidos/ajuste", {
          method: "POST",
          headers: cajaAuthHeaders(token, true),
          body: JSON.stringify({
            id: pedido.id,
            lineas,
            marcar_agotados: marcarAgotados,
          }),
        });
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          error?: string;
          ajuste?: { lineas: { index: number; id: string; titulo: string; motivo: string }[] };
        } | null;
        if (!res.ok || !json?.ok) {
          return { ok: false, error: json?.error || `Error ${res.status}` };
        }
        setPedidos((prev) =>
          prev.map((p) =>
            p.id === pedido.id
              ? { ...p, estado: "ajuste_pendiente", ajuste_json: json.ajuste ?? p.ajuste_json }
              : p,
          ),
        );
        setFlash(`${pedido.codigo} → esperando cambio del cliente`);
        const phone = (pedido.telefono || "").replace(/\D/g, "");
        let waUrl: string | undefined;
        if (phone && json.ajuste?.lineas) {
          try {
            const { getStaffPortalUrl } = await import("../../lib/portalLinksClient");
            const portalUrl = await getStaffPortalUrl(supabase, pedido.codigo);
            const { buildAjusteWhatsAppText } = await import("../../lib/ajuste");
            const text = encodeURIComponent(
              buildAjusteWhatsAppText({
                codigo: pedido.codigo,
                portalUrl,
                lineas: json.ajuste.lineas,
              }),
            );
            waUrl = `https://wa.me/${phone}?text=${text}`;
          } catch {
            // The adjustment was saved; staff can still share the link from the order.
            setError("El ajuste se guardó, pero no pudimos obtener el enlace seguro. Reintentá desde el pedido.");
          }
        }
        return { ok: true, waUrl };
      } catch {
        return { ok: false, error: "Sin conexión con el servidor" };
      } finally {
        setBusyId(null);
      }
    },
    [supabase],
  );

  const cobrar = useCallback(
    async (rondas: PosPedidoRow[], metodo: MetodoPago, partes?: PartePago[]) => {
      const first = rondas[0];
      if (!first) return;
      setBusyId(first.id);
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) {
        setError("Sesión expirada. Volvé a entrar.");
        setBusyId(null);
        return;
      }
      const result = await cobrarStaffPedidos(
        token,
        rondas.map((p) => p.id),
        metodo,
        {
          total_esperado: Math.round(rondas.reduce((sum, p) => sum + Number(p.total_estimado), 0) * 100) / 100,
          ...(partes ? { partes } : {}),
        },
      );
      if (!result.ok) setError(result.error);
      else {
        const byId = new Map(result.cobrados.map((c) => [c.id, c]));
        setPedidos((prev) =>
          prev.map((p) => {
            const cobrado = byId.get(p.id);
            return cobrado
              ? { ...p, estado: cobrado.estado, metodo_pago: cobrado.metodo_pago, pagado_at: cobrado.pagado_at }
              : p;
          }),
        );
        setFlash(rondas.length > 1 ? `Mesa cobrada · ${rondas.length} rondas` : `${first.codigo} cobrado`);
      }
      setBusyId(null);
    },
    [supabase],
  );

  const transferirMesa = useCallback(
    async (rondas: PosPedidoRow[], mesaId: string) => {
      const first = rondas[0];
      if (!first) return;
      setBusyId(first.id);
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) {
        setError("Sesión expirada. Volvé a entrar.");
        setBusyId(null);
        return;
      }
      try {
        const res = await fetch("/api/pos/pedidos/mesa", {
          method: "PATCH",
          headers: cajaAuthHeaders(token, true),
          body: JSON.stringify({
            pedido_ids: rondas.map((p) => p.id),
            mesa_id: mesaId,
          }),
        });
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          mesa_id?: string;
          mesa?: string;
          error?: string;
        } | null;
        if (!res.ok || !json?.ok) {
          setError(json?.error || "No pudimos transferir la mesa.");
          if (res.status === 423) setPinLocked(true);
        } else {
          const movedSet = new Set(rondas.map((p) => p.id));
          setPedidos((prev) =>
            prev.map((p) =>
              movedSet.has(p.id)
                ? { ...p, mesa_id: json.mesa_id ?? mesaId, mesa: json.mesa ?? p.mesa }
                : p,
            ),
          );
          setFlash(`Transferido a Mesa ${json.mesa ?? ""}`.trim());
        }
      } catch {
        setError("Sin conexión al transferir la mesa.");
      }
      setBusyId(null);
    },
    [supabase],
  );

  const borrar = useCallback(
    async (pedido: PosPedidoRow, opciones?: OpcionesAnulacion) => {
      setBusyId(pedido.id);
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) {
        setError("Sesión expirada. Volvé a entrar.");
        setBusyId(null);
        return;
      }
      const result = await deleteStaffPedido(token, pedido.codigo, opciones);
      if (!result.ok) setError(result.error);
      else {
        setPedidos((prev) => prev.filter((p) => p.id !== pedido.id));
        setFlash(`${pedido.codigo} anulado`);
      }
      setBusyId(null);
    },
    [supabase],
  );

  const asignarRepartidor = useCallback(
    async (pedido: PosPedidoRow, repartidorId: string | null) => {
      setBusyId(pedido.id);
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) {
        setError("Sesión expirada. Volvé a entrar.");
        setBusyId(null);
        return;
      }
      try {
        const res = await fetch("/api/pos/repartidores", {
          method: "PATCH",
          headers: cajaAuthHeaders(token, true),
          body: JSON.stringify({ pedido_id: pedido.id, repartidor_id: repartidorId }),
        });
        const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
        if (!res.ok || !json?.ok) {
          setError(json?.error || "No pudimos asignar el repartidor");
        } else {
          setPedidos((prev) =>
            prev.map((p) => (p.id === pedido.id ? { ...p, repartidor_id: repartidorId } : p)),
          );
          const nombre =
            repartidores.find((r) => r.user_id === repartidorId)?.display_name || "repartidor";
          setFlash(repartidorId ? `${pedido.codigo} asignado a ${nombre}` : `${pedido.codigo} sin repartidor`);
        }
      } catch {
        setError("Sin conexión al asignar el repartidor");
      }
      setBusyId(null);
    },
    [supabase, repartidores],
  );

  const pasarARetiro = useCallback(
    async (pedido: PosPedidoRow) => {
      setBusyId(pedido.id);
      setError(null);
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) {
        setError("Sesión expirada. Volvé a entrar.");
        setBusyId(null);
        return;
      }
      try {
        const res = await fetchIdempotente("/api/pos/pedidos/retiro", {
          method: "POST",
          headers: cajaAuthHeaders(token, true),
          body: JSON.stringify({ pedido_id: pedido.id }),
        });
        const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
        if (!res.ok || !json?.ok) {
          setError(json?.error || "No pudimos pasar el pedido a retiro");
        } else {
          setPedidos((prev) =>
            prev.map((p) =>
              p.id === pedido.id
                ? { ...p, tipo: "pickup", retiro_tercero: true, reparto_modo: null, repartidor_id: null }
                : p,
            ),
          );
          setFlash(`${pedido.codigo} pasó a retiro`);
        }
      } catch {
        setError("Sin conexión al pasar el pedido a retiro");
      }
      setBusyId(null);
    },
    [supabase],
  );

  const signProof = useCallback(
    async (pedido: PosPedidoRow) => {
      if (!pedido.comprobante_url) return null;
      const { data, error: signErr } = await supabase.storage
        .from("payment-proofs")
        .createSignedUrl(pedido.comprobante_url, 300);
      if (signErr || !data?.signedUrl) {
        setError("No se pudo abrir el comprobante. Reintentá en unos segundos.");
        return null;
      }
      return data.signedUrl;
    },
    [supabase],
  );

  /* ---- Derived lists ---- */

  const webInbox = useMemo(() => {
    const rows = pedidos.filter(
      (p) =>
        (p.canal !== "pos" && p.canal !== "salon" && WEB_INBOX_ESTADOS.includes(p.estado)) ||
        isDespachoCaja(p) ||
        (!modulos.cocina && DESPACHO_CAJA_ESTADOS.includes(p.estado)),
    );
    return rows.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
  }, [pedidos, modulos.cocina]);
  const vistas = VIEWS.flatMap((v) => {
    if (v.id !== "web") return [v];
    if (!modulos.cocina) return [{ ...v, nav: "En curso", label: "Pedidos en curso" }];
    if (!modulos.pedidos_web && webInbox.length === 0 && view !== "web") return [];
    return [v];
  });
  const arqueoPanes = (
    [
      { id: "caja", label: "Arqueo", on: true },
      { id: "inventario", label: "Inventario", on: modulos.inventario },
      { id: "cliente", label: "Cliente", on: modulos.clientes },
    ] as const
  ).filter((p) => p.on);
  const cuentas = useMemo(
    () => pedidos.filter((p) => isCuentaAbierta(p.estado, p.canal, p.pagado_at)),
    [pedidos],
  );

  const counts: Record<View, number | null> = {
    caja: null,
    web: webInbox.length,
    cuentas: cuentas.length,
    arqueo: null,
  };

  const otherScreens = routesForRole(role).filter((r) => r !== "/pos");
  const navEntries: StaffNavEntry[] = [
    ...vistas.map((v) => ({
      kind: "link" as const,
      item: { id: v.id, label: v.nav, description: v.label, badge: counts[v.id] ?? undefined },
    })),
    ...(otherScreens.length
      ? [
          {
            kind: "group" as const,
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
      : []),
  ];
  const activeView = vistas.find((v) => v.id === view) ?? VIEWS[0];

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-[var(--color-bg)] text-white">
      <StaffHeader
        homeHref="/pos"
        eyebrow="Caja"
        nav={navEntries}
        sheetNav={navEntries.filter((entry) => entry.kind === "group")}
        activeId={view}
        onSelect={(id) => setView(id as View)}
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
            {pinRequired && (
              <StaffIconButton label="Bloquear caja" onClick={() => void lockCaja()}>
                <CariIcon name="lock" size={17} />
              </StaffIconButton>
            )}
            <StaffIconButton label="Salir" onClick={() => void logout()}>
              <CariIcon name="logout" size={17} />
            </StaffIconButton>
          </>
        }
      />

      <nav
        aria-label="Vistas de caja"
        className={`grid shrink-0 ${vistas.length === 3 ? "grid-cols-3" : "grid-cols-4"} border-b border-white/10 bg-[#0d0d0d] md:hidden`}
      >
        {vistas.map((v) => {
          const active = view === v.id;
          const badge = counts[v.id];
          return (
            <button
              key={v.id}
              type="button"
              onClick={() => setView(v.id)}
              aria-current={active ? "page" : undefined}
              className={`relative flex min-h-11 items-center justify-center gap-1 border-b-2 px-1.5 text-[12px] font-semibold transition ${
                active
                  ? "border-[var(--color-orange)] text-[var(--color-orange)]"
                  : "border-transparent text-white/65 hover:text-white"
              }`}
            >
              <span className="truncate">{v.nav}</span>
              {badge != null && badge > 0 && (
                <span className="inline-flex h-4 min-w-4 items-center justify-center bg-[var(--color-orange)] px-1 text-[10px] font-bold leading-none tabular-nums text-black">
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="mx-auto flex w-[var(--container-wide)] shrink-0 flex-col gap-2 pt-2 empty:hidden">
        <IndicadorConexion
          conexion={conexion}
          onCheck={() => void comprobar()}
          mensaje="Sin conexión. Podés seguir tomando pedidos; no cierres ni recargues la página."
        />
        <ColaSinConexion estado={colaPos} conexion={conexion} />
        <AvisoSuscripcion supabase={supabase} />
      </div>

      <div className="relative mx-auto flex min-h-0 w-[var(--container-wide)] flex-1 flex-col overflow-hidden">
        <h1 className="sr-only">{activeView.label}</h1>

        {((error && !(conexion === "offline" && error === ERROR_CARGA_PEDIDOS)) || flash) && (
          <div className="shrink-0 px-0 pt-2">
            {error && !(conexion === "offline" && error === ERROR_CARGA_PEDIDOS) && (
              <p className="border border-red-400/40 bg-red-500/10 px-3 py-2 text-[13px] text-red-200" role="alert">
                {error}
              </p>
            )}
            {flash && (
              <p className="border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-[13px] text-emerald-200" role="status">
                {flash}
              </p>
            )}
          </div>
        )}

        {catalog ? (
          <div className={`min-h-0 flex-1 overflow-hidden ${view === "caja" ? "flex flex-col" : "hidden"}`} aria-hidden={view !== "caja"}>
            <Register
              key={user.id}
              draftUserId={user.id}
              conexion={conexion}
              catalog={catalogoCaja ?? catalog}
              onEncolar={guardarEnCola}
              hayEnCola={colaPos.cola.some((i) => !requiereRevision(i))}
              mesas={modulos.salon ? mesas : SIN_MESAS}
              conDelivery={modulos.delivery}
              usdVes={usdVes}
              onSubmit={createPedido}
              onDone={(codigo) => setFlash(`Pedido ${codigo} registrado`)}
            />
          </div>
        ) : view === "caja" ? (
          catalogError ? (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
              <p className="text-[14px] text-red-200" role="alert">{catalogError}</p>
              <button
                type="button"
                onClick={() => void loadCatalog()}
                className="min-h-11 bg-[var(--color-orange)] px-5 text-[13px] font-bold text-black transition hover:bg-[var(--color-orange-soft)]"
              >
                Reintentar
              </button>
            </div>
          ) : (
            <PosRegisterSkeleton />
          )
        ) : null}

        {view === "web" && (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden py-3">
            {loadingPedidos ? (
              <PosCardsSkeleton />
            ) : (
              <WebOrders
                pedidos={webInbox}
                now={now}
                usdVes={usdVes}
                busyId={busyId}
                metodoNames={metodoNames}
                repartidores={repartidores}
                onEstado={setEstado}
                onCobrar={cobrar}
                onAjuste={pedirAjuste}
                onAssign={asignarRepartidor}
                onRetiro={pasarARetiro}
                onProof={signProof}
                onDelete={borrar}
              />
            )}
          </div>
        )}

        {view === "cuentas" && (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden py-3">
            {loadingPedidos ? (
              <PosCardsSkeleton />
            ) : (
              <OpenTabs
                pedidos={cuentas}
                mesas={modulos.salon ? mesas : SIN_MESAS}
                now={now}
                usdVes={usdVes}
                busyId={busyId}
                onCobrar={cobrar}
                onTransferMesa={transferirMesa}
                onDelete={borrar}
              />
            )}
          </div>
        )}

        {view === "arqueo" && (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden py-3">
            {arqueoPanes.length > 1 && <div
              role="tablist"
              aria-label="Secciones del arqueo"
              className={`mb-2 grid shrink-0 ${arqueoPanes.length === 2 ? "grid-cols-2" : "grid-cols-3"} gap-1.5 lg:hidden`}
            >
              {arqueoPanes.map((pane) => {
                const active = arqueoPane === pane.id;
                return (
                  <button
                    key={pane.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setArqueoPane(pane.id)}
                    className={`flex min-h-11 items-center justify-center border px-2 text-[13px] font-semibold transition ${
                      active
                        ? "border-[var(--color-orange)] bg-[var(--color-orange)] text-black"
                        : "border-white/15 bg-white/[0.03] text-white/75"
                    }`}
                  >
                    {pane.label}
                  </button>
                );
              })}
            </div>}
            <div className="staff-pos-split min-h-0 flex-1">
              <div
                className={
                  arqueoPane === "caja"
                    ? "flex min-h-0 flex-col overflow-hidden"
                    : "hidden min-h-0 flex-col overflow-hidden lg:flex"
                }
              >
                <CajaArqueo supabase={supabase} />
              </div>
              <div
                className={
                  arqueoPane === "caja"
                    ? "cari-scroll-ghost hidden min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain pr-1.5 lg:flex"
                    : "cari-scroll-ghost flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain pr-1.5"
                }
              >
                <RecibosRecientes pedidos={pedidos} usdVes={usdVes} />
                {modulos.inventario && (
                  <div className={arqueoPane === "cliente" ? "hidden lg:block" : "block"}>
                    <StockPanel supabase={supabase} />
                  </div>
                )}
                {modulos.clientes && (
                  <div className={arqueoPane === "inventario" ? "hidden lg:block" : "block"}>
                    <ClienteFicha supabase={supabase} />
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
      {pinRequired && pinLocked && (
        <CajaPinLock bloqueado={pinBlocked} error={pinError} busy={pinBusy} onUnlock={(pin) => void unlockCaja(pin)} />
      )}
    </div>
  );
}
