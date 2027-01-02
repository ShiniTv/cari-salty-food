import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { mediaFallback } from "../../lib/installation";
import { AvisoSuscripcion } from "../staff/EstadoConexion";
import { fetchIdempotente } from "../../lib/idempotenciaClient";
import { ROLE_LABELS } from "../../lib/roles";
import { type MenuCategory, type MenuItem } from "../../data/menu";
import { resolveMediaSrc } from "../../lib/img";
import { validateMediaFile } from "../../lib/mediaUpload";
import {
  Badge,
  Card,
  EmptyState,
  Icon,
  IconButton,
  MobileSplitView,
  PhotoPicker,
  Segmented,
  Spinner,
  Toggle,
} from "./ui";
import {
  CariIcon,
  StaffHeader,
  StaffIconButton,
  type StaffNavEntry,
} from "../staff/StaffHeader";
import { StaffAuthGate, type StaffSession } from "../staff/StaffAuthGate";
import {
  GmContabilidadSkeleton,
  GmMarcaSkeleton,
  GmPedidosSkeleton,
  GmRepartoSkeleton,
  GmSalesSkeleton,
  GmSplitPanelSkeleton,
} from "../ui/Skeletons";
import { ToastHost, useToasts } from "./Toast";
import { ConfirmDialog, type ConfirmRequest } from "./ConfirmDialog";
import { useModalLock } from "../../lib/useModalLock";
import type { EditableItem } from "./ItemEditModal";
import type { PaletteAction } from "./CommandPalette";
import { STAFF_LINKS, TAB_GROUPS, TAB_ITEMS, tabFromSearch, tabPermitida, type Tab } from "./tabs";
import { useStaffPermissions } from "../../lib/useStaffPermissions";
import { MenuSelect } from "./MenuSelect";
import { rutaStaffActiva, tabActiva } from "../../lib/modulos";
import { modulosCliente, useModulos } from "../../lib/useModulos";
import { parseModifierGroups } from "../../lib/modificadores";

const ItemEditModal = lazy(() => import("./ItemEditModal").then((m) => ({ default: m.ItemEditModal })));
const CommandPalette = lazy(() => import("./CommandPalette").then((m) => ({ default: m.CommandPalette })));
const PedidosDesk = lazy(() => import("./PedidosDesk").then((m) => ({ default: m.PedidosDesk })));
const RepartoPanel = lazy(() => import("./RepartoPanel").then((m) => ({ default: m.RepartoPanel })));
const SalesDashboard = lazy(() => import("./SalesDashboard").then((m) => ({ default: m.SalesDashboard })));
const UsuariosPanel = lazy(() => import("./UsuariosPanel").then((m) => ({ default: m.UsuariosPanel })));
const MesasPanel = lazy(() => import("./MesasPanel").then((m) => ({ default: m.MesasPanel })));
const ContabilidadPanel = lazy(() => import("./ContabilidadPanel").then((m) => ({ default: m.ContabilidadPanel })));
const InstalacionPanel = lazy(() => import("./InstalacionPanel").then((m) => ({ default: m.InstalacionPanel })));
const ModulosPanel = lazy(() => import("./ModulosPanel").then((m) => ({ default: m.ModulosPanel })));
const AuditoriaPanel = lazy(() => import("./AuditoriaPanel").then((m) => ({ default: m.AuditoriaPanel })));
const SuscripcionPanel = lazy(() => import("./SuscripcionPanel").then((m) => ({ default: m.SuscripcionPanel })));
const MetodosPagoPanel = lazy(() => import("./MetodosPagoPanel").then((m) => ({ default: m.MetodosPagoPanel })));
const CuponesPanel = lazy(() => import("./CuponesPanel").then((m) => ({ default: m.CuponesPanel })));
const MarcaPanel = lazy(() => import("./MarcaPanel").then((m) => ({ default: m.MarcaPanel })));
const CombosPanel = lazy(() => import("./CombosPanel").then((m) => ({ default: m.CombosPanel })));
const ClientesPanel = lazy(() => import("./ClientesPanel").then((m) => ({ default: m.ClientesPanel })));
const RecetasPanel = lazy(() => import("./RecetasPanel").then((m) => ({ default: m.RecetasPanel })));

function toEditable(item: MenuItem): EditableItem {
  return {
    id: item.id,
    title: item.title,
    description: item.description,
    price: item.price,
    category: item.category,
    disponible: item.disponible !== false,
    stock: typeof item.stock === "number" ? item.stock : null,
    destacado: !!item.destacado,
    nuevo: !!item.nuevo,
    modificadores: item.modificadores ? structuredClone(item.modificadores) : [],
  };
}
import {
  DAY_OPTIONS,
  formatOpeningHours,
  getOpenStatus,
  parseOpeningHoursParts,
  type DayCode,
} from "../../lib/hours";

type MediaRow = {
  id: string;
  path: string;
  public_url: string;
  kind: "image" | "video";
  alt: string | null;
  created_at: string;
};

type PromoRow = {
  id: string;
  titulo: string;
  copy: string | null;
  imagen_url: string | null;
  descuento_pct: number | null;
  activo: boolean;
  starts_at: string | null;
  ends_at: string | null;
  orden: number;
};

type ContentRow = {
  section_key: string;
  field_key: string;
  value_text: string | null;
};

type ResenaRow = {
  id: string;
  autor: string;
  texto: string;
  estrellas: number;
  destacado: boolean;
  activo: boolean;
  created_at: string;
};

function toLocalItems(
  rows: {
    id: string;
    categoria: string;
    titulo: string;
    descripcion: string | null;
    imagen_url: string | null;
    media_id?: string | null;
    precio: number;
    disponible: boolean;
    stock?: number | null;
    orden: number;
    destacado: boolean;
    nuevo: boolean;
    modificadores?: unknown;
    media_assets?: { public_url: string } | { public_url: string }[] | null;
  }[],
  mediaUrlById?: Map<string, string>,
): MenuItem[] {
  return rows.map((r) => {
    const joinedMedia = Array.isArray(r.media_assets) ? r.media_assets[0] : r.media_assets;
    const mods = parseModifierGroups(r.modificadores);
    return {
      id: r.id,
      category: r.categoria as MenuItem["category"],
      title: r.titulo,
      description: r.descripcion || "",
      price: Number(r.precio),
      image:
        joinedMedia?.public_url ||
        (r.media_id && mediaUrlById?.get(r.media_id)) ||
        r.imagen_url ||
        undefined,
      mediaId: r.media_id || undefined,
      disponible: r.disponible,
      stock: typeof r.stock === "number" ? r.stock : null,
      orden: r.orden,
      destacado: r.destacado,
      nuevo: r.nuevo,
      ...(mods.length > 0 ? { modificadores: mods } : {}),
    };
  });
}

/* ------------------------------------------------------------------ */
/* Tabs                                                                */
/* ------------------------------------------------------------------ */

const compactField =
  "w-full rounded-none border border-white/10 bg-[var(--color-bg)]/40 px-3 py-2 text-base text-white placeholder:text-[var(--color-muted)] transition [appearance:none] focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:text-[13px]";

const SITE_PHOTOS: { key: string; label: string; apartado: string; fallback: string }[] = [
  { key: "hero_bg", label: "Fondo del hero", apartado: "Inicio", fallback: "/media/hero-bg.avif" },
  { key: "nosotros_hero", label: "Hero nosotros", apartado: "Nosotros", fallback: "/media/burger-duo.jpg" },
  { key: "nosotros_cocina", label: "Nuestra cocina", apartado: "Nosotros", fallback: "/media/burger-hands.jpg" },
  { key: "nosotros_mesa", label: "Para la mesa", apartado: "Nosotros", fallback: "/media/food-3.jpg" },
  { key: "social_1", label: "Galería 1", apartado: "Inicio · Comunidad", fallback: "/media/burger-duo.jpg" },
  { key: "social_2", label: "Galería 2", apartado: "Inicio · Comunidad", fallback: "/media/burger-close.jpg" },
  { key: "social_3", label: "Galería 3", apartado: "Inicio · Comunidad", fallback: "/media/food-3.jpg" },
  { key: "social_4", label: "Galería 4", apartado: "Inicio · Comunidad", fallback: "/media/burger-bacon.jpg" },
];

const CAT_PHOTO_FALLBACK: Record<string, string> = {
  burgers: "/media/burger-bacon.jpg",
  salchipapas: "/media/food-1.jpg",
  hotdogs: "/media/food-4.jpg",
  especial: "/media/food-2.jpg",
  raciones: "/media/food-3.jpg",
  extras: "/media/food-5.jpg",
  bebidas: "/media/food-6.jpg",
};

const CAT_TAGLINES: Record<string, string> = {
  burgers: "Las reinas del menú",
  salchipapas: "Para compartir",
  hotdogs: "Estilo callejero",
  especial: "Sabor inigualable",
  raciones: "Para la mesa",
  extras: "Sumá un plus",
  bebidas: "Bien frías",
};

const CONTENT_LABELS: Record<string, string> = {
  "contacto.horarios": "Horarios (contacto)",
  "contacto.zonas_delivery": "Zonas de delivery",
  "ops.horario": "Horario del checkout",
  "home.tagline": "Tagline del home",
  "home.slogan": "Slogan",
  "pago.titular": "Titular",
  "pago.pago_movil": "Pago móvil",
  "pago.banco": "Banco",
  "pago.instrucciones": "Instrucciones de pago",
};

function promoStatus(p: PromoRow): { label: string; tone: "green" | "blue" | "red" | "neutral" } {
  if (!p.activo) return { label: "Inactiva", tone: "neutral" };
  const now = Date.now();
  if (p.starts_at && new Date(p.starts_at).getTime() > now) return { label: "Próxima", tone: "blue" };
  if (p.ends_at && new Date(p.ends_at).getTime() < now) return { label: "Vencida", tone: "red" };
  return { label: "Activa", tone: "green" };
}

function formatPromoRange(p: { starts_at: string | null; ends_at: string | null }): string {
  const fmt = (iso: string) =>
    new Date(iso).toLocaleDateString("es", { day: "2-digit", month: "short" });
  const from = p.starts_at ? fmt(p.starts_at) : null;
  const to = p.ends_at ? fmt(p.ends_at) : null;
  if (from && to) return `${from} – ${to}`;
  if (from) return `desde ${from}`;
  if (to) return `hasta ${to}`;
  return "Sin fechas";
}

function PromoBannerPreview({
  titulo,
  copy,
  descuento,
}: {
  titulo: string;
  copy: string;
  descuento: number;
}) {
  return (
    <div className="flex flex-col bg-[var(--color-orange)] px-3 py-3 text-center text-black">
      <span className="text-[9px] font-bold uppercase tracking-[0.18em] text-black/55">Promo</span>
      <p className="font-display mt-1 text-[13px] uppercase leading-none tracking-tight">
        {titulo || "Título de la promo"}
      </p>
      {copy ? <p className="mt-1.5 line-clamp-2 text-[11px] leading-snug text-black/65">{copy}</p> : null}
      {descuento > 0 ? (
        <p className="font-display mt-1.5 text-[15px] leading-none">-{descuento}%</p>
      ) : null}
      <span className="mt-2 inline-flex h-7 items-center justify-center self-center bg-black px-3 text-[10px] font-semibold uppercase tracking-wide text-white">
        Pedir ahora
      </span>
    </div>
  );
}

function StarPick({
  value,
  onChange,
  label,
  size = 15,
}: {
  value: number;
  onChange?: (n: number) => void;
  label: string;
  size?: number;
}) {
  const n = Math.min(5, Math.max(1, value || 5));
  return (
    <div role={onChange ? "group" : "img"} aria-label={label} className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((i) => {
        const filled = i <= n;
        const cls = filled ? "text-[var(--color-orange)]" : "text-white/20";
        if (!onChange) {
          return (
            <span key={i} className={cls} aria-hidden="true">
              <CariIcon name="star" size={size} />
            </span>
          );
        }
        return (
          <button
            key={i}
            type="button"
            onClick={() => onChange(i)}
            aria-label={`${i} ${i === 1 ? "estrella" : "estrellas"}`}
            aria-pressed={i === n}
            className={`${cls} transition hover:text-[var(--color-orange)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]`}
          >
            <CariIcon name="star" size={size} />
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Panel skeleton (initial load)                                       */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */

export function GmApp({ session }: { session?: StaffSession } = {}) {
  if (session) return <GmWorkspace session={session} />;
  return (
    <StaffAuthGate route="/gm" allowMagicLink>
      {(s) => <GmWorkspace session={s} />}
    </StaffAuthGate>
  );
}

function GmWorkspace({ session }: { session: StaffSession }) {
  const { supabase, user, role, displayName, logout } = session;
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState("");
  const modulos = useModulos();
  const permisos = useStaffPermissions(supabase);
  const [tabElegida, setTab] = useState<Tab>(() =>
    typeof window === "undefined" ? "pedidos" : tabFromSearch(window.location.search),
  );
  const tab: Tab = tabActiva(modulos, tabElegida) ? tabElegida : "modulos";
  const [pedidoFocus, setPedidoFocus] = useState<string | null>(null);
  const [marcaDirty, setMarcaDirty] = useState(false);
  const [atajosOpen, setAtajosOpen] = useState(false);
  const selectTab = useCallback((next: Tab) => {
    if (!tabActiva(modulosCliente(), next)) return;
    if (marcaDirty && next !== "marca") {
      const ok = window.confirm("Hay cambios de marca sin guardar. ¿Salir igual?");
      if (!ok) return;
      setMarcaDirty(false);
    }
    setTab(next);
    const url = new URL(window.location.href);
    if (url.searchParams.get("tab") === next) return;
    url.searchParams.set("tab", next);
    window.history.pushState({ tab: next }, "", url);
  }, [marcaDirty]);

  useEffect(() => {
    const onPop = () => setTab(tabFromSearch(window.location.search));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const [pedidosPendientes, setPedidosPendientes] = useState(0);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [media, setMedia] = useState<MediaRow[]>([]);
  const [promos, setPromos] = useState<PromoRow[]>([]);
  const [promosView, setPromosView] = useState<"promos" | "cupones">("promos");
  const [resenas, setResenas] = useState<ResenaRow[]>([]);
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [pendingCatPhotos, setPendingCatPhotos] = useState<
    Record<string, { file: File; previewUrl: string } | null>
  >({});
  const [catSaving, setCatSaving] = useState(false);
  const catInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const catPreviewUrlsRef = useRef<Set<string>>(new Set());
  const [content, setContent] = useState<ContentRow[]>([
    { section_key: "contacto", field_key: "horarios", value_text: "Consulta horarios por WhatsApp o Instagram" },
    { section_key: "contacto", field_key: "zonas_delivery", value_text: "Consultar por WhatsApp al pedir" },
    { section_key: "ops", field_key: "horario", value_text: "Mo-Su 17:00-23:00" },
    { section_key: "ops", field_key: "cerrado", value_text: "0" },
    { section_key: "home", field_key: "tagline", value_text: "Creadores de las burgers #1 de la ciudad" },
    { section_key: "home", field_key: "slogan", value_text: "Aquí serás un poco FELIZ" },
  ]);
  const [newItem, setNewItem] = useState({
    id: "",
    titulo: "",
    categoria: "burgers",
    precio: 5,
    descripcion: "",
    imagen: "",
  });
  const [newPromo, setNewPromo] = useState({
    titulo: "",
    copy: "",
    descuento_pct: 0,
    activo: true,
    starts_at: "",
    ends_at: "",
  });
  const [newResena, setNewResena] = useState({
    autor: "",
    texto: "",
    estrellas: 5,
    destacado: false,
    activo: true,
  });

  // UX state
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);
  const [editItem, setEditItem] = useState<EditableItem | null>(null);
  const [editPromo, setEditPromo] = useState<PromoRow | null>(null);
  const [editResena, setEditResena] = useState<ResenaRow | null>(null);
  const [zoomMedia, setZoomMedia] = useState<MediaRow | null>(null);
  const [savingIds, setSavingIds] = useState<Set<string>>(new Set());
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [previewMode, setPreviewMode] = useState<"mobile" | "desktop">("desktop");
  const [itemErrors, setItemErrors] = useState<{ titulo?: string; precio?: string }>({});
  const [promoErrors, setPromoErrors] = useState<{ titulo?: string }>({});
  const [resenaErrors, setResenaErrors] = useState<{ autor?: string; texto?: string }>({});
  const [catalogSearch, setCatalogSearch] = useState("");
  const [catalogCategory, setCatalogCategory] = useState("burgers");
  const [menuKind, setMenuKind] = useState<"item" | "combo">("item");
  const [catalogCatOpen, setCatalogCatOpen] = useState(false);
  const [mediaSearch, setMediaSearch] = useState("");
  const [mediaAlt, setMediaAlt] = useState("");
  const [mediaHasMore, setMediaHasMore] = useState(false);
  const [mediaUploading, setMediaUploading] = useState(false);
  const [accionesItemId, setAccionesItemId] = useState<string | null>(null);
  const [mediaDragOver, setMediaDragOver] = useState(false);
  const newTitleRef = useRef<HTMLInputElement>(null);
  const catalogCatTriggerRef = useRef<HTMLButtonElement | null>(null);
  const catalogCatDialogRef = useRef<HTMLDivElement | null>(null);
  const zoomDialogRef = useRef<HTMLDivElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const { toasts, dismiss, success, error } = useToasts();

  useEffect(() => {
    const last = toasts[toasts.length - 1];
    if (last && last.kind === "success") setLastSavedAt(Date.now());
  }, [toasts]);

  const activeTab = TAB_ITEMS.find((t) => t.id === tab)!;

  const markSaving = (id: string, on: boolean) =>
    setSavingIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  /* ---- Load remote data (checks Supabase errors explicitly) ---- */
  const loadAll = useCallback(async () => {
    setRefreshing(true);
    try {
      const [itemsRes, contentRes, mediaRes, promosRes, catsRes, resenasRes] = await Promise.all([
        supabase.from("items").select("*, media_assets(public_url)").order("orden"),
        supabase.from("site_content").select("section_key, field_key, value_text"),
        supabase.from("media_assets").select("*").order("created_at", { ascending: false }).range(0, 59),
        supabase.from("promotions").select("*").order("orden"),
        supabase.from("categorias").select("id, nombre, orden").order("orden"),
        supabase
          .from("resenas")
          .select("*")
          .order("destacado", { ascending: false })
          .order("created_at", { ascending: false }),
      ]);

      const queryErr =
        itemsRes.error ||
        contentRes.error ||
        mediaRes.error ||
        promosRes.error ||
        catsRes.error ||
        resenasRes.error;

      if (itemsRes.data) {
        const mediaUrlById = new Map((mediaRes.data || []).map((m) => [m.id, m.public_url]));
        setItems(toLocalItems(itemsRes.data, mediaUrlById));
      }
      if (contentRes.data?.length) {
        setContent(contentRes.data as ContentRow[]);
      }
      if (mediaRes.data) {
        setMedia(mediaRes.data as MediaRow[]);
        setMediaHasMore(mediaRes.data.length === 60);
      }
      if (promosRes.data) setPromos(promosRes.data as PromoRow[]);
      if (resenasRes.data) setResenas(resenasRes.data as ResenaRow[]);
      if (catsRes.data) {
        setCategories(
          catsRes.data.map((c) => ({ id: c.id as MenuCategory["id"], nombre: c.nombre, orden: c.orden })),
        );
      }
      setLoadError(queryErr ? queryErr.message || "No pudimos cargar algunos datos del panel." : "");
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Error cargando datos.");
    } finally {
      setRefreshing(false);
      setCatalogLoaded(true);
    }
  }, [supabase]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  /* ---- Sidebar badge: PedidosDesk only mounts on its own tab, so count here ---- */
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const count = async () => {
      if (document.hidden) return;
      const { count: n } = await supabase
        .from("pedidos")
        .select("id", { count: "exact", head: true })
        .in("estado", ["nuevo", "esperando_pago", "pago_en_revision", "pagado"]);
      setPedidosPendientes(n ?? 0);
    };
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void count(), 350);
    };
    void count();
    const channel = supabase
      .channel("gm-pedidos-count")
      .on("postgres_changes", { event: "*", schema: "public", table: "pedidos" }, schedule)
      .subscribe();
    const onVisible = () => {
      if (!document.hidden) void count();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      void supabase.removeChannel(channel);
    };
  }, [supabase]);

  /* ---- Keyboard shortcuts (ignore while typing) ---- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "m") selectTab("menu");
      else if (k === "o") selectTab("pedidos");
      else if (k === "d") selectTab("reparto");
      else if (k === "s") selectTab("salon");
      else if (k === "v") selectTab("ventas");
      else if (k === "p") selectTab("promos");
      else if (k === "b") selectTab("marca");
      else if (k === "i") selectTab("media");
      else if (k === "r") selectTab("reseñas");
      else if (k === "c") selectTab("contenido");
      else if (k === "e") selectTab("equipo");
      else if (k === "k") selectTab("contabilidad");
      else if (k === "u") selectTab("auditoria");
      else if (k === "h") selectTab("modulos");
      else if (k === "g") selectTab("pagos");
      else if (k === "n") {
        selectTab("menu");
        requestAnimationFrame(() => newTitleRef.current?.focus());
      } else if (e.key === "?") {
        setAtajosOpen(true);
      }
    };
    const onCmdK = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keydown", onCmdK);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keydown", onCmdK);
    };
  }, [selectTab]);

  useEffect(() => {
    return () => {
      catPreviewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      catPreviewUrlsRef.current.clear();
    };
  }, []);

  useModalLock({
    open: catalogCatOpen,
    containerRef: catalogCatDialogRef,
    onClose: () => setCatalogCatOpen(false),
  });

  useModalLock({
    open: Boolean(zoomMedia),
    containerRef: zoomDialogRef,
    onClose: () => setZoomMedia(null),
  });

  const catalogCategoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of items) {
      counts[item.category] = (counts[item.category] ?? 0) + 1;
    }
    return counts;
  }, [items]);

  const catalogSections = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return categories.map((cat) => {
      const list = items
        .filter((i) => i.category === cat.id)
        .filter((i) => (q ? i.title.toLowerCase().includes(q) : true))
        .sort((a, b) => a.orden - b.orden);
      return { cat, list, total: items.filter((i) => i.category === cat.id).length };
    }).filter((section) => {
      if (q) return section.list.length > 0;
      return section.cat.id === catalogCategory;
    });
  }, [items, categories, catalogSearch, catalogCategory]);

  const activeCatalogCategory = categories.find((c) => c.id === catalogCategory) ?? categories[0] ?? {
    id: catalogCategory as MenuCategory["id"],
    nombre: "Categoría",
    orden: 0,
  };

  const mediaVisible = useMemo(() => {
    const q = mediaSearch.trim().toLowerCase();
    if (!q) return media;
    return media.filter((m) => (m.alt || m.path).toLowerCase().includes(q));
  }, [media, mediaSearch]);

  /* ---- Items: patch (optimistic + rollback + toast) ---- */
  async function editarItem(
    itemId: string,
    patch: Record<string, unknown>,
    stock?: { value: number | null; previous: number | null },
  ): Promise<{ error: { message: string } | null }> {
    if (!supabase) return { error: { message: "Backend no configurado" } };
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return { error: { message: "Sesión expirada. Volvé a entrar." } };
      const res = await fetchIdempotente("/api/gm/items", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          item_id: itemId,
          patch,
          ...(stock ? { stock: stock.value, stock_anterior: stock.previous } : {}),
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        stock?: number | null;
        disponible?: boolean;
      } | null;
      if (!res.ok || !body?.ok) {
        return { error: { message: body?.error || "No pudimos guardar el producto" } };
      }
      setItems((prev) =>
        prev.map((i) =>
          i.id === itemId ? { ...i, stock: body.stock ?? null, disponible: body.disponible ?? i.disponible } : i,
        ),
      );
      return { error: null };
    } catch {
      return { error: { message: "Sin conexión con el servidor" } };
    }
  }

  async function saveItemPatch(item: MenuItem, patch: Partial<MenuItem>) {
    if (!supabase) return;
    const original = item;
    const next = { ...item, ...patch };
    setItems((prev) => prev.map((i) => (i.id === item.id ? next : i)));
    markSaving(item.id, true);
    const cambios: Record<string, unknown> = {};
    if ("title" in patch) cambios.titulo = next.title;
    if ("description" in patch) cambios.descripcion = next.description;
    if ("price" in patch) cambios.precio = next.price;
    if ("disponible" in patch) {
      cambios.disponible = next.disponible !== false;
      cambios.disponible_manual = next.disponible !== false;
    }
    if ("destacado" in patch) cambios.destacado = !!next.destacado;
    if ("nuevo" in patch) cambios.nuevo = !!next.nuevo;
    if ("image" in patch) cambios.imagen_url = next.image || null;
    if ("mediaId" in patch) cambios.media_id = next.mediaId || null;
    const { error: err } = await editarItem(
      item.id,
      cambios,
      "stock" in patch ? { value: next.stock ?? null, previous: original.stock ?? null } : undefined,
    );
    markSaving(item.id, false);
    if (err) {
      setItems((prev) => prev.map((i) => (i.id === original.id ? original : i)));
      error(`No se guardó «${next.title}»: ${err.message}`);
    } else {
      success(`Guardado: ${next.title}`);
    }
  }

  async function saveItemFull(draft: EditableItem) {
    if (!supabase) return;
    const original = editItem;
    if (!original || original.id !== draft.id) return;
    const cambios: Record<string, unknown> = {};
    if (draft.title !== original.title) cambios.titulo = draft.title;
    if (draft.description !== original.description) cambios.descripcion = draft.description;
    if (draft.price !== original.price) cambios.precio = draft.price;
    if (draft.category !== original.category) cambios.categoria = draft.category;
    if (draft.disponible !== original.disponible) {
      cambios.disponible = draft.disponible;
      cambios.disponible_manual = draft.disponible;
    }
    if (draft.destacado !== original.destacado) cambios.destacado = draft.destacado;
    if (draft.nuevo !== original.nuevo) cambios.nuevo = draft.nuevo;
    if (JSON.stringify(draft.modificadores) !== JSON.stringify(original.modificadores)) {
      cambios.modificadores = draft.modificadores;
    }
    const stockChanged = (draft.stock ?? null) !== (original.stock ?? null);
    const { error: err } = await editarItem(
      draft.id,
      cambios,
      stockChanged ? { value: draft.stock ?? null, previous: original.stock ?? null } : undefined,
    );
    if (err) {
      error(`No se guardó «${draft.title}»: ${err.message}`);
      return;
    }
    setItems((prev) => prev.map((i) => (i.id === draft.id ? { ...i, ...draft } : i)));
    setEditItem(null);
    success("Ítem actualizado");
  }

  async function createItem(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!supabase) return;
    const errs: typeof itemErrors = {};
    if (!newItem.titulo.trim()) errs.titulo = "Ingresá un título";
    if (!(newItem.precio > 0)) errs.precio = "El precio debe ser mayor a 0";
    setItemErrors(errs);
    if (Object.keys(errs).length) return;
    const id = newItem.id || newItem.titulo.toLowerCase().replace(/\s+/g, "-").slice(0, 40);
    const { error: err } = await supabase.from("items").insert({
      id,
      categoria: newItem.categoria,
      titulo: newItem.titulo,
      descripcion: newItem.descripcion,
      precio: newItem.precio,
      imagen_url: newItem.imagen || null,
      orden: items.filter((i) => i.category === newItem.categoria).length + 1,
      disponible: true,
      destacado: false,
      nuevo: true,
    });
    if (err) {
      error(`No se creó el ítem: ${err.message}`);
      return;
    }
    success(`Ítem creado: ${newItem.titulo}`);
    setCatalogCategory(newItem.categoria);
    setCatalogSearch("");
    setNewItem({ id: "", titulo: "", categoria: "burgers", precio: 5, descripcion: "", imagen: "" });
    await loadAll();
  }

  async function restoreItem(item: MenuItem) {
    if (!supabase) return;
    const { error: err } = await supabase.from("items").insert({
      id: item.id,
      categoria: item.category,
      titulo: item.title,
      descripcion: item.description,
      precio: item.price,
      imagen_url: item.image || null,
      media_id: item.mediaId || null,
      orden: item.orden,
      disponible: item.disponible !== false,
      destacado: !!item.destacado,
      nuevo: !!item.nuevo,
    });
    if (err) {
      error(`No se pudo deshacer: ${err.message}`);
      return;
    }
    setItems((prev) => [...prev, item].sort((a, b) => a.orden - b.orden));
    success("Ítem restaurado");
  }

  function askDeleteItem(item: MenuItem) {
    setConfirmReq({
      title: "Eliminar ítem",
      message: `¿Eliminar «${item.title}»? Podrás deshacerlo durante unos segundos.`,
      confirmLabel: "Eliminar",
      danger: true,
      onConfirm: async () => {
        if (!supabase) throw new Error("confirm-failed");
        const { error: err } = await supabase.from("items").delete().eq("id", item.id);
        if (err) {
          error("No se pudo eliminar el ítem. Reintentá.");
          throw new Error("confirm-failed");
        }
        setItems((prev) => prev.filter((i) => i.id !== item.id));
        success(`«${item.title}» eliminado`, {
          label: "Deshacer",
          onAction: () => void restoreItem(item),
        });
      },
    });
  }

  async function duplicateItem(item: MenuItem) {
    if (!supabase) return;
    const copyId = `${item.id}-copia-${Date.now().toString(36)}`;
    const { error: err } = await supabase.from("items").insert({
      id: copyId,
      categoria: item.category,
      titulo: `${item.title} (copia)`,
      descripcion: item.description,
      precio: item.price,
      imagen_url: item.image || null,
      media_id: item.mediaId || null,
      orden: items.filter((i) => i.category === item.category).length + 1,
      disponible: item.disponible !== false,
      destacado: false,
      nuevo: true,
    });
    if (err) {
      error(`No se pudo duplicar: ${err.message}`);
      return;
    }
    success("Ítem duplicado");
    await loadAll();
  }

  async function moveItem(item: MenuItem, dir: "up" | "down") {
    if (!supabase) return;
    const list = items.filter((i) => i.category === item.category).sort((a, b) => a.orden - b.orden);
    const idx = list.findIndex((i) => i.id === item.id);
    const swapIdx = dir === "up" ? idx - 1 : idx + 1;
    if (idx < 0 || swapIdx < 0 || swapIdx >= list.length) return;
    const a = list[idx];
    const b = list[swapIdx];
    const newA = { ...a, orden: b.orden };
    const newB = { ...b, orden: a.orden };
    setItems((prev) => prev.map((i) => (i.id === newA.id ? newA : i.id === newB.id ? newB : i)));
    const [{ error: e1 }, { error: e2 }] = await Promise.all([
      supabase.from("items").update({ orden: newA.orden, updated_at: new Date().toISOString() }).eq("id", newA.id),
      supabase.from("items").update({ orden: newB.orden, updated_at: new Date().toISOString() }).eq("id", newB.id),
    ]);
    if (e1 || e2) {
      error("No se pudo reordenar");
      await loadAll();
    }
  }

  /* ---- Command palette actions ---- */
  function handlePaletteAction(action: PaletteAction) {
    if (action.kind === "item") {
      selectTab("menu");
      setEditItem(toEditable(action.item));
    } else if (action.kind === "promo") {
      selectTab("promos");
      const p = promos.find((x) => x.id === action.promoId);
      if (p) setEditPromo(p);
    } else if (action.kind === "category") {
      selectTab("menu");
      requestAnimationFrame(() => {
        document.getElementById(action.category)?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    } else if (action.kind === "pedido") {
      setPedidoFocus(action.codigo);
      selectTab("pedidos");
    } else {
      selectTab(action.tab);
    }
  }

  const lookupPedido = useCallback(
    async (codigo: string) => {
      const { data } = await supabase
        .from("pedidos")
        .select("codigo, nombre_cliente")
        .eq("codigo", codigo)
        .maybeSingle();
      if (!data?.codigo) return null;
      return { codigo: data.codigo, nombre: data.nombre_cliente };
    },
    [supabase],
  );

  /* ---- Media ---- */
  async function uploadMedia(file: File, alt = "") {
    if (!alt.trim()) {
      error("Escribí un texto alternativo antes de subir.");
      return;
    }
    if (!supabase || !user) return;
    const check = validateMediaFile(file);
    if (!check.ok) {
      error(check.error);
      return;
    }
    const ext = check.ext;
    const path = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
    const kind = file.type.startsWith("video/") ? "video" : "image";
    const { error: upErr } = await supabase.storage.from("menu-media").upload(path, file, {
      cacheControl: "3600",
      upsert: false,
      contentType: file.type,
    });
    if (upErr) {
      error(upErr.message);
      return;
    }
    const { data: pub } = supabase.storage.from("menu-media").getPublicUrl(path);
    const { error: insErr } = await supabase.from("media_assets").insert({
      path,
      public_url: pub.publicUrl,
      kind,
      alt: alt || file.name,
      bytes: file.size,
      created_by: user.id,
    });
    if (insErr) {
      error(insErr.message);
      return;
    }
    success("Archivo subido");
    await loadAll();
  }

  async function loadMoreMedia() {
    if (!supabase) return;
    const from = media.length;
    const { data, error: err } = await supabase
      .from("media_assets")
      .select("*")
      .order("created_at", { ascending: false })
      .range(from, from + 59);
    if (err) {
      error("No se pudieron cargar más archivos");
      return;
    }
    const rows = (data ?? []) as MediaRow[];
    setMedia((prev) => [...prev, ...rows]);
    setMediaHasMore(rows.length === 60);
  }

  async function handleMediaFiles(files: FileList | File[]) {
    const list = Array.from(files);
    if (!list.length) return;
    setMediaUploading(true);
    try {
      for (const file of list) await uploadMedia(file, mediaAlt.trim());
    } finally {
      setMediaUploading(false);
    }
  }

  function askDeleteMedia(row: MediaRow) {
    setConfirmReq({
      title: "Eliminar archivo",
      message: `¿Borrar «${row.alt || row.path}»? No se puede deshacer (se elimina del almacenamiento).`,
      confirmLabel: "Eliminar",
      danger: true,
      onConfirm: async () => {
        if (!supabase) throw new Error("confirm-failed");
        await supabase.storage.from("menu-media").remove([row.path]);
        const { error: err } = await supabase.from("media_assets").delete().eq("id", row.id);
        if (err) {
          error("No se pudo eliminar el archivo. Reintentá.");
          throw new Error("confirm-failed");
        }
        setMedia((prev) => prev.filter((m) => m.id !== row.id));
        success("Archivo eliminado");
      },
    });
  }

  async function changeItemPhoto(item: MenuItem, file: File) {
    if (!supabase || !user) return;
    const check = validateMediaFile(file);
    if (!check.ok) {
      error(check.error);
      return;
    }
    markSaving(item.id, true);
    const ext = check.ext;
    const path = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
    const { error: upErr } = await supabase.storage.from("menu-media").upload(path, file, {
      cacheControl: "3600",
      upsert: false,
      contentType: file.type,
    });
    if (upErr) {
      markSaving(item.id, false);
      error(upErr.message);
      return;
    }
    const { data: pub } = supabase.storage.from("menu-media").getPublicUrl(path);
    const { data: asset, error: assetErr } = await supabase
      .from("media_assets")
      .insert({
        path,
        public_url: pub.publicUrl,
        kind: "image",
        alt: file.name,
        bytes: file.size,
        created_by: user.id,
      })
      .select("id")
      .single();
    if (assetErr || !asset) {
      markSaving(item.id, false);
      error(assetErr?.message || "No se pudo registrar el archivo");
      return;
    }
    await saveItemPatch(item, { image: pub.publicUrl, mediaId: asset.id });
    markSaving(item.id, false);
    success(`Foto actualizada: ${item.title}`);
    await loadAll();
  }

  async function previewItemPhoto(file: File) {
    if (!supabase || !user) return;
    const check = validateMediaFile(file);
    if (!check.ok) {
      error(check.error);
      return;
    }
    const ext = check.ext;
    const path = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
    const { error: upErr } = await supabase.storage.from("menu-media").upload(path, file, {
      cacheControl: "3600",
      upsert: false,
      contentType: file.type,
    });
    if (upErr) {
      error(upErr.message);
      return;
    }
    const { data: pub } = supabase.storage.from("menu-media").getPublicUrl(path);
    const { error: assetErr } = await supabase.from("media_assets").insert({
      path,
      public_url: pub.publicUrl,
      kind: "image",
      alt: file.name,
      bytes: file.size,
      created_by: user.id,
    });
    if (assetErr) {
      error(assetErr.message);
      return;
    }
    setNewItem((prev) => ({ ...prev, imagen: pub.publicUrl }));
    success("Foto lista para el nuevo ítem");
  }

  async function changeSitePhoto(key: string, file: File) {
    if (!supabase || !user) return;
    const check = validateMediaFile(file);
    if (!check.ok) {
      error(check.error);
      return;
    }
    const ext = check.ext;
    const path = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
    const { error: upErr } = await supabase.storage.from("menu-media").upload(path, file, {
      cacheControl: "3600",
      upsert: false,
      contentType: file.type,
    });
    if (upErr) {
      error(upErr.message);
      return;
    }
    const { data: pub } = supabase.storage.from("menu-media").getPublicUrl(path);
    const { error: assetErr } = await supabase.from("media_assets").insert({
      path,
      public_url: pub.publicUrl,
      kind: "image",
      alt: file.name,
      bytes: file.size,
      created_by: user.id,
    });
    if (assetErr) {
      error(assetErr.message);
      return;
    }
    const { error: err } = await supabase.from("site_content").upsert(
      { section_key: "media", field_key: key, value_text: pub.publicUrl, updated_at: new Date().toISOString() },
      { onConflict: "section_key,field_key" },
    );
    if (err) {
      error(err.message);
      return;
    }
    setContent((prev) => {
      const others = prev.filter((r) => !(r.section_key === "media" && r.field_key === key));
      return [...others, { section_key: "media", field_key: key, value_text: pub.publicUrl }];
    });
    success("Foto del sitio actualizada");
  }

  function sitePhotoValue(key: string, fallback: string) {
    return content.find((r) => r.section_key === "media" && r.field_key === key)?.value_text || mediaFallback(fallback);
  }

  /* ---- Categorías: fotos del inicio (preview local + guardar explícito) ---- */
  function stageCatPhoto(catId: string, file: File) {
    const check = validateMediaFile(file);
    if (!check.ok) {
      error(check.error);
      return;
    }
    setPendingCatPhotos((prev) => {
      const old = prev[catId];
      if (old?.previewUrl) {
        URL.revokeObjectURL(old.previewUrl);
        catPreviewUrlsRef.current.delete(old.previewUrl);
      }
      const previewUrl = URL.createObjectURL(file);
      catPreviewUrlsRef.current.add(previewUrl);
      return { ...prev, [catId]: { file, previewUrl } };
    });
  }

  function discardCatPhotoChanges() {
    catPreviewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    catPreviewUrlsRef.current.clear();
    setPendingCatPhotos({});
  }

  async function saveCategoryPhotos() {
    if (!supabase || !user) return;
    const pending = Object.entries(pendingCatPhotos).filter(([, p]) => p);
    if (!pending.length) return;
    setCatSaving(true);
    const errors: string[] = [];
    for (const [catId, p] of pending) {
      if (!p) continue;
      const check = validateMediaFile(p.file);
      if (!check.ok) {
        errors.push(`${catId}: ${check.error}`);
        continue;
      }
      const ext = check.ext;
      const path = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
      const { error: upErr } = await supabase.storage.from("menu-media").upload(path, p.file, {
        cacheControl: "3600",
        upsert: false,
        contentType: p.file.type,
      });
      if (upErr) {
        errors.push(`${catId}: ${upErr.message}`);
        continue;
      }
      const { data: pub } = supabase.storage.from("menu-media").getPublicUrl(path);
      const { error: assetErr } = await supabase.from("media_assets").insert({
        path,
        public_url: pub.publicUrl,
        kind: "image",
        alt: p.file.name,
        bytes: p.file.size,
        created_by: user.id,
      });
      if (assetErr) {
        errors.push(`${catId}: ${assetErr.message}`);
        continue;
      }
      const { error: err } = await supabase.from("site_content").upsert(
        {
          section_key: "media",
          field_key: `cat_${catId}`,
          value_text: pub.publicUrl,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "section_key,field_key" },
      );
      if (err) {
        errors.push(`${catId}: ${err.message}`);
        continue;
      }
      setContent((prev) => {
        const others = prev.filter((r) => !(r.section_key === "media" && r.field_key === `cat_${catId}`));
        return [...others, { section_key: "media", field_key: `cat_${catId}`, value_text: pub.publicUrl }];
      });
    }
    catPreviewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    catPreviewUrlsRef.current.clear();
    setPendingCatPhotos({});
    setCatSaving(false);
    if (errors.length) error(`Errores guardando fotos: ${errors.join(" · ")}`);
    else success("Fotos de categorías guardadas");
    await loadAll();
  }

  /* ---- Promos ---- */
  async function savePromo(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!supabase) return;
    const errs: typeof promoErrors = {};
    if (!newPromo.titulo.trim()) errs.titulo = "Ingresá un título para la promo";
    setPromoErrors(errs);
    if (Object.keys(errs).length) return;
    const { error: err } = await supabase.from("promotions").insert({
      titulo: newPromo.titulo,
      copy: newPromo.copy || null,
      descuento_pct: newPromo.descuento_pct || null,
      activo: newPromo.activo,
      starts_at: newPromo.starts_at ? new Date(newPromo.starts_at).toISOString() : null,
      ends_at: newPromo.ends_at ? new Date(newPromo.ends_at).toISOString() : null,
      banner: true,
      orden: promos.length + 1,
    });
    if (err) {
      error(`No se creó la promo: ${err.message}`);
      return;
    }
    success("Promo creada");
    setNewPromo({ titulo: "", copy: "", descuento_pct: 0, activo: true, starts_at: "", ends_at: "" });
    await loadAll();
  }

  async function savePromoEdit(p: PromoRow, draft: { titulo: string; copy: string; descuento_pct: number; activo: boolean; starts_at: string; ends_at: string }) {
    if (!supabase) return;
    const { error: err } = await supabase
      .from("promotions")
      .update({
        titulo: draft.titulo,
        copy: draft.copy || null,
        descuento_pct: draft.descuento_pct || null,
        activo: draft.activo,
        starts_at: draft.starts_at ? new Date(draft.starts_at).toISOString() : null,
        ends_at: draft.ends_at ? new Date(draft.ends_at).toISOString() : null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", p.id);
    if (err) {
      error(`No se guardó la promo: ${err.message}`);
      return;
    }
    setEditPromo(null);
    success("Promo actualizada");
    await loadAll();
  }

  async function togglePromo(p: PromoRow) {
    if (!supabase) return;
    const { error: err } = await supabase
      .from("promotions")
      .update({ activo: !p.activo, updated_at: new Date().toISOString() })
      .eq("id", p.id);
    if (err) error(err.message);
    else success(p.activo ? "Promo desactivada" : "Promo activada");
    await loadAll();
  }

  async function restorePromo(p: PromoRow) {
    if (!supabase) return;
    const { error: err } = await supabase.from("promotions").insert({
      id: p.id,
      titulo: p.titulo,
      copy: p.copy,
      imagen_url: p.imagen_url,
      descuento_pct: p.descuento_pct,
      activo: p.activo,
      starts_at: p.starts_at,
      ends_at: p.ends_at,
      orden: p.orden,
      banner: true,
    });
    if (err) {
      error(`No se pudo deshacer: ${err.message}`);
      return;
    }
    success("Promo restaurada");
    await loadAll();
  }

  function askDeletePromo(p: PromoRow) {
    setConfirmReq({
      title: "Eliminar promo",
      message: `¿Eliminar «${p.titulo}»? Podrás deshacerlo durante unos segundos.`,
      confirmLabel: "Eliminar",
      danger: true,
      onConfirm: async () => {
        if (!supabase) throw new Error("confirm-failed");
        const { error: err } = await supabase.from("promotions").delete().eq("id", p.id);
        if (err) {
          error("No se pudo eliminar la promo. Reintentá.");
          throw new Error("confirm-failed");
        }
        success(`«${p.titulo}» eliminada`, {
          label: "Deshacer",
          onAction: () => void restorePromo(p),
        });
        await loadAll();
      },
    });
  }

  /* ---- Reseñas ---- */
  async function createResena(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!supabase) return;
    const errs: typeof resenaErrors = {};
    if (!newResena.autor.trim()) errs.autor = "Ingresá el nombre o handle";
    if (!newResena.texto.trim()) errs.texto = "Ingresá el texto de la reseña";
    setResenaErrors(errs);
    if (Object.keys(errs).length) return;
    const { error: err } = await supabase.from("resenas").insert({
      autor: newResena.autor.trim(),
      texto: newResena.texto.trim(),
      estrellas: Math.min(5, Math.max(1, newResena.estrellas)),
      destacado: newResena.destacado,
      activo: newResena.activo,
    });
    if (err) {
      error(`No se creó la reseña: ${err.message}`);
      return;
    }
    success("Reseña creada");
    setNewResena({ autor: "", texto: "", estrellas: 5, destacado: false, activo: true });
    await loadAll();
  }

  async function saveResenaEdit(r: ResenaRow, draft: { autor: string; texto: string; estrellas: number; destacado: boolean; activo: boolean }) {
    if (!supabase) return;
    const { error: err } = await supabase
      .from("resenas")
      .update({
        autor: draft.autor.trim(),
        texto: draft.texto.trim(),
        estrellas: Math.min(5, Math.max(1, draft.estrellas)),
        destacado: draft.destacado,
        activo: draft.activo,
      })
      .eq("id", r.id);
    if (err) {
      error(`No se guardó la reseña: ${err.message}`);
      return;
    }
    setEditResena(null);
    success("Reseña actualizada");
    await loadAll();
  }

  async function toggleResenaActivo(r: ResenaRow) {
    if (!supabase) return;
    const { error: err } = await supabase.from("resenas").update({ activo: !r.activo }).eq("id", r.id);
    if (err) {
      error(err.message);
      return;
    }
    success(r.activo ? "Reseña oculta" : "Reseña visible");
    await loadAll();
  }

  async function toggleResenaDestacado(r: ResenaRow) {
    if (!supabase) return;
    const { error: err } = await supabase.from("resenas").update({ destacado: !r.destacado }).eq("id", r.id);
    if (err) {
      error(err.message);
      return;
    }
    success(r.destacado ? "Quitada de destacadas" : "Marcada como destacada");
    await loadAll();
  }

  async function restoreResena(r: ResenaRow) {
    if (!supabase) return;
    const { error: err } = await supabase.from("resenas").insert({
      id: r.id,
      autor: r.autor,
      texto: r.texto,
      estrellas: r.estrellas,
      destacado: r.destacado,
      activo: r.activo,
    });
    if (err) {
      error(`No se pudo deshacer: ${err.message}`);
      return;
    }
    success("Reseña restaurada");
    await loadAll();
  }

  function askDeleteResena(r: ResenaRow) {
    setConfirmReq({
      title: "Eliminar reseña",
      message: `¿Eliminar la reseña de ${r.autor}? Podrás deshacerlo durante unos segundos.`,
      confirmLabel: "Eliminar",
      danger: true,
      onConfirm: async () => {
        if (!supabase) throw new Error("confirm-failed");
        const { error: err } = await supabase.from("resenas").delete().eq("id", r.id);
        if (err) {
          error("No se pudo eliminar la reseña. Reintentá.");
          throw new Error("confirm-failed");
        }
        success(`Reseña de ${r.autor} eliminada`, {
          label: "Deshacer",
          onAction: () => void restoreResena(r),
        });
        await loadAll();
      },
    });
  }

  /* ---- Content ---- */
  async function saveContent(keys: { section: string; field: string }[], okMsg: string) {
    if (!supabase) return;
    const errors: string[] = [];
    for (const key of keys) {
      const row = content.find((r) => r.section_key === key.section && r.field_key === key.field);
      if (!row) continue;
      if (row.section_key === "pago" || row.section_key === "brand") continue;
      const { error: err } = await supabase.from("site_content").upsert(
        {
          section_key: row.section_key,
          field_key: row.field_key,
          value_text: row.value_text,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "section_key,field_key" },
      );
      if (err) errors.push(err.message);
    }
    if (errors.length) error(`Errores guardando: ${errors.join(" · ")}`);
    else success(okMsg);
  }

  function setContentValue(section: string, field: string, value: string) {
    setContent((prev) => {
      const next = [...prev];
      const idx = next.findIndex((r) => r.section_key === section && r.field_key === field);
      const row = { section_key: section, field_key: field, value_text: value };
      if (idx >= 0) next[idx] = row;
      else next.push(row);
      return next;
    });
  }

  function contentValue(section: string, field: string, fallback = "") {
    return content.find((r) => r.section_key === section && r.field_key === field)?.value_text ?? fallback;
  }

  /* ---------------- MAIN PANEL ---------------- */
  const navEntries: StaffNavEntry[] = [
    ...TAB_GROUPS.map((group) => ({
      kind: "group" as const,
      id: group.id,
      label: group.title,
      items: group.items
        .filter((item) => tabActiva(modulos, item.id) && tabPermitida(permisos, item.id))
        .map((item) => ({
          id: item.id,
          label: item.label,
          description: item.description,
          badge: item.id === "pedidos" ? pedidosPendientes : undefined,
        })),
    })).filter((group) => group.items.length > 0),
    {
      kind: "group" as const,
      id: "pantallas",
      label: "Pantallas",
      items: STAFF_LINKS.filter((link) => rutaStaffActiva(modulos, link.href)).map((link) => ({
        id: link.href,
        label: link.label,
        description: link.description,
        href: link.href,
      })),
    },
  ];

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-[var(--color-bg)] text-white">
      <StaffHeader
        eyebrow="GM"
        nav={navEntries}
        activeId={tab}
        homeHref="/gm"
        onSelect={(id) => selectTab(id as Tab)}
        user={{ email: user.email ?? "", name: displayName, roleLabel: ROLE_LABELS[role] }}
        actions={
          <>
            {lastSavedAt !== null && (
              <span
                className="mr-1 hidden items-center gap-1.5 text-[12px] font-medium text-emerald-300/90 lg:inline-flex"
                title={`Última acción guardada ${new Date(lastSavedAt).toLocaleTimeString("es")}`}
              >
                <span className="flex h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
                Guardado
              </span>
            )}
            <StaffIconButton
              label="Buscar en el panel (Ctrl+K)"
              onClick={() => setPaletteOpen(true)}
            >
              <CariIcon name="search" size={17} />
            </StaffIconButton>
            <StaffIconButton label="Salir" onClick={logout}>
              <CariIcon name="logout" size={17} />
            </StaffIconButton>
          </>
        }
      />

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <div className="relative mx-auto flex min-h-0 w-[var(--container-wide)] flex-1 flex-col overflow-hidden">
          <h1 className="sr-only">
            {activeTab.label}
            {refreshing ? " · actualizando" : ""}
          </h1>

          {loadError && (
            <div className="mb-3 flex shrink-0 items-center justify-between gap-3 border border-red-400/30 bg-red-500/10 px-4 py-3">
              <p className="text-sm text-red-200" role="alert">
                Error de carga: {loadError}
              </p>
              <button
                type="button"
                onClick={() => void loadAll()}
                className="shrink-0 text-sm font-semibold text-white underline underline-offset-4 hover:opacity-70"
              >
                Reintentar
              </button>
            </div>
          )}

          {supabase && tab !== "suscripcion" && (
            <AvisoSuscripcion supabase={supabase} onOpen={() => selectTab("suscripcion")} />
          )}

          {/* MENU */}
          {tab === "menu" && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="hidden shrink-0 border-b border-white/10 py-2 lg:block">
              <Segmented
                label="Qué se gestiona en el menú"
                value={menuKind}
                onChange={setMenuKind}
                options={[
                  { id: "item", label: "Ítems" },
                  { id: "combo", label: "Combos" },
                ]}
              />
            </div>
            <div
              role="tablist"
              aria-label="Qué se gestiona en el menú"
              className="grid shrink-0 grid-cols-2 border-b border-white/10 lg:hidden"
            >
              {(
                [
                  { id: "item", label: "Ítems" },
                  { id: "combo", label: "Combos" },
                ] as const
              ).map((kind) => {
                const active = menuKind === kind.id;
                return (
                  <button
                    key={kind.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setMenuKind(kind.id)}
                    className={`min-h-11 border-b-2 text-[13px] font-semibold transition ${
                      active
                        ? "border-[var(--color-orange)] text-[var(--color-orange)]"
                        : "border-transparent text-white/65"
                    }`}
                  >
                    {kind.label}
                  </button>
                );
              })}
            </div>
            {menuKind === "item" ? (
            <MobileSplitView
              listLabel="Catálogo"
              formLabel="+ Nuevo ítem"
              count={items.length}
              form={
                <div className="lg:min-h-0 lg:overflow-hidden">
                <Card className="p-3">
                <div className="mb-2 border-b border-white/10 pb-2">
                  <h2 className="font-display text-[13px] uppercase tracking-tight text-white">Nuevo ítem</h2>
                </div>
                <form onSubmit={createItem} className="grid grid-cols-2 gap-2">
                    <div className="col-span-2">
                      <label className="mb-1 block text-[11px] uppercase tracking-wider text-white/65" htmlFor="nuevo-titulo">Título</label>
                      <input
                        id="nuevo-titulo"
                        ref={newTitleRef}
                        placeholder="Título"
                        required
                        aria-invalid={!!itemErrors.titulo}
                        value={newItem.titulo}
                        onChange={(e) => {
                          setNewItem({ ...newItem, titulo: e.target.value });
                          if (itemErrors.titulo) setItemErrors((p) => ({ ...p, titulo: undefined }));
                        }}
                        className={compactField}
                      />
                      {itemErrors.titulo && <p className="mt-1 text-xs text-red-300">{itemErrors.titulo}</p>}
                    </div>
                    <label className="block">
                      <span className="mb-1 block text-[11px] uppercase tracking-wider text-white/65">ID</span>
                    <input
                      placeholder="ID (slug)"
                      value={newItem.id}
                      onChange={(e) => setNewItem({ ...newItem, id: e.target.value })}
                      className={compactField}
                    />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[11px] uppercase tracking-wider text-white/65">Precio ($)</span>
                      <input
                        type="number"
                        step="0.1"
                        placeholder="Precio ($)"
                        aria-invalid={!!itemErrors.precio}
                        value={newItem.precio}
                        onChange={(e) => {
                          setNewItem({ ...newItem, precio: Number(e.target.value) });
                          if (itemErrors.precio) setItemErrors((p) => ({ ...p, precio: undefined }));
                        }}
                        className={compactField}
                      />
                      {itemErrors.precio && <p className="mt-1 text-xs text-red-300">{itemErrors.precio}</p>}
                    </label>
                    <label className="col-span-2 block">
                      <span className="mb-1 block text-[11px] uppercase tracking-wider text-white/65">Categoría</span>
                    <MenuSelect
                      className="col-span-2"
                      label="Categoría"
                      value={newItem.categoria}
                      onChange={(categoria) => setNewItem({ ...newItem, categoria })}
                      options={categories.map((c) => ({ value: c.id, label: c.nombre }))}
                    />
                    </label>
                    <label className="col-span-2 block">
                      <span className="mb-1 block text-[11px] uppercase tracking-wider text-white/65">Descripción</span>
                    <textarea
                      placeholder="Descripción"
                      value={newItem.descripcion}
                      onChange={(e) => setNewItem({ ...newItem, descripcion: e.target.value })}
                      className={`${compactField} col-span-2`}
                      rows={2}
                    />
                    </label>
                    <button
                      type="submit"
                      aria-label="Crear ítem"
                      title="Crear ítem"
                      className="col-span-2 inline-flex h-9 items-center justify-center gap-2 bg-[var(--color-orange)] px-4 text-[13px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                    >
                      <CariIcon name="plus" size={15} />
                      Crear ítem
                    </button>
                  </form>

                  <div className="mt-2 border-t border-white/10 pt-2">
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <p className="font-display text-[10px] uppercase tracking-[0.14em] text-[var(--color-muted)]">
                        Vista previa
                      </p>
                      <Segmented
                        label="Modo de vista previa"
                        value={previewMode}
                        onChange={setPreviewMode}
                        options={[
                          { id: "mobile", label: "Móvil" },
                          { id: "desktop", label: "Escritorio" },
                        ]}
                      />
                    </div>
                    <div className={`flex gap-2 border border-white/10 bg-[var(--color-bg)] p-1.5 ${previewMode === "mobile" ? "mx-auto max-w-[14rem]" : ""}`}>
                      <PhotoPicker
                        image={newItem.imagen || undefined}
                        alt={newItem.titulo || "nuevo ítem"}
                        onChange={(f) => void previewItemPhoto(f)}
                        className="h-16 w-16"
                      />
                      <div className="min-w-0 flex-1 py-0.5">
                        <p className="truncate text-[13px] font-semibold leading-tight text-white">
                          {newItem.titulo || "Nombre del ítem"}
                        </p>
                        <p className="mt-0.5 truncate text-[10px] uppercase tracking-wider text-[var(--color-muted)]">
                          {categories.find((c) => c.id === newItem.categoria)?.nombre || "Categoría"}
                        </p>
                        <div className="mt-1 flex items-center justify-between gap-2">
                          <span className="text-[13px] font-semibold text-[var(--color-orange)]">${newItem.precio}</span>
                          <span className="text-[10px] uppercase tracking-wider text-emerald-300/80">Disponible</span>
                        </div>
                      </div>
                    </div>
                  </div>
              </Card>
              </div>
              }
              list={
              <div className="flex min-w-0 flex-col lg:min-h-0 lg:overflow-hidden">
              <div className="flex shrink-0 items-center gap-2">
                <label className="relative min-w-0 flex-1">
                  <span className="sr-only">Buscar ítem</span>
                  <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-white/50">
                    <CariIcon name="search" size={16} />
                  </span>
                  <input
                    type="search"
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                    placeholder="Buscar ítem…"
                    className="h-11 w-full rounded-none border border-white/15 bg-[var(--color-panel)] pl-9 pr-9 text-base text-white placeholder:text-white/45 transition [appearance:none] focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-10 sm:text-[14px]"
                  />
                  {catalogSearch && (
                    <button
                      type="button"
                      onClick={() => setCatalogSearch("")}
                      aria-label="Limpiar búsqueda"
                      className="absolute inset-y-0 right-0.5 flex w-9 items-center justify-center text-white/40 transition hover:text-white"
                    >
                      <CariIcon name="x" size={15} />
                    </button>
                  )}
                </label>
                <button
                  ref={catalogCatTriggerRef}
                  type="button"
                  aria-haspopup="dialog"
                  aria-expanded={catalogCatOpen}
                  aria-label={`Categoría: ${activeCatalogCategory.nombre}`}
                  title={activeCatalogCategory.nombre}
                  onClick={() => setCatalogCatOpen(true)}
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center border border-white/10 bg-[var(--color-panel)] text-white/70 transition hover:border-white/25 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-10 sm:w-10"
                >
                  <CariIcon name="grid" size={17} />
                </button>
              </div>

              {!catalogLoaded ? (
                <div className="mt-2">
                  <GmSplitPanelSkeleton />
                </div>
              ) : catalogSections.length === 0 || catalogSections.every((s) => s.list.length === 0) ? (
                <div className="mt-2 min-h-0 flex-1">
                  <EmptyState
                    icon="search"
                    title="Sin ítems"
                    description="Probá otra categoría o limpiá la búsqueda."
                  />
                </div>
              ) : (
              <div className="mt-2 space-y-5 lg:cari-scroll-ghost lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain lg:pr-3">

              {catalogSections.map(({ cat, list, total }) => {
                return (
                  <section key={cat.id}>
                    <div className="mb-1.5 flex items-baseline justify-between gap-3">
                      <h2 className="font-display text-[13px] uppercase tracking-tight text-white">{cat.nombre}</h2>
                      <div className="flex items-center gap-2">
                      <span className="text-[10px] uppercase tracking-[0.14em] text-[var(--color-muted)]">
                        {catalogSearch.trim() ? `${list.length} de ${total}` : `${total} ítems`}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmReq({
                            title: "Agotar categoría",
                            message: `¿Marcar como no disponibles todos los ítems de ${cat.nombre}?`,
                            confirmLabel: "Agotar",
                            danger: true,
                            onConfirm: async () => {
                              const { error: err } = await supabase
                                .from("items")
                                .update({ disponible: false, updated_at: new Date().toISOString() })
                                .eq("categoria", cat.id);
                              if (err) {
                                error("No se pudo agotar la categoría");
                                throw new Error("confirm-failed");
                              }
                              setItems((prev) =>
                                prev.map((i) => (i.category === cat.id ? { ...i, disponible: false } : i)),
                              );
                              success(`${cat.nombre} quedó agotada`);
                            },
                          })
                        }
                        className="text-[11px] font-semibold text-amber-200 underline underline-offset-4"
                      >
                        Agotar
                      </button>
                      </div>
                    </div>
                    <ul className="border border-white/10">
                      {list.map((item) => (
                        <li key={item.id} className="border-b border-white/[0.06] last:border-b-0">
                          <div className="flex items-center gap-2 px-2 py-2 sm:gap-2.5">
                          <div className="relative shrink-0">
                            <PhotoPicker
                              image={item.image}
                              alt={item.title}
                              onChange={(f) => void changeItemPhoto(item, f)}
                              className="h-11 w-11"
                            />
                            {savingIds.has(item.id) && (
                              <span className="absolute inset-0 flex items-center justify-center bg-black/70">
                                <Spinner />
                              </span>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <input
                              className="w-full min-w-0 bg-transparent text-[13px] font-semibold leading-tight text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                              value={item.title}
                              onChange={(e) =>
                                setItems((prev) =>
                                  prev.map((i) => (i.id === item.id ? { ...i, title: e.target.value } : i)),
                                )
                              }
                              onBlur={(e) => saveItemPatch(item, { title: e.target.value })}
                            />
                            <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-1.5">
                              <label className="relative">
                                <span className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 text-[11px] text-white/35">
                                  $
                                </span>
                                <input
                                  key={`${item.id}-price-${item.price}`}
                                  type="number"
                                  step="0.1"
                                  min="0"
                                  aria-label={`Precio de ${item.title}`}
                                  className="h-8 w-[4.25rem] border border-white/10 bg-black/40 pl-4 pr-1 text-[12px] tabular-nums text-white focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-7"
                                  defaultValue={item.price.toFixed(2)}
                                  onBlur={(e) => {
                                    const next = Number(e.target.value);
                                    if (!Number.isFinite(next) || next < 0 || next === item.price) return;
                                    void saveItemPatch(item, { price: next });
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") e.currentTarget.blur();
                                  }}
                                />
                              </label>
                              <span className="text-[10px] tabular-nums text-white/35">#{item.orden}</span>
                              {item.disponible === false && <Badge tone="red">No disp.</Badge>}
                              {item.destacado && <Badge tone="orange">Dest.</Badge>}
                              {item.nuevo && <Badge tone="blue">Nuevo</Badge>}
                            </div>
                          </div>
                          <Toggle
                            checked={item.disponible !== false}
                            label={`Disponible: ${item.title}`}
                            onChange={() => saveItemPatch(item, { disponible: item.disponible === false })}
                          />
                          <div className="flex shrink-0 items-center gap-0.5">
                            <IconButton size="sm" label="Editar ítem" onClick={() => setEditItem(toEditable(item))}>
                              <Icon name="edit" className="h-3.5 w-3.5" />
                            </IconButton>
                            <div className="hidden items-center gap-0.5 lg:flex">
                            <IconButton size="sm" label="Mover arriba" onClick={() => void moveItem(item, "up")}>
                              <Icon name="up" className="h-3.5 w-3.5" />
                            </IconButton>
                            <IconButton size="sm" label="Mover abajo" onClick={() => void moveItem(item, "down")}>
                              <Icon name="down" className="h-3.5 w-3.5" />
                            </IconButton>
                            <IconButton size="sm" label="Duplicar ítem" onClick={() => void duplicateItem(item)}>
                              <Icon name="copy" className="h-3.5 w-3.5" />
                            </IconButton>
                            <IconButton
                              size="sm"
                              label={item.destacado ? "Quitar destacado" : "Destacar"}
                              variant={item.destacado ? "primary" : "ghost"}
                              onClick={() => saveItemPatch(item, { destacado: !item.destacado })}
                            >
                              <Icon name="star" className="h-3.5 w-3.5" />
                            </IconButton>
                            <IconButton size="sm" label="Eliminar ítem" variant="danger" onClick={() => askDeleteItem(item)}>
                              <Icon name="trash" className="h-3.5 w-3.5" />
                            </IconButton>
                            </div>
                            <button
                              type="button"
                              className="inline-flex h-10 min-w-10 items-center justify-center px-1.5 text-[11px] font-semibold text-white/70 lg:hidden"
                              aria-expanded={accionesItemId === item.id}
                              onClick={() => setAccionesItemId((id) => (id === item.id ? null : item.id))}
                            >
                              Más
                            </button>
                          </div>
                          </div>
                          {accionesItemId === item.id && (
                            <div className="flex items-center justify-end gap-0.5 px-2 pb-2 lg:hidden">
                              <IconButton size="sm" label="Mover arriba" onClick={() => void moveItem(item, "up")}>
                                <Icon name="up" className="h-3.5 w-3.5" />
                              </IconButton>
                              <IconButton size="sm" label="Mover abajo" onClick={() => void moveItem(item, "down")}>
                                <Icon name="down" className="h-3.5 w-3.5" />
                              </IconButton>
                              <IconButton size="sm" label="Duplicar ítem" onClick={() => void duplicateItem(item)}>
                                <Icon name="copy" className="h-3.5 w-3.5" />
                              </IconButton>
                              <IconButton
                                size="sm"
                                label={item.destacado ? "Quitar destacado" : "Destacar"}
                                variant={item.destacado ? "primary" : "ghost"}
                                onClick={() => saveItemPatch(item, { destacado: !item.destacado })}
                              >
                                <Icon name="star" className="h-3.5 w-3.5" />
                              </IconButton>
                              <IconButton size="sm" label="Eliminar ítem" variant="danger" onClick={() => askDeleteItem(item)}>
                                <Icon name="trash" className="h-3.5 w-3.5" />
                              </IconButton>
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
              </div>
              )}

              {catalogCatOpen && (
                <div
                  ref={catalogCatDialogRef}
                  className="fixed inset-0 z-[90] flex items-end justify-center p-0 sm:items-center sm:p-4"
                  role="dialog"
                  aria-modal="true"
                  aria-label="Categorías"
                >
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label="Cerrar categorías"
                    className="absolute inset-0 bg-black/70 backdrop-blur-sm"
                    onClick={() => setCatalogCatOpen(false)}
                  />
                  <div className="relative w-full max-w-sm border border-white/10 bg-[var(--color-panel)] shadow-[var(--shadow-lift)] sm:w-[22rem]">
                    <header className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                      <p className="text-[13px] font-semibold">Categorías</p>
                      <button
                        type="button"
                        onClick={() => setCatalogCatOpen(false)}
                        aria-label="Cerrar"
                        className="inline-flex h-9 w-9 items-center justify-center text-white/50 transition hover:text-white"
                      >
                        <CariIcon name="x" size={16} />
                      </button>
                    </header>
                    <ul className="cari-scroll-ghost max-h-[min(28rem,70svh)] overflow-y-auto overscroll-contain">
                      {categories.map((c) => {
                        const selected = c.id === catalogCategory;
                        const count = catalogCategoryCounts[c.id] ?? 0;
                        return (
                          <li key={c.id}>
                            <button
                              type="button"
                              aria-current={selected ? "true" : undefined}
                              onClick={() => {
                                setCatalogCategory(c.id);
                                setCatalogSearch("");
                                setCatalogCatOpen(false);
                              }}
                              className={`flex w-full items-center gap-3 border-b border-white/[0.06] px-4 py-3.5 text-left transition hover:bg-white/[0.04] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-orange)] ${
                                selected ? "text-[var(--color-orange)]" : "text-white/85"
                              }`}
                            >
                              <span className="min-w-0 flex-1 text-[15px] font-semibold">{c.nombre}</span>
                              <span className="text-[12px] tabular-nums text-white/35">{count}</span>
                              {selected ? <CariIcon name="check" size={16} /> : <span className="w-4" aria-hidden="true" />}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </div>
              )}
              </div>
              }
            />
            ) : supabase ? (
              <Suspense fallback={<GmSplitPanelSkeleton />}>
                <CombosPanel supabase={supabase} items={items} categories={categories} success={success} error={error} />
              </Suspense>
            ) : null}
            </div>
          )}

          {/* PROMOS */}
          {tab === "promos" && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden pt-2">
              {modulos.cupones && <div className="mb-2 flex shrink-0 items-center justify-between gap-2 border-b border-white/10 pb-2">
                <Segmented
                  label="Sección de promociones"
                  value={promosView}
                  onChange={(v) => setPromosView(v as "promos" | "cupones")}
                  options={[
                    { id: "promos", label: "Promos del sitio" },
                    { id: "cupones", label: "Cupones" },
                  ]}
                />
              </div>}
              {modulos.cupones && promosView === "cupones" && supabase ? (
                <Suspense fallback={<GmSplitPanelSkeleton />}>
                  <CuponesPanel supabase={supabase} success={success} error={error} />
                </Suspense>
              ) : (
            <MobileSplitView
              listLabel="Promos"
              formLabel="+ Nueva promo"
              count={promos.length}
              form={
                <div className="lg:min-h-0 lg:overflow-hidden">
                  <Card className="p-3">
                  <div className="mb-2 border-b border-white/10 pb-2">
                    <h2 className="font-display text-[13px] uppercase tracking-tight text-white">Nueva promo</h2>
                  </div>
                  <form onSubmit={savePromo} className="grid grid-cols-2 gap-2">
                    <div className="col-span-2">
                      <input
                        required
                        aria-invalid={!!promoErrors.titulo}
                        placeholder="Título"
                        value={newPromo.titulo}
                        onChange={(e) => {
                          setNewPromo({ ...newPromo, titulo: e.target.value });
                          if (promoErrors.titulo) setPromoErrors({});
                        }}
                        className={compactField}
                      />
                      {promoErrors.titulo && <p className="mt-1 text-xs text-red-300">{promoErrors.titulo}</p>}
                    </div>
                    <textarea
                      placeholder="Copy (opcional)"
                      value={newPromo.copy}
                      onChange={(e) => setNewPromo({ ...newPromo, copy: e.target.value })}
                      className={`${compactField} col-span-2`}
                      rows={2}
                    />
                    <label className="col-span-2 block min-w-0">
                      <span className="mb-1 flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--color-muted)]">
                        <CariIcon name="calendar" size={12} />
                        Desde
                      </span>
                      <input
                        type="datetime-local"
                        value={newPromo.starts_at}
                        onChange={(e) => setNewPromo({ ...newPromo, starts_at: e.target.value })}
                        className={`${compactField} min-w-0 [color-scheme:dark]`}
                      />
                    </label>
                    <label className="col-span-2 block min-w-0">
                      <span className="mb-1 flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--color-muted)]">
                        <CariIcon name="calendar" size={12} />
                        Hasta
                      </span>
                      <input
                        type="datetime-local"
                        value={newPromo.ends_at}
                        onChange={(e) => setNewPromo({ ...newPromo, ends_at: e.target.value })}
                        className={`${compactField} min-w-0 [color-scheme:dark]`}
                      />
                    </label>
                    <div className="relative">
                      <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] text-white/35">
                        %
                      </span>
                      <input
                        type="number"
                        placeholder="Off"
                        aria-label="Descuento porcentual"
                        value={newPromo.descuento_pct}
                        onChange={(e) => setNewPromo({ ...newPromo, descuento_pct: Number(e.target.value) })}
                        className={`${compactField} pl-6`}
                      />
                    </div>
                    <label className="flex items-center justify-between gap-2 border border-white/10 bg-[var(--color-bg)]/40 px-3">
                      <span className="text-[12px] text-white/60">Activa</span>
                      <Toggle
                        checked={newPromo.activo}
                        label="Promo activa"
                        onChange={() => setNewPromo({ ...newPromo, activo: !newPromo.activo })}
                      />
                    </label>
                    <button
                      type="submit"
                      aria-label="Crear promo"
                      title="Crear promo"
                      className="col-span-2 inline-flex h-9 items-center justify-center gap-2 bg-[var(--color-orange)] px-4 text-[13px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                    >
                      <CariIcon name="plus" size={15} />
                      Crear promo
                    </button>
                  </form>

                  <div className="mt-2 border-t border-white/10 pt-2">
                    <p className="mb-1.5 font-display text-[10px] uppercase tracking-[0.14em] text-[var(--color-muted)]">
                      Vista previa
                    </p>
                    <PromoBannerPreview
                      titulo={newPromo.titulo}
                      copy={newPromo.copy}
                      descuento={newPromo.descuento_pct}
                    />
                  </div>
                </Card>
              </div>
              }
              list={
              <div className="flex min-w-0 flex-col lg:min-h-0 lg:overflow-hidden">
                <div className="mb-1.5 flex shrink-0 items-baseline justify-between gap-3">
                  <h2 className="font-display text-[13px] uppercase tracking-tight text-white">Promos</h2>
                  <span className="text-[10.5px] uppercase tracking-[0.14em] text-white/55">
                    {promos.length} {promos.length === 1 ? "ítem" : "ítems"}
                  </span>
                </div>
                {promos.length === 0 ? (
                  <div className="min-h-0 flex-1">
                    <div className="border border-dashed border-white/12 bg-[var(--color-panel)] px-4 py-8 text-center">
                      <span className="inline-flex h-10 w-10 items-center justify-center bg-white/[0.06] text-[var(--color-orange)]">
                        <CariIcon name="sparkle" size={18} />
                      </span>
                      <p className="mt-3 text-[13px] font-semibold text-white">Sin promos todavía</p>
                      <p className="mt-1 text-[12px] text-[var(--color-muted)]">Creá la primera con + Nueva promo.</p>
                    </div>
                  </div>
                ) : (
                  <ul className="border border-white/10 lg:cari-scroll-ghost lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain lg:pr-3">
                    {promos.map((p) => {
                      const st = promoStatus(p);
                      return (
                        <li
                          key={p.id}
                          className="flex flex-wrap items-center gap-2 border-b border-white/[0.06] px-2 py-1.5 last:border-b-0 sm:flex-nowrap sm:gap-2.5"
                        >
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center bg-[var(--color-orange)] text-black">
                            {p.descuento_pct ? (
                              <span className="font-display text-[11px] leading-none">-{p.descuento_pct}%</span>
                            ) : (
                              <CariIcon name="sparkle" size={16} />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <p className="truncate text-[13px] font-semibold leading-tight text-white">{p.titulo}</p>
                              <Badge tone={st.tone}>{st.label}</Badge>
                            </div>
                            <p className="mt-0.5 truncate text-[11px] text-[var(--color-muted)]">
                              {p.copy || formatPromoRange(p)}
                            </p>
                            {p.copy ? (
                              <p className="mt-0.5 flex items-center gap-1 text-[10px] tabular-nums text-white/25">
                                <CariIcon name="calendar" size={11} />
                                {formatPromoRange(p)}
                              </p>
                            ) : null}
                          </div>
                          <Toggle
                            checked={p.activo}
                            label={`Activa: ${p.titulo}`}
                            onChange={() => void togglePromo(p)}
                          />
                          <div className="flex w-full shrink-0 items-center justify-end gap-0.5 sm:w-auto">
                            <IconButton size="sm" label="Editar promo" onClick={() => setEditPromo(p)}>
                              <Icon name="edit" className="h-3.5 w-3.5" />
                            </IconButton>
                            <IconButton
                              size="sm"
                              label="Eliminar promo"
                              variant="danger"
                              onClick={() => askDeletePromo(p)}
                            >
                              <Icon name="trash" className="h-3.5 w-3.5" />
                            </IconButton>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
              }
            />
              )}
            </div>
          )}

          {/* EQUIPO */}
          {tab === "salon" && supabase && (
            <Suspense fallback={<GmSplitPanelSkeleton />}>
              <MesasPanel supabase={supabase} />
            </Suspense>
          )}

          {tab === "clientes" && supabase && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <Suspense fallback={<GmSplitPanelSkeleton />}>
                <ClientesPanel
                  supabase={supabase}
                  onOpenPedido={(codigo) => {
                    setPedidoFocus(codigo);
                    selectTab("pedidos");
                  }}
                />
              </Suspense>
            </div>
          )}

          {tab === "equipo" && supabase && (
            <Suspense fallback={<GmSplitPanelSkeleton />}>
              <UsuariosPanel
                supabase={supabase}
                currentUserId={user.id}
                success={success}
                error={error}
              />
            </Suspense>
          )}

          {tab === "suscripcion" && supabase && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden py-3 md:pr-3">
              <Suspense fallback={<GmSplitPanelSkeleton />}>
                <SuscripcionPanel supabase={supabase} />
              </Suspense>
            </div>
          )}

          {tab === "instalacion" && supabase && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <Suspense fallback={<GmSplitPanelSkeleton />}>
                <InstalacionPanel supabase={supabase} />
              </Suspense>
            </div>
          )}

          {tab === "modulos" && supabase && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden py-3 md:pr-3">
              <Suspense fallback={<GmSplitPanelSkeleton />}>
                <ModulosPanel supabase={supabase} success={success} />
              </Suspense>
            </div>
          )}

          {tab === "recetas" && supabase && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden py-3 md:pr-3">
              <Suspense fallback={<GmSplitPanelSkeleton />}>
                <RecetasPanel
                  supabase={supabase}
                  items={items.map((it) => ({
                    id: it.id,
                    titulo: it.title,
                    precio: Number(it.price || 0),
                    categoria: it.category,
                  }))}
                  success={success}
                  error={error}
                />
              </Suspense>
            </div>
          )}

          {tab === "auditoria" && supabase && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden py-3 md:pr-3">
              <Suspense fallback={<GmSplitPanelSkeleton />}>
                <AuditoriaPanel supabase={supabase} />
              </Suspense>
            </div>
          )}

          {tab === "contabilidad" && supabase && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden py-3 md:pr-3">
              <Suspense fallback={<GmContabilidadSkeleton />}>
                <ContabilidadPanel supabase={supabase} success={success} error={error} />
              </Suspense>
            </div>
          )}

          {tab === "pagos" && supabase && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden py-3 md:pr-3">
              <Suspense fallback={<GmSplitPanelSkeleton />}>
                <MetodosPagoPanel supabase={supabase} success={success} error={error} />
              </Suspense>
            </div>
          )}

          {tab === "marca" && supabase && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden py-2 md:pr-3">
              <Suspense fallback={<GmMarcaSkeleton />}>
                <MarcaPanel
                  supabase={supabase}
                  mediaImages={media
                    .filter((m) => m.kind === "image")
                    .map((m) => ({ id: m.id, public_url: m.public_url, alt: m.alt }))}
                  success={success}
                  error={error}
                  onDirtyChange={setMarcaDirty}
                />
              </Suspense>
            </div>
          )}

          {/* MEDIA */}
          {tab === "media" && (
            <MobileSplitView
              listLabel="Galería"
              formLabel="+ Subir"
              count={media.length}
              form={
              <div className="lg:min-h-0">
                <Card className="flex flex-col p-3 lg:h-full lg:min-h-0">
                  <div className="mb-3 border-b border-white/10 pb-2">
                    <h2 className="font-display text-[13px] uppercase tracking-tight text-white">Subir archivo</h2>
                    <p className="mt-0.5 text-[11px] text-[var(--color-muted)]">JPG, PNG, WebP, AVIF o MP4 · máx 50MB</p>
                  </div>
                  <label className="mb-2 block">
                    <span className="mb-1 block text-[11px] uppercase tracking-wider text-white/65">Texto alternativo</span>
                    <input
                      value={mediaAlt}
                      onChange={(e) => setMediaAlt(e.target.value)}
                      required
                      placeholder="Qué se ve en la foto"
                      className={compactField}
                    />
                  </label>
                  <button
                    type="button"
                    disabled={mediaUploading}
                    onClick={() => mediaInputRef.current?.click()}
                    onDragEnter={(e) => {
                      e.preventDefault();
                      setMediaDragOver(true);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setMediaDragOver(true);
                    }}
                    onDragLeave={() => setMediaDragOver(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setMediaDragOver(false);
                      if (e.dataTransfer.files.length) void handleMediaFiles(e.dataTransfer.files);
                    }}
                    className={`flex min-h-0 flex-1 flex-col items-center justify-center border border-dashed px-3 py-6 text-center transition ${
                      mediaDragOver
                        ? "border-[var(--color-orange)]/70 bg-[var(--color-orange)]/10"
                        : "border-white/15 bg-white/[0.03] hover:border-white/30 hover:bg-white/[0.05]"
                    } disabled:opacity-60`}
                  >
                    <span className="flex h-10 w-10 items-center justify-center bg-white/[0.06] text-[var(--color-orange)]">
                      {mediaUploading ? <Spinner /> : <CariIcon name="upload" size={18} />}
                    </span>
                    <span className="mt-3 font-display text-[13px] uppercase tracking-tight text-white">
                      {mediaUploading ? "Subiendo…" : "Soltá o elegí"}
                    </span>
                    <span className="mt-1 text-[11px] text-[var(--color-muted)]">Foto o video para el menú y el sitio</span>
                  </button>
                  <input
                    ref={mediaInputRef}
                    type="file"
                    accept="image/*,video/mp4,video/webm"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.length) void handleMediaFiles(e.target.files);
                      e.currentTarget.value = "";
                    }}
                  />
                </Card>
              </div>
              }
              list={
              <div className="flex min-w-0 flex-col lg:min-h-0 lg:overflow-hidden">
                <div className="flex shrink-0 items-center gap-2">
                  <label className="relative min-w-0 flex-1">
                    <span className="sr-only">Buscar archivo</span>
                    <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-white/50">
                      <CariIcon name="search" size={16} />
                    </span>
                    <input
                      type="search"
                      value={mediaSearch}
                      onChange={(e) => setMediaSearch(e.target.value)}
                      placeholder="Buscar archivo…"
                      className="h-11 w-full rounded-none border border-white/15 bg-[var(--color-panel)] pl-9 pr-9 text-base text-white placeholder:text-white/45 transition [appearance:none] focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-10 sm:text-[14px]"
                    />
                    {mediaSearch && (
                      <button
                        type="button"
                        onClick={() => setMediaSearch("")}
                        aria-label="Limpiar búsqueda"
                        className="absolute inset-y-0 right-0.5 flex w-9 items-center justify-center text-white/40 transition hover:text-white"
                      >
                        <CariIcon name="x" size={15} />
                      </button>
                    )}
                  </label>
                  <span className="shrink-0 text-[10px] uppercase tracking-[0.14em] text-[var(--color-muted)]">
                    {mediaVisible.length} {mediaVisible.length === 1 ? "archivo" : "archivos"}
                  </span>
                </div>

                {mediaVisible.length === 0 ? (
                  <div className="mt-2 min-h-0 flex-1">
                    <div className="border border-dashed border-white/12 bg-[var(--color-panel)] px-4 py-8 text-center">
                      <span className="inline-flex h-10 w-10 items-center justify-center bg-white/[0.06] text-[var(--color-orange)]">
                        <CariIcon name="image" size={18} />
                      </span>
                      <p className="mt-3 text-[13px] font-semibold text-white">
                        {media.length === 0 ? "Sin archivos todavía" : "Sin coincidencias"}
                      </p>
                      <p className="mt-1 text-[12px] text-[var(--color-muted)]">
                        {media.length === 0
                          ? "Subí una foto o video desde el panel de carga."
                          : "Probá otro nombre o limpiá la búsqueda."}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="mt-2 grid auto-rows-min grid-cols-2 content-start gap-1.5 sm:grid-cols-3 lg:cari-scroll-ghost lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain lg:pr-3 lg:grid-cols-4">
                    {mediaVisible.map((m) => {
                      const label = (m.alt || m.path).split("/").pop() || m.path;
                      return (
                        <article key={m.id} className="group relative border border-white/10 bg-[var(--color-panel)]">
                          {m.kind === "image" ? (
                            <button
                              type="button"
                              onClick={() => setZoomMedia(m)}
                              className="block w-full"
                              aria-label={`Ver en grande: ${label}`}
                              title="Ver en grande"
                            >
                              <img src={m.public_url} alt={m.alt || ""} loading="lazy" className="aspect-square w-full object-cover" />
                            </button>
                          ) : (
                            <video src={m.public_url} className="aspect-square w-full object-cover" muted playsInline />
                          )}
                          <div className="flex items-center gap-1 border-t border-white/[0.06] px-1.5 py-1">
                            <p className="min-w-0 flex-1 truncate text-[10px] text-white/45">{label}</p>
                            <IconButton size="sm" label="Eliminar archivo" variant="danger" onClick={() => askDeleteMedia(m)}>
                              <Icon name="trash" className="h-3.5 w-3.5" />
                            </IconButton>
                          </div>
                          {m.kind === "image" && (
                            <span className="pointer-events-none absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center bg-black/65 text-white/80 opacity-0 transition group-hover:opacity-100">
                              <CariIcon name="zoom" size={13} />
                            </span>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
                {mediaHasMore && (
                  <button
                    type="button"
                    onClick={() => void loadMoreMedia()}
                    className="mt-2 min-h-11 w-full border border-white/15 text-[13px] font-semibold text-white/80"
                  >
                    Cargar más
                  </button>
                )}
              </div>
              }
            />
          )}

          {/* RESEÑAS */}
          {tab === "reseñas" && (
            <MobileSplitView
              listLabel="Reseñas"
              formLabel="+ Nueva reseña"
              count={resenas.length}
              form={
              <div className="lg:min-h-0 lg:overflow-hidden">
                <Card className="p-3">
                  <div className="mb-2 border-b border-white/10 pb-2">
                    <h2 className="font-display text-[13px] uppercase tracking-tight text-white">Nueva reseña</h2>
                  </div>
                  <form onSubmit={createResena} className="grid grid-cols-2 gap-2">
                    <div className="col-span-2">
                      <input
                        required
                        aria-invalid={!!resenaErrors.autor}
                        placeholder="Autor o @handle"
                        value={newResena.autor}
                        onChange={(e) => {
                          setNewResena({ ...newResena, autor: e.target.value });
                          if (resenaErrors.autor) setResenaErrors({});
                        }}
                        className={compactField}
                      />
                      {resenaErrors.autor && <p className="mt-1 text-xs text-red-300">{resenaErrors.autor}</p>}
                    </div>
                    <div className="col-span-2 flex items-center justify-between border border-white/10 bg-[var(--color-bg)]/40 px-3 py-2">
                      <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--color-muted)]">Estrellas</span>
                      <StarPick
                        value={newResena.estrellas}
                        label="Estrellas de la reseña"
                        onChange={(n) => setNewResena({ ...newResena, estrellas: n })}
                      />
                    </div>
                    <div className="col-span-2">
                      <textarea
                        required
                        aria-invalid={!!resenaErrors.texto}
                        placeholder="Texto de la reseña"
                        value={newResena.texto}
                        onChange={(e) => {
                          setNewResena({ ...newResena, texto: e.target.value });
                          if (resenaErrors.texto) setResenaErrors({});
                        }}
                        className={compactField}
                        rows={3}
                      />
                      {resenaErrors.texto && <p className="mt-1 text-xs text-red-300">{resenaErrors.texto}</p>}
                    </div>
                    <label className="flex items-center justify-between gap-2 border border-white/10 bg-[var(--color-bg)]/40 px-3 py-2">
                      <span className="text-[12px] text-white/60">Destacada</span>
                      <Toggle
                        checked={newResena.destacado}
                        label="Destacada"
                        onChange={() => setNewResena({ ...newResena, destacado: !newResena.destacado })}
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2 border border-white/10 bg-[var(--color-bg)]/40 px-3 py-2">
                      <span className="text-[12px] text-white/60">Visible</span>
                      <Toggle
                        checked={newResena.activo}
                        label="Visible"
                        onChange={() => setNewResena({ ...newResena, activo: !newResena.activo })}
                      />
                    </label>
                    <button
                      type="submit"
                      aria-label="Crear reseña"
                      title="Crear reseña"
                      className="col-span-2 inline-flex h-9 items-center justify-center gap-2 bg-[var(--color-orange)] px-4 text-[13px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                    >
                      <CariIcon name="plus" size={15} />
                      Crear reseña
                    </button>
                  </form>
                  <div className="mt-3 border-t border-white/10 pt-3">
                    <p className="mb-2 font-display text-[10px] uppercase tracking-[0.14em] text-[var(--color-muted)]">Vista previa</p>
                    <div className="border border-white/10 bg-[var(--color-bg)]/40 px-2.5 py-2">
                      <div className="flex items-center gap-1.5">
                        <StarPick value={newResena.estrellas} label={`${newResena.estrellas} de 5`} size={12} />
                        <p className="truncate text-[13px] font-semibold text-white">{newResena.autor || "@cliente"}</p>
                      </div>
                      <p className="mt-1 line-clamp-3 text-[11px] leading-snug text-white/50">
                        {newResena.texto || "El comentario se ve acá, como en la home."}
                      </p>
                    </div>
                  </div>
                </Card>
              </div>
              }
              list={
              <div className="flex min-w-0 flex-col lg:min-h-0 lg:overflow-hidden">
                <div className="mb-1.5 flex shrink-0 items-baseline justify-between gap-3">
                  <h2 className="font-display text-[13px] uppercase tracking-tight text-white">Reseñas</h2>
                  <span className="text-[10.5px] uppercase tracking-[0.14em] text-white/55">
                    {resenas.length} {resenas.length === 1 ? "ítem" : "ítems"}
                  </span>
                </div>
                {resenas.length === 0 ? (
                  <div className="min-h-0 flex-1">
                    <div className="border border-dashed border-white/12 bg-[var(--color-panel)] px-4 py-8 text-center">
                      <span className="inline-flex h-10 w-10 items-center justify-center bg-white/[0.06] text-[var(--color-orange)]">
                        <CariIcon name="star" size={18} />
                      </span>
                      <p className="mt-3 text-[13px] font-semibold text-white">Sin reseñas todavía</p>
                      <p className="mt-1 text-[12px] text-[var(--color-muted)]">Creá la primera con + Nueva reseña.</p>
                    </div>
                  </div>
                ) : (
                  <ul className="border border-white/10 lg:cari-scroll-ghost lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain lg:pr-3">
                    {resenas.map((r) => (
                      <li
                        key={r.id}
                        className="flex flex-wrap items-center gap-2 border-b border-white/[0.06] px-2 py-1.5 last:border-b-0 sm:flex-nowrap sm:gap-2.5"
                      >
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center bg-white/[0.06] text-[var(--color-orange)]">
                          <span className="font-display text-[13px] leading-none">
                            {(r.autor || "?").replace(/^@/, "").slice(0, 1).toUpperCase()}
                          </span>
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StarPick value={r.estrellas} label={`${r.estrellas} de 5 estrellas`} size={12} />
                            <p className="truncate text-[13px] font-semibold leading-tight text-white">{r.autor}</p>
                            {r.destacado && <Badge tone="orange">Dest.</Badge>}
                            {!r.activo && <Badge tone="neutral">Oculta</Badge>}
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-white/45">{r.texto}</p>
                        </div>
                        <Toggle
                          checked={r.destacado}
                          label={`Destacada: ${r.autor}`}
                          onChange={() => void toggleResenaDestacado(r)}
                        />
                        <Toggle
                          checked={r.activo}
                          label={`Visible: ${r.autor}`}
                          onChange={() => void toggleResenaActivo(r)}
                        />
                        <div className="flex w-full shrink-0 items-center justify-end gap-0.5 sm:w-auto">
                          <IconButton size="sm" label="Editar reseña" onClick={() => setEditResena(r)}>
                            <Icon name="edit" className="h-3.5 w-3.5" />
                          </IconButton>
                          <IconButton size="sm" label="Eliminar reseña" variant="danger" onClick={() => askDeleteResena(r)}>
                            <Icon name="trash" className="h-3.5 w-3.5" />
                          </IconButton>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              }
            />
          )}

          {/* CONTENIDO */}
          {tab === "contenido" && (() => {
            const pendingCatCount = Object.values(pendingCatPhotos).filter(Boolean).length;
            const cerrado = contentValue("ops", "cerrado") === "1";
            const deliveryLocal = contentValue("ops", "delivery_local", "1") !== "0";
            const deliveryExterno = contentValue("ops", "delivery_externo", "0") === "1";
            const horarioRaw = contentValue("ops", "horario", "Mo-Su 17:00-23:00");
            const horarioParts = parseOpeningHoursParts(horarioRaw) ?? {
              startDay: "Mo" as DayCode,
              endDay: "Su" as DayCode,
              openTime: "17:00",
              closeTime: "23:00",
            };
            const openStatus = getOpenStatus(horarioRaw, cerrado);
            const updateHorario = (patch: Partial<typeof horarioParts>) => {
              const next = { ...horarioParts, ...patch };
              setContentValue("ops", "horario", formatOpeningHours(next));
            };
            const textRows = content.filter(
              (row) => row.section_key === "home" || row.section_key === "contacto",
            );
            return (
            <MobileSplitView
              wide
              listLabel="Fotos"
              formLabel="Horario y textos"
              form={
              <div className="lg:cari-scroll-ghost lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain">
                <Card className="p-3">
                  <div className="mb-3 flex items-center justify-between gap-2 border-b border-white/10 pb-2">
                    <div>
                      <h2 className="font-display text-[13px] uppercase tracking-tight text-white">Operación</h2>
                      <p className="mt-0.5 text-[11px] text-[var(--color-muted)]">Cierre manual y horario del checkout</p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void saveContent(
                          [
                            { section: "ops", field: "horario" },
                            { section: "ops", field: "cerrado" },
                            { section: "ops", field: "delivery_local" },
                            { section: "ops", field: "delivery_externo" },
                          ],
                          "Horario guardado",
                        )
                      }
                      aria-label="Guardar horario y operación"
                      title="Guardar horario y operación"
                      className="inline-flex h-9 items-center justify-center gap-1.5 bg-[var(--color-orange)] px-3 text-[13px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                    >
                      <CariIcon name="check" size={15} />
                      Guardar
                    </button>
                  </div>
                  <label className="flex items-center justify-between gap-2 border border-white/10 bg-[var(--color-bg)]/40 px-3 py-2">
                    <span className="text-[12px] text-white/60">{cerrado ? "Cerrado ahora" : "Abierto (horario)"}</span>
                    <Toggle
                      checked={cerrado}
                      label={cerrado ? "Cerrado ahora" : "Abierto (según horario)"}
                      onChange={() => setContentValue("ops", "cerrado", cerrado ? "0" : "1")}
                    />
                  </label>
                  <label className="mt-2 flex items-center justify-between gap-2 border border-white/10 bg-[var(--color-bg)]/40 px-3 py-2">
                    <span className="text-[12px] text-white/60">
                      {deliveryLocal ? "Delivery del local activo" : "Delivery del local apagado"}
                    </span>
                    <Toggle
                      checked={deliveryLocal}
                      label={deliveryLocal ? "Delivery del local activo" : "Delivery del local apagado"}
                      onChange={() => setContentValue("ops", "delivery_local", deliveryLocal ? "0" : "1")}
                    />
                  </label>
                  <label className="mt-2 flex items-center justify-between gap-2 border border-white/10 bg-[var(--color-bg)]/40 px-3 py-2">
                    <span className="text-[12px] text-white/60">
                      {deliveryExterno ? "Motorizado externo activo" : "Motorizado externo apagado"}
                    </span>
                    <Toggle
                      checked={deliveryExterno}
                      label={deliveryExterno ? "Motorizado externo activo" : "Motorizado externo apagado"}
                      onChange={() => setContentValue("ops", "delivery_externo", deliveryExterno ? "0" : "1")}
                    />
                  </label>
                  <div className="mt-2.5 grid grid-cols-2 gap-2">
                    <label className="block min-w-0">
                      <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--color-muted)]">
                        Desde
                      </span>
                      <MenuSelect
                        label="Desde"
                        value={horarioParts.startDay}
                        onChange={(startDay) => updateHorario({ startDay: startDay as DayCode })}
                        options={DAY_OPTIONS.map((d) => ({ value: d.code, label: d.label }))}
                      />
                    </label>
                    <label className="block min-w-0">
                      <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--color-muted)]">
                        Hasta
                      </span>
                      <MenuSelect
                        label="Hasta"
                        value={horarioParts.endDay}
                        onChange={(endDay) => updateHorario({ endDay: endDay as DayCode })}
                        options={DAY_OPTIONS.map((d) => ({ value: d.code, label: d.label }))}
                      />
                    </label>
                    <label className="block min-w-0">
                      <span className="mb-1 flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--color-muted)]">
                        <CariIcon name="clock" size={12} />
                        Abre
                      </span>
                      <input
                        type="time"
                        className={compactField}
                        value={horarioParts.openTime}
                        onChange={(e) => e.target.value && updateHorario({ openTime: e.target.value })}
                      />
                    </label>
                    <label className="block min-w-0">
                      <span className="mb-1 flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--color-muted)]">
                        <CariIcon name="clock" size={12} />
                        Cierra
                      </span>
                      <input
                        type="time"
                        className={compactField}
                        value={horarioParts.closeTime}
                        onChange={(e) => e.target.value && updateHorario({ closeTime: e.target.value })}
                      />
                    </label>
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2 text-[11px]">
                    <span className="inline-flex items-center gap-1.5 text-white/60">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          openStatus.open ? "bg-emerald-400" : "bg-[var(--color-orange)]"
                        }`}
                        aria-hidden="true"
                      />
                      Estado actual: <strong className="text-white">{openStatus.label}</strong>
                    </span>
                    <span className="font-mono text-[10px] text-white/35">{horarioRaw}</span>
                  </div>
                </Card>

                <Card className="mt-3 p-3">
                  <div className="mb-3 flex items-center justify-between gap-2 border-b border-white/10 pb-2">
                    <div>
                      <h2 className="font-display text-[13px] uppercase tracking-tight text-white">Textos</h2>
                      <p className="mt-0.5 text-[11px] text-[var(--color-muted)]">Home y contacto. El pago se edita en Métodos de pago.</p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void saveContent(
                          content
                            .filter((row) => row.section_key === "home" || row.section_key === "contacto")
                            .map((row) => ({ section: row.section_key, field: row.field_key })),
                          "Textos guardados",
                        )
                      }
                      aria-label="Guardar textos"
                      title="Guardar textos"
                      className="inline-flex h-9 items-center justify-center gap-1.5 bg-[var(--color-orange)] px-3 text-[13px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                    >
                      <CariIcon name="check" size={15} />
                      Guardar
                    </button>
                  </div>
                  <div className="grid gap-2">
                    {textRows.map((row) => {
                      const key = `${row.section_key}.${row.field_key}`;
                      return (
                        <label key={key} className="block min-w-0">
                          <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--color-muted)]">
                            {CONTENT_LABELS[key] || key}
                          </span>
                          <textarea
                            className={compactField}
                            rows={2}
                            value={row.value_text || ""}
                            onChange={(e) => setContentValue(row.section_key, row.field_key, e.target.value)}
                          />
                        </label>
                      );
                    })}
                  </div>
                </Card>
              </div>
              }
              list={
              <div className="flex min-w-0 flex-col lg:min-h-0 lg:overflow-hidden">
                <div className="mb-1.5 flex shrink-0 flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-[13px] uppercase tracking-tight text-white">Categorías · Inicio</h2>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10.5px] uppercase tracking-[0.14em] text-white/55">
                      {pendingCatCount === 0
                        ? "Sin cambios"
                        : `${pendingCatCount} pendiente${pendingCatCount === 1 ? "" : "s"}`}
                    </span>
                    <button
                      type="button"
                      onClick={discardCatPhotoChanges}
                      disabled={pendingCatCount === 0 || catSaving}
                      className="inline-flex h-8 items-center border border-white/15 px-2.5 text-[12px] font-medium text-white/70 transition hover:border-white/30 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Descartar
                    </button>
                    <button
                      type="button"
                      onClick={() => void saveCategoryPhotos()}
                      disabled={pendingCatCount === 0 || catSaving}
                      className="inline-flex h-8 items-center gap-1.5 bg-[var(--color-orange)] px-2.5 text-[12px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {catSaving ? <Spinner /> : <CariIcon name="check" size={13} />}
                      {catSaving ? "Guardando…" : "Guardar"}
                    </button>
                  </div>
                </div>

                <div className="lg:cari-scroll-ghost lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain lg:pr-3">
                  <div className="grid grid-cols-2 gap-1.5 lg:grid-cols-4">
                    {[...categories]
                      .sort((a, b) => a.orden - b.orden)
                      .map((cat, i) => {
                        const pending = pendingCatPhotos[cat.id];
                        const big = i === 0;
                        const display = resolveMediaSrc(
                          pending?.previewUrl ||
                            sitePhotoValue(`cat_${cat.id}`, CAT_PHOTO_FALLBACK[cat.id] || "/media/burger-bacon.jpg"),
                        );
                        return (
                          <div
                            key={cat.id}
                            className={`relative overflow-hidden bg-[var(--color-tile)] ${
                              big
                                ? "col-span-2 min-h-[160px] sm:row-span-2 sm:min-h-[200px]"
                                : "min-h-[7.5rem] sm:min-h-[96px]"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => catInputRefs.current[cat.id]?.click()}
                              className="group absolute inset-0 block w-full text-left"
                              aria-label={`Cambiar foto de ${cat.nombre}`}
                            >
                              {display && (
                                <img
                                  src={display}
                                  alt=""
                                  loading="lazy"
                                  className="absolute inset-0 h-full w-full object-cover"
                                  onError={(event) => {
                                    const fallback = resolveMediaSrc(mediaFallback(CAT_PHOTO_FALLBACK[cat.id] || "/media/burger-bacon.jpg"));
                                    if (fallback && event.currentTarget.getAttribute("src") !== fallback) {
                                      event.currentTarget.src = fallback;
                                    }
                                  }}
                                />
                              )}
                              <span className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
                              <span className="absolute inset-x-0 bottom-0 p-2">
                                <span className="block text-[8px] font-bold uppercase tracking-[0.18em] text-[var(--color-orange)]">
                                  {CAT_TAGLINES[cat.id] || "Imperdible"}
                                </span>
                                <span className="font-display mt-0.5 block text-[12px] uppercase leading-tight text-white">
                                  {cat.nombre}
                                </span>
                              </span>
                              <span className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center bg-black/55 text-white opacity-0 transition group-hover:opacity-100">
                                <CariIcon name="camera" size={13} />
                              </span>
                              {pending && (
                                <span className="absolute left-1.5 top-1.5">
                                  <Badge tone="orange">Cambios</Badge>
                                </span>
                              )}
                            </button>
                            <input
                              ref={(el) => {
                                catInputRefs.current[cat.id] = el;
                              }}
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) stageCatPhoto(cat.id, f);
                                e.currentTarget.value = "";
                              }}
                            />
                          </div>
                        );
                      })}
                  </div>

                  <div className="mb-1.5 mt-4 flex items-baseline justify-between gap-3">
                    <h2 className="font-display text-[13px] uppercase tracking-tight text-white">Fotos del sitio</h2>
                    <span className="text-[10px] uppercase tracking-[0.14em] text-[var(--color-muted)]">
                      {SITE_PHOTOS.length} {SITE_PHOTOS.length === 1 ? "slot" : "slots"}
                    </span>
                  </div>
                  <p className="mb-2 text-[11px] text-[var(--color-muted)]">Tocá una foto para reemplazarla. Se guarda al instante.</p>
                  <div className="grid grid-cols-2 gap-1.5 lg:grid-cols-4">
                    {SITE_PHOTOS.map((slot) => (
                      <article key={slot.key} className="min-w-0">
                        <PhotoPicker
                          image={sitePhotoValue(slot.key, slot.fallback)}
                          alt={`${slot.apartado} · ${slot.label}`}
                          onChange={(f) => void changeSitePhoto(slot.key, f)}
                          className="aspect-[4/3] w-full"
                        />
                        <p className="mt-1.5 truncate text-[12px] font-semibold leading-tight text-white">{slot.label}</p>
                        <p className="text-[10px] uppercase tracking-[0.12em] text-[var(--color-muted)]">{slot.apartado}</p>
                      </article>
                    ))}
                  </div>
                </div>
              </div>
              }
            />
            );
          })()}

          {tab === "pedidos" && supabase && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden py-3 md:pr-3">
              <Suspense fallback={<GmPedidosSkeleton />}>
                <PedidosDesk
                  supabase={supabase}
                  success={success}
                  error={error}
                  focusCodigo={pedidoFocus}
                />
              </Suspense>
            </div>
          )}
          {tab === "reparto" && supabase && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden py-3 md:pr-3">
              <Suspense fallback={<GmRepartoSkeleton />}>
                <RepartoPanel
                  supabase={supabase}
                  onOpenPedido={(codigo) => {
                    setPedidoFocus(codigo);
                    selectTab("pedidos");
                  }}
                />
              </Suspense>
            </div>
          )}
          {tab === "ventas" && supabase && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden py-3 md:pr-3">
              <Suspense fallback={<GmSalesSkeleton />}>
                <SalesDashboard
                  supabase={supabase}
                  onOpenPedido={(codigo) => {
                    setPedidoFocus(codigo);
                    selectTab("pedidos");
                  }}
                />
              </Suspense>
            </div>
          )}
        </div>
      </div>

      {/* Overlays */}
      <ConfirmDialog request={confirmReq} onClose={() => setConfirmReq(null)} />
      {atajosOpen && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="Atajos del panel">
          <div className="w-full max-w-sm border border-white/10 bg-[var(--color-panel)] p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-[15px] uppercase tracking-tight">Atajos</h2>
              <button type="button" onClick={() => setAtajosOpen(false)} className="min-h-11 px-2 text-[13px] text-white/70">
                Cerrar
              </button>
            </div>
            <ul className="space-y-1.5 text-[13px] text-white/80">
              {TAB_ITEMS.filter((t) => tabActiva(modulos, t.id) && tabPermitida(permisos, t.id)).map((t) => (
                <li key={t.id} className="flex justify-between gap-3">
                  <span>{t.label}</span>
                  <kbd className="text-[var(--color-orange)]">{t.short}</kbd>
                </li>
              ))}
              <li className="flex justify-between gap-3"><span>Nuevo ítem</span><kbd className="text-[var(--color-orange)]">N</kbd></li>
              <li className="flex justify-between gap-3"><span>Búsqueda</span><kbd className="text-[var(--color-orange)]">Ctrl K</kbd></li>
            </ul>
          </div>
        </div>
      )}
      {paletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette
            items={items}
            categories={categories}
            promoTitles={promos.map((p) => ({ id: p.id, titulo: p.titulo }))}
            open={paletteOpen}
            onClose={() => setPaletteOpen(false)}
            onAction={handlePaletteAction}
            lookupPedido={lookupPedido}
          />
        </Suspense>
      )}
      <ToastHost toasts={toasts} onDismiss={dismiss} onAction={(id) => {
        const t = toasts.find((x) => x.id === id);
        t?.action?.onAction();
        dismiss(id);
      }} />

      {editItem && (
        <Suspense fallback={null}>
          <ItemEditModal item={editItem} categories={categories} onClose={() => setEditItem(null)} onSave={saveItemFull} />
        </Suspense>
      )}

      {editPromo && (
        <PromoEditModal promo={editPromo} onClose={() => setEditPromo(null)} onSave={savePromoEdit} />
      )}

      {editResena && (
        <ReviewEditModal resena={editResena} onClose={() => setEditResena(null)} onSave={saveResenaEdit} />
      )}

      {zoomMedia && (
        <div
          ref={zoomDialogRef}
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/90 p-4"
          onClick={() => setZoomMedia(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Imagen en grande"
        >
          {zoomMedia.kind === "image" ? (
            <img src={zoomMedia.public_url} alt={zoomMedia.alt || ""} className="max-h-full max-w-full object-contain" />
          ) : (
            <video src={zoomMedia.public_url} className="max-h-full max-w-full" controls autoPlay />
          )}
          <button
            type="button"
            onClick={() => setZoomMedia(null)}
            aria-label="Cerrar imagen"
            className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center border border-white/15 bg-black/50 text-white/70 transition hover:text-white"
          >
            <CariIcon name="x" size={18} />
          </button>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Promo edit modal                                                    */
/* ------------------------------------------------------------------ */

function PromoEditModal({
  promo,
  onClose,
  onSave,
}: {
  promo: PromoRow;
  onClose: () => void;
  onSave: (promo: PromoRow, draft: { titulo: string; copy: string; descuento_pct: number; activo: boolean; starts_at: string; ends_at: string }) => Promise<void>;
}) {
  const [draft, setDraft] = useState({
    titulo: promo.titulo,
    copy: promo.copy || "",
    descuento_pct: promo.descuento_pct ?? 0,
    activo: promo.activo,
    starts_at: promo.starts_at ? promo.starts_at.slice(0, 16) : "",
    ends_at: promo.ends_at ? promo.ends_at.slice(0, 16) : "",
  });
  const [busy, setBusy] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const set = <K extends keyof typeof draft>(k: K, v: (typeof draft)[K]) => setDraft((d) => ({ ...d, [k]: v }));

  useModalLock({ open: true, containerRef: dialogRef, onClose });

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={`Editar promo ${promo.titulo}`}>
      <button type="button" tabIndex={-1} aria-label="Cerrar edición" className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div ref={dialogRef} className="relative flex max-h-[90svh] w-full max-w-lg flex-col overflow-hidden border border-white/10 bg-[var(--color-panel)] shadow-[var(--shadow-lift)] sm:w-[28rem]">
        <header className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-3">
          <h3 className="font-display text-[13px] uppercase tracking-tight text-white">Editar promo</h3>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="inline-flex h-9 w-9 items-center justify-center text-white/50 transition hover:text-white">
            <CariIcon name="x" size={16} />
          </button>
        </header>

        <form
          className="cari-scroll-ghost grid min-h-0 flex-1 grid-cols-2 gap-2 overflow-y-auto overscroll-contain p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              await onSave(promo, draft);
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="col-span-2">
            <input required placeholder="Título" className={compactField} value={draft.titulo} onChange={(e) => set("titulo", e.target.value)} />
          </div>
          <textarea rows={2} placeholder="Copy (opcional)" className={`${compactField} col-span-2`} value={draft.copy} onChange={(e) => set("copy", e.target.value)} />
          <div className="relative">
            <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] text-white/35">%</span>
            <input type="number" aria-label="Descuento porcentual" className={`${compactField} pl-6`} value={draft.descuento_pct} onChange={(e) => set("descuento_pct", Number(e.target.value))} />
          </div>
          <label className="flex items-center justify-between gap-2 border border-white/10 bg-[var(--color-bg)]/40 px-3">
            <span className="text-[12px] text-white/60">Activa</span>
            <Toggle checked={draft.activo} label="Activa" onChange={() => set("activo", !draft.activo)} />
          </label>
          <label className="col-span-2 block min-w-0">
            <span className="mb-1 flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--color-muted)]">
              <CariIcon name="calendar" size={12} />
              Desde
            </span>
            <input type="datetime-local" className={`${compactField} min-w-0 [color-scheme:dark]`} value={draft.starts_at} onChange={(e) => set("starts_at", e.target.value)} />
          </label>
          <label className="col-span-2 block min-w-0">
            <span className="mb-1 flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--color-muted)]">
              <CariIcon name="calendar" size={12} />
              Hasta
            </span>
            <input type="datetime-local" className={`${compactField} min-w-0 [color-scheme:dark]`} value={draft.ends_at} onChange={(e) => set("ends_at", e.target.value)} />
          </label>
          <div className="col-span-2 mt-1">
            <PromoBannerPreview titulo={draft.titulo} copy={draft.copy} descuento={draft.descuento_pct} />
          </div>
          <button type="button" onClick={onClose} className="inline-flex h-9 items-center justify-center border border-white/15 bg-white/[0.04] px-4 text-[13px] font-medium text-white/80 transition hover:bg-white/10">
            Cancelar
          </button>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex h-9 items-center justify-center gap-2 bg-[var(--color-orange)] px-4 text-[13px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)] disabled:opacity-60"
          >
            {busy && <Spinner />}
            Guardar
          </button>
        </form>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Review edit modal                                                   */
/* ------------------------------------------------------------------ */

function ReviewEditModal({
  resena,
  onClose,
  onSave,
}: {
  resena: ResenaRow;
  onClose: () => void;
  onSave: (r: ResenaRow, draft: { autor: string; texto: string; estrellas: number; destacado: boolean; activo: boolean }) => Promise<void>;
}) {
  const [draft, setDraft] = useState({
    autor: resena.autor,
    texto: resena.texto,
    estrellas: resena.estrellas,
    destacado: resena.destacado,
    activo: resena.activo,
  });
  const [busy, setBusy] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const set = <K extends keyof typeof draft>(k: K, v: (typeof draft)[K]) => setDraft((d) => ({ ...d, [k]: v }));

  useModalLock({ open: true, containerRef: dialogRef, onClose });

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={`Editar reseña de ${resena.autor}`}>
      <button type="button" tabIndex={-1} aria-label="Cerrar edición" className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div ref={dialogRef} className="relative flex max-h-[90svh] w-full max-w-lg flex-col overflow-hidden border border-white/10 bg-[var(--color-panel)] shadow-[var(--shadow-lift)] sm:w-[28rem]">
        <header className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-3">
          <h3 className="font-display text-[13px] uppercase tracking-tight text-white">Editar reseña</h3>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="inline-flex h-9 w-9 items-center justify-center text-white/50 transition hover:text-white">
            <CariIcon name="x" size={16} />
          </button>
        </header>

        <form
          className="cari-scroll-ghost grid min-h-0 flex-1 grid-cols-2 gap-2 overflow-y-auto overscroll-contain p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              await onSave(resena, draft);
            } finally {
              setBusy(false);
            }
          }}
        >
          <input
            required
            placeholder="Autor o @handle"
            className={`${compactField} col-span-2`}
            value={draft.autor}
            onChange={(e) => set("autor", e.target.value)}
          />
          <textarea
            required
            rows={3}
            placeholder="Texto de la reseña"
            className={`${compactField} col-span-2`}
            value={draft.texto}
            onChange={(e) => set("texto", e.target.value)}
          />
          <div className="col-span-2 flex items-center justify-between border border-white/10 bg-[var(--color-bg)]/40 px-3 py-2">
            <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--color-muted)]">Estrellas</span>
            <StarPick value={draft.estrellas} label="Estrellas de la reseña" onChange={(n) => set("estrellas", n)} />
          </div>
          <label className="flex items-center justify-between gap-2 border border-white/10 bg-[var(--color-bg)]/40 px-3 py-2">
            <span className="text-[12px] text-white/60">Destacada</span>
            <Toggle checked={draft.destacado} label="Destacada" onChange={() => set("destacado", !draft.destacado)} />
          </label>
          <label className="flex items-center justify-between gap-2 border border-white/10 bg-[var(--color-bg)]/40 px-3 py-2">
            <span className="text-[12px] text-white/60">Visible</span>
            <Toggle checked={draft.activo} label="Visible" onChange={() => set("activo", !draft.activo)} />
          </label>
          <div className="col-span-2 border border-white/10 bg-[var(--color-bg)]/40 px-2.5 py-2">
            <div className="flex items-center gap-1.5">
              <StarPick value={draft.estrellas} label={`${draft.estrellas} de 5`} size={12} />
              <p className="truncate text-[13px] font-semibold text-white">{draft.autor || "@cliente"}</p>
            </div>
            <p className="mt-1 line-clamp-3 text-[11px] leading-snug text-white/50">
              {draft.texto || "El comentario se ve acá, como en la home."}
            </p>
          </div>
          <button type="button" onClick={onClose} className="inline-flex h-9 items-center justify-center border border-white/15 bg-white/[0.04] px-4 text-[13px] font-medium text-white/80 transition hover:bg-white/10">
            Cancelar
          </button>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex h-9 items-center justify-center gap-2 bg-[var(--color-orange)] px-4 text-[13px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)] disabled:opacity-60"
          >
            {busy && <Spinner />}
            Guardar
          </button>
        </form>
      </div>
    </div>
  );
}
