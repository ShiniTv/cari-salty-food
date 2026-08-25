import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { createBrowserClient, getSupabaseEnv, isGmUser } from "../../lib/supabase/client";
import { CATEGORIES, MENU_ITEMS, type MenuCategory, type MenuItem } from "../../data/menu";
import { validateMediaFile } from "../../lib/mediaUpload";
import {
  Badge,
  Card,
  EmptyState,
  Icon,
  IconButton,
  inputClass,
  labelClass,
  PhotoPicker,
  PillButton,
  ScriptLogo,
  Segmented,
  Spinner,
  Toggle,
} from "./ui";
import { CariMorphIcon } from "../ui/CariIcon";
import { ToastHost, useToasts } from "./Toast";
import { ConfirmDialog, type ConfirmRequest } from "./ConfirmDialog";
import { ItemEditModal, toEditable, type EditableItem } from "./ItemEditModal";
import { CommandPalette, type PaletteAction } from "./CommandPalette";
import { PedidosDesk } from "./PedidosDesk";
import { SalesDashboard } from "./SalesDashboard";

type Tab = "menu" | "pedidos" | "ventas" | "promos" | "media" | "contenido" | "reseñas";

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

function toLocalItems(rows: {
  id: string;
  categoria: string;
  titulo: string;
  descripcion: string | null;
  imagen_url: string | null;
  media_id?: string | null;
  precio: number;
  disponible: boolean;
  orden: number;
  destacado: boolean;
  nuevo: boolean;
}[]): MenuItem[] {
  return rows.map((r) => ({
    id: r.id,
    category: r.categoria as MenuItem["category"],
    title: r.titulo,
    description: r.descripcion || "",
    price: Number(r.precio),
    image: r.imagen_url || undefined,
    mediaId: r.media_id || undefined,
    disponible: r.disponible,
    orden: r.orden,
    destacado: r.destacado,
    nuevo: r.nuevo,
  }));
}

/* ------------------------------------------------------------------ */
/* Tabs                                                                */
/* ------------------------------------------------------------------ */

const TAB_ITEMS: { id: Tab; label: string; short: string }[] = [
  { id: "menu", label: "Menú", short: "M" },
  { id: "pedidos", label: "Pedidos", short: "O" },
  { id: "ventas", label: "Ventas", short: "V" },
  { id: "promos", label: "Promos", short: "P" },
  { id: "media", label: "Imágenes", short: "I" },
  { id: "reseñas", label: "Reseñas", short: "R" },
  { id: "contenido", label: "Contenido", short: "C" },
];

const SITE_PHOTOS: { key: string; label: string; apartado: string; fallback: string }[] = [
  { key: "hero_bg", label: "Fondo del hero", apartado: "Inicio", fallback: "/media/hero-bg.png" },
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

function promoStatus(p: PromoRow): { label: string; tone: "green" | "blue" | "red" | "neutral" } {
  if (!p.activo) return { label: "Inactiva", tone: "neutral" };
  const now = Date.now();
  if (p.starts_at && new Date(p.starts_at).getTime() > now) return { label: "Próxima", tone: "blue" };
  if (p.ends_at && new Date(p.ends_at).getTime() < now) return { label: "Vencida", tone: "red" };
  return { label: "Activa", tone: "green" };
}

/* ------------------------------------------------------------------ */
/* Panel skeleton (initial load)                                       */
/* ------------------------------------------------------------------ */

function PanelSkeleton() {
  return (
    <div className="flex min-h-svh flex-1 flex-col text-white">
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[var(--color-bg)]/85 backdrop-blur-xl">
        <div className="mx-auto flex h-[52px] w-[var(--container)] items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ScriptLogo size="text-[1.35rem]" />
            <span className="h-3 w-8 animate-pulse bg-white/10" />
          </div>
          <div className="flex items-center gap-3">
            <span className="h-3 w-40 animate-pulse bg-white/10" />
            <span className="h-8 w-16 animate-pulse bg-white/10" />
          </div>
        </div>
      </header>
      <main className="flex-1">
        <div className="mx-auto mt-5 w-[var(--container)] space-y-6">
          <div className="h-8 w-44 animate-pulse bg-white/10" />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="border border-white/10 bg-[var(--color-panel)] p-3">
                <div className="aspect-[4/3] w-full animate-pulse bg-white/5" />
                <div className="mt-3 h-4 w-3/4 animate-pulse bg-white/10" />
                <div className="mt-2 h-4 w-1/3 animate-pulse bg-white/10" />
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}

/* ------------------------------------------------------------------ */

export function GmApp() {
  const { configured } = getSupabaseEnv();
  const supabase = useMemo(() => createBrowserClient(), []);
  const [user, setUser] = useState<User | null>(null);
  const [isGm, setIsGm] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authMsg, setAuthMsg] = useState("");
  const [tab, setTab] = useState<Tab>("menu");
  const [navOpen, setNavOpen] = useState(false);
  const [items, setItems] = useState<MenuItem[]>(MENU_ITEMS);
  const [media, setMedia] = useState<MediaRow[]>([]);
  const [promos, setPromos] = useState<PromoRow[]>([]);
  const [resenas, setResenas] = useState<ResenaRow[]>([]);
  const [categories, setCategories] = useState<MenuCategory[]>(CATEGORIES);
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
    { section_key: "pago", field_key: "titular", value_text: "Cari Salty Food" },
    { section_key: "pago", field_key: "pago_movil", value_text: "0426-0478368" },
    { section_key: "pago", field_key: "banco", value_text: "Consultar por el panel" },
    {
      section_key: "pago",
      field_key: "instrucciones",
      value_text: "Realizá el pago por Pago Móvil o transferencia y subí el comprobante en tu enlace de pedido.",
    },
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
  const [search, setSearch] = useState("");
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
  const newTitleRef = useRef<HTMLInputElement>(null);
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

  /* ---- Load all remote data ---- */
  const loadAll = useCallback(async () => {
    if (!supabase) return;
    setRefreshing(true);
    try {
      const [
        { data: remoteItems },
        { data: remoteContent },
        { data: remoteMedia },
        { data: remotePromos },
        { data: remoteCats },
        { data: remoteResenas },
      ] = await Promise.all([
        supabase.from("items").select("*").order("orden"),
        supabase.from("site_content").select("section_key, field_key, value_text"),
        supabase.from("media_assets").select("*").order("created_at", { ascending: false }).limit(100),
        supabase.from("promotions").select("*").order("orden"),
        supabase.from("categorias").select("id, nombre, orden").order("orden"),
        supabase
          .from("resenas")
          .select("*")
          .order("destacado", { ascending: false })
          .order("created_at", { ascending: false }),
      ]);

      if (remoteItems?.length) setItems(toLocalItems(remoteItems));
      if (remoteContent?.length) {
        const pagoDefaults: ContentRow[] = [
          { section_key: "pago", field_key: "titular", value_text: "Cari Salty Food" },
          { section_key: "pago", field_key: "pago_movil", value_text: "0426-0478368" },
          { section_key: "pago", field_key: "banco", value_text: "Consultar por el panel" },
          {
            section_key: "pago",
            field_key: "instrucciones",
            value_text:
              "Realizá el pago por Pago Móvil o transferencia y subí el comprobante en tu enlace de pedido.",
          },
        ];
        const merged = [...(remoteContent as ContentRow[])];
        for (const d of pagoDefaults) {
          if (!merged.some((r) => r.section_key === d.section_key && r.field_key === d.field_key)) {
            merged.push(d);
          }
        }
        setContent(merged);
      }
      if (remoteMedia) setMedia(remoteMedia as MediaRow[]);
      if (remotePromos) setPromos(remotePromos as PromoRow[]);
      if (remoteResenas) setResenas(remoteResenas as ResenaRow[]);
      if (remoteCats?.length) {
        setCategories(remoteCats.map((c) => ({ id: c.id as MenuCategory["id"], nombre: c.nombre, orden: c.orden })));
      }
      setLoadError("");
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Error cargando datos.");
    } finally {
      setRefreshing(false);
    }
  }, [supabase]);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    supabase.auth.getSession().then(async ({ data }) => {
      const u = data.session?.user ?? null;
      setUser(u);
      if (u) {
        const gm = await isGmUser(supabase, u.id);
        setIsGm(gm);
        if (gm) await loadAll();
      }
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange(async (_e, session) => {
      const u = session?.user ?? null;
      setUser(u);
      if (u) {
        const gm = await isGmUser(supabase, u.id);
        setIsGm(gm);
        if (gm) await loadAll();
      } else {
        setIsGm(false);
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [supabase, loadAll]);

  /* ---- Keyboard shortcuts (ignore while typing) ---- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "m") setTab("menu");
      else if (k === "o") setTab("pedidos");
      else if (k === "v") setTab("ventas");
      else if (k === "p") setTab("promos");
      else if (k === "i") setTab("media");
      else if (k === "r") setTab("reseñas");
      else if (k === "c") setTab("contenido");
      else if (k === "n") {
        setTab("menu");
        requestAnimationFrame(() => newTitleRef.current?.focus());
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
  }, []);

  useEffect(() => {
    return () => {
      catPreviewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      catPreviewUrlsRef.current.clear();
    };
  }, []);

  async function login(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setAuthMsg("");
    const { error: authError } = await supabase.auth.signInWithPassword({ email, password });
    if (authError) setAuthMsg(authError.message);
  }

  async function magicLink(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    const { error: authError } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${window.location.origin}/gm` },
    });
    setAuthMsg(authError ? authError.message : "Revisá tu correo para el magic link.");
  }

  async function logout() {
    await supabase?.auth.signOut();
  }

  /* ---- Items: patch (optimistic + rollback + toast) ---- */
  async function saveItemPatch(item: MenuItem, patch: Partial<MenuItem>) {
    if (!supabase) return;
    const original = item;
    const next = { ...item, ...patch };
    setItems((prev) => prev.map((i) => (i.id === item.id ? next : i)));
    markSaving(item.id, true);
    const { error: err } = await supabase
      .from("items")
      .update({
        titulo: next.title,
        descripcion: next.description,
        precio: next.price,
        disponible: next.disponible !== false,
        destacado: !!next.destacado,
        nuevo: !!next.nuevo,
        imagen_url: next.image || null,
        media_id: next.mediaId || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", item.id);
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
    const { error: err } = await supabase
      .from("items")
      .update({
        titulo: draft.title,
        descripcion: draft.description,
        precio: draft.price,
        categoria: draft.category,
        disponible: draft.disponible,
        destacado: draft.destacado,
        nuevo: draft.nuevo,
        updated_at: new Date().toISOString(),
      })
      .eq("id", draft.id);
    if (err) {
      error(`No se guardó «${draft.title}»: ${err.message}`);
      return;
    }
    setItems((prev) => prev.map((i) => (i.id === draft.id ? { ...i, ...draft } : i)));
    setEditItem(null);
    success("Ítem actualizado");
  }

  async function createItem(e: React.FormEvent) {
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
        if (!supabase) return;
        const { error: err } = await supabase.from("items").delete().eq("id", item.id);
        if (err) {
          error(`No se pudo eliminar: ${err.message}`);
          return;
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
      setTab("menu");
      setEditItem(toEditable(action.item));
    } else if (action.kind === "promo") {
      setTab("promos");
      const p = promos.find((x) => x.id === action.promoId);
      if (p) setEditPromo(p);
    } else if (action.kind === "category") {
      setTab("menu");
      requestAnimationFrame(() => {
        document.getElementById(action.category)?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    } else {
      setTab(action.tab);
    }
  }

  /* ---- Media ---- */
  async function uploadMedia(file: File, alt = "") {
    if (!supabase || !user) return;
    const check = validateMediaFile(file);
    if (!check.ok) {
      error(check.error);
      return;
    }
    const ext = file.name.split(".").pop() || "bin";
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

  function askDeleteMedia(row: MediaRow) {
    setConfirmReq({
      title: "Eliminar archivo",
      message: `¿Borrar «${row.alt || row.path}»? No se puede deshacer (se elimina del almacenamiento).`,
      confirmLabel: "Eliminar",
      danger: true,
      onConfirm: async () => {
        if (!supabase) return;
        await supabase.storage.from("menu-media").remove([row.path]);
        const { error: err } = await supabase.from("media_assets").delete().eq("id", row.id);
        if (err) {
          error(`No se pudo eliminar: ${err.message}`);
          return;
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
    const ext = file.name.split(".").pop() || "bin";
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
    const ext = file.name.split(".").pop() || "bin";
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
    const ext = file.name.split(".").pop() || "bin";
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
    return content.find((r) => r.section_key === "media" && r.field_key === key)?.value_text || fallback;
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
      const ext = p.file.name.split(".").pop() || "bin";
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
  async function savePromo(e: React.FormEvent) {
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
        if (!supabase) return;
        const { error: err } = await supabase.from("promotions").delete().eq("id", p.id);
        if (err) {
          error(`No se pudo eliminar: ${err.message}`);
          return;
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
  async function createResena(e: React.FormEvent) {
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
        if (!supabase) return;
        const { error: err } = await supabase.from("resenas").delete().eq("id", r.id);
        if (err) {
          error(`No se pudo eliminar: ${err.message}`);
          return;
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
  async function saveContent() {
    if (!supabase) return;
    const errors: string[] = [];
    for (const row of content) {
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
    if (errors.length) error(`Errores guardando textos: ${errors.join(" · ")}`);
    else success("Textos guardados");
  }

  /* -------------------------------------------------------------- */
  /* States                                                          */
  /* -------------------------------------------------------------- */

  if (!configured) {
    return (
      <div className="flex min-h-svh flex-1 flex-col items-center justify-center px-5 py-12 text-center text-white">
        <ScriptLogo size="text-4xl" />
        <p className="mt-3 text-[12px] font-semibold uppercase tracking-[0.2em] text-[var(--color-muted)]">Acceso GM</p>
        <h1 className="font-display mt-4 text-[clamp(2rem,5vw,2.75rem)] uppercase leading-none">Configurar Supabase</h1>
        <p className="mt-4 max-w-md text-[15px] leading-relaxed text-[var(--color-muted)]">
          Migraciones + usuario con <code className="text-[var(--color-orange)]">profiles.role = gm</code> y variables de entorno.
        </p>
        <Card className="mt-8 w-full max-w-md p-5">
          <pre className="overflow-x-auto text-left text-xs leading-relaxed text-white/70">{`PUBLIC_SUPABASE_URL=
PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=`}</pre>
        </Card>
        <p className="mt-5 text-xs text-white/40">
          Luego: <code>update profiles set role=&apos;gm&apos; where user_id=&apos;...&apos;;</code>
        </p>
      </div>
    );
  }

  if (loading) return <PanelSkeleton />;

  /* ---------------- LOGIN (Apple-style, centered, no chrome) ---------------- */
  if (!user) {
    return (
      <div className="relative flex min-h-svh flex-1 flex-col items-center justify-center overflow-hidden px-5 py-12">
        <div
          className="pointer-events-none absolute -top-40 left-1/2 h-96 w-96 -translate-x-1/2 rounded-full opacity-25 blur-3xl"
          style={{ background: "radial-gradient(circle, var(--color-orange), transparent 70%)" }}
        />
        <div className="relative w-full max-w-[24rem] text-center">
          <ScriptLogo size="text-4xl" />
          <p className="mt-3 text-[12px] font-semibold uppercase tracking-[0.24em] text-[var(--color-muted)]">Acceso GM</p>
          <h1 className="font-display mt-4 text-[clamp(2rem,6vw,2.75rem)] uppercase leading-[0.95] text-white">
            Entrar al panel
          </h1>
          <p className="mt-2 text-[15px] text-white/45">Privado · Solo rol GM</p>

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
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={`${inputClass} mt-2`}
                />
              </label>

              <button
                type="submit"
                className="flex min-h-12 w-full items-center justify-center bg-[var(--color-orange)] px-5 text-[15px] font-semibold text-black transition duration-[var(--duration-fast)] hover:bg-[var(--color-orange-soft)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
              >
                Continuar
              </button>

              <div className="pt-1 text-center">
                <button
                  type="button"
                  onClick={magicLink}
                  className="inline-flex items-center gap-1 text-[14px] font-medium text-[var(--color-link)] transition hover:underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                >
                  Enviar magic link
                  <span aria-hidden="true">›</span>
                </button>
              </div>
            </form>

            {authMsg && (
              <p className="mt-5 border border-[var(--color-orange)]/30 bg-[var(--color-orange)]/10 px-4 py-2.5 text-center text-sm text-[var(--color-orange-soft)]" role="status">
                {authMsg}
              </p>
            )}
          </Card>

          <p className="mt-6 text-[11px] uppercase tracking-[0.16em] text-white/25">Solo cuentas con rol GM</p>
        </div>
      </div>
    );
  }

  /* ---------------- NO GM ACCESS ---------------- */
  if (!isGm) {
    return (
      <div className="flex min-h-svh flex-1 flex-col items-center justify-center px-5 text-center text-white">
        <ScriptLogo size="text-4xl" />
        <h1 className="font-display mt-5 text-3xl uppercase leading-none">Sin acceso</h1>
        <p className="mt-4 max-w-sm text-[15px] leading-relaxed text-[var(--color-muted)]">
          Tu cuenta (<span className="text-white/80">{user.email}</span>) no tiene rol GM. Pedile al administrador que te
          promueva en <code className="text-xs text-[var(--color-orange)]">profiles</code>.
        </p>
        <PillButton onClick={logout} className="mt-8 border border-white/15 bg-white/[0.04] text-white hover:bg-white/10">
          Cerrar sesión
          <span aria-hidden="true">›</span>
        </PillButton>
      </div>
    );
  }

  /* ---------------- MAIN PANEL ---------------- */
  const q = search.trim().toLowerCase();
  const matchItem = (i: MenuItem) =>
    !q || i.title.toLowerCase().includes(q) || i.description.toLowerCase().includes(q);

  return (
    <div className="flex min-h-svh flex-1 flex-col text-white">
      {/* Apple-style single nav bar */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[var(--color-bg)]/85 backdrop-blur-xl">
        <div className="mx-auto flex h-[52px] w-[var(--container)] items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setNavOpen((open) => !open)}
              aria-label={navOpen ? "Cerrar menú" : "Abrir menú"}
              aria-expanded={navOpen}
              title={navOpen ? "Cerrar menú" : "Abrir menú"}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center text-white/60 transition hover:text-white lg:hidden"
            >
              <CariMorphIcon from="menu" to="x" active={navOpen} size={20} />
            </button>
            <button
              type="button"
              onClick={() => setTab("menu")}
              aria-label="Ir al inicio del panel"
              className="flex min-w-0 items-center gap-2.5"
            >
              <ScriptLogo size="text-[1.35rem]" />
              <span className="font-display text-[13px] uppercase tracking-tight text-white/70">GM</span>
            </button>
          </div>

          <nav className="hidden min-w-0 items-center justify-center gap-1 lg:flex" aria-label="Secciones">
            {TAB_ITEMS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`shrink-0 whitespace-nowrap px-3 py-1.5 text-[13px] font-medium transition duration-[var(--duration-fast)] ${
                  tab === t.id ? "text-white" : "text-white/45 hover:text-white"
                }`}
              >
                {t.label}
                <span
                  className={`mx-auto mt-1 block h-[2px] w-4 transition ${
                    tab === t.id ? "bg-[var(--color-orange)]" : "bg-transparent"
                  }`}
                />
              </button>
            ))}
          </nav>

          <div className="flex min-w-0 items-center gap-3">
            {lastSavedAt !== null && (
              <span
                className="hidden items-center gap-1.5 text-[12px] font-medium text-emerald-300/90 sm:inline-flex"
                title={`Última acción guardada ${new Date(lastSavedAt).toLocaleTimeString("es")}`}
              >
                <span className="flex h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
                Guardado
              </span>
            )}
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Buscar en el panel (Ctrl+K)"
              title="Buscar (Ctrl+K)"
              className="inline-flex h-9 items-center gap-2 border border-white/12 bg-white/[0.04] px-3 text-[13px] text-white/60 transition hover:border-white/30 hover:text-white"
            >
              <Icon name="search" className="h-4 w-4" />
              <span className="hidden lg:inline">Buscar</span>
              <kbd className="hidden rounded border border-white/15 px-1 text-[10px] text-white/35 xl:inline">
                ⌘K
              </kbd>
            </button>
            <span className="hidden max-w-[220px] truncate text-[13px] text-white/45 xl:block">{user.email}</span>
            <PillButton onClick={logout} className="min-h-9 border border-white/15 bg-white/[0.04] px-3.5 text-[13px] text-white/80 hover:bg-white/10">
              Salir
            </PillButton>
          </div>
        </div>
      </header>

      {/* Mobile drawer */}
      {navOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menú del panel">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setNavOpen(false)} />
          <div className="absolute inset-y-0 left-0 flex w-[280px] max-w-[80%] flex-col border-r border-white/10 bg-[var(--color-bg)]/95 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <ScriptLogo size="text-xl" />
                <span className="font-display text-sm uppercase tracking-tight text-white/70">GM</span>
              </div>
              <button
                type="button"
                onClick={() => setNavOpen(false)}
                aria-label="Cerrar menú"
                title="Cerrar menú"
                className="inline-flex h-9 w-9 items-center justify-center text-white/50 transition hover:text-white"
              >
                <Icon name="x" className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex flex-col gap-1 overflow-y-auto px-3 py-4" aria-label="Secciones">
              {TAB_ITEMS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setTab(t.id);
                    setNavOpen(false);
                  }}
                  className={`flex items-center justify-between px-4 py-3 text-left text-[15px] font-medium transition ${
                    tab === t.id ? "bg-[var(--color-orange)]/10 text-white" : "text-white/55 hover:bg-white/[0.05] hover:text-white"
                  }`}
                >
                  <span className="flex items-center gap-3">
                    {t.label}
                    <span className="text-[10px] uppercase tracking-wider text-white/25">{t.short}</span>
                  </span>
                  {tab === t.id && <span className="h-2 w-2 bg-[var(--color-orange)]" aria-hidden="true" />}
                </button>
              ))}
            </nav>
            <div className="mt-auto border-t border-white/10 px-5 py-4">
              <p className="truncate text-[13px] text-white/40">{user.email}</p>
            </div>
          </div>
        </div>
      )}

      <main className="flex-1 pb-16">
        <div className="mx-auto w-[var(--container)]">
          {/* Section header + breadcrumb */}
          <div className="mt-5 mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[11px] uppercase tracking-[0.16em] text-white/30">Panel GM · {activeTab.label}</p>
              <h1 className="font-display mt-0.5 text-2xl uppercase tracking-tight text-white">
                {activeTab.label}
                {refreshing && <Spinner className="ml-3 mb-1 align-middle" />}
              </h1>
            </div>
            {tab === "menu" && (
              <div className="relative w-full sm:w-64">
                <Icon name="search" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar ítem…"
                  aria-label="Buscar ítem"
                  className="w-full border border-white/10 bg-black/40 py-2.5 pl-9 pr-3 text-sm text-white placeholder:text-white/30 focus:border-[var(--color-orange)]/60 focus:outline-none"
                />
              </div>
            )}
            {tab === "media" && (
              <IconButton label="Recargar librería" onClick={() => void loadAll()}>
                <Icon name="refresh" className="h-4 w-4" />
              </IconButton>
            )}
          </div>

          {loadError && (
            <div className="mb-5 flex items-center justify-between gap-3 border border-red-400/30 bg-red-500/10 px-4 py-3">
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

          {/* MENU */}
          {tab === "menu" && (
            <div className="space-y-10">
              <Card className="p-5 sm:p-6">
                <div className="mb-5 border-b border-white/10 pb-4">
                  <h2 className="font-display text-lg uppercase tracking-tight text-white">Nuevo ítem</h2>
                  <p className="mt-1 text-xs text-white/40">Creá un producto y mirá el resultado en vivo</p>
                </div>
                <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
                  <form onSubmit={createItem} className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <input
                        ref={newTitleRef}
                        placeholder="Título"
                        required
                        aria-invalid={!!itemErrors.titulo}
                        value={newItem.titulo}
                        onChange={(e) => {
                          setNewItem({ ...newItem, titulo: e.target.value });
                          if (itemErrors.titulo) setItemErrors((p) => ({ ...p, titulo: undefined }));
                        }}
                        className={inputClass}
                      />
                      {itemErrors.titulo && <p className="mt-1 text-xs text-red-300">{itemErrors.titulo}</p>}
                    </div>
                    <input
                      placeholder="ID (slug)"
                      value={newItem.id}
                      onChange={(e) => setNewItem({ ...newItem, id: e.target.value })}
                      className={inputClass}
                    />
                    <select
                      value={newItem.categoria}
                      onChange={(e) => setNewItem({ ...newItem, categoria: e.target.value })}
                      className={inputClass}
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nombre}
                        </option>
                      ))}
                    </select>
                    <div>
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
                        className={inputClass}
                      />
                      {itemErrors.precio && <p className="mt-1 text-xs text-red-300">{itemErrors.precio}</p>}
                    </div>
                    <textarea
                      placeholder="Descripción"
                      value={newItem.descripcion}
                      onChange={(e) => setNewItem({ ...newItem, descripcion: e.target.value })}
                      className={`${inputClass} sm:col-span-2`}
                      rows={2}
                    />
                    <button
                      type="submit"
                      aria-label="Crear ítem"
                      title="Crear ítem"
                      className="inline-flex h-12 items-center justify-center gap-2 bg-[var(--color-orange)] px-6 text-sm font-semibold text-black shadow-[var(--shadow-cta)] transition hover:bg-[var(--color-orange-soft)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:col-span-2"
                    >
                      <Icon name="plus" className="h-4 w-4" />
                      Crear ítem
                    </button>
                  </form>

                  <div className="lg:sticky lg:top-[72px]">
                    <div className="mb-3 flex items-center justify-between">
                      <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-white/35">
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
                    <div className={`mx-auto border border-white/10 bg-[var(--color-bg)] transition-all duration-300 ${previewMode === "mobile" ? "max-w-[300px]" : ""}`}>
                      <PhotoPicker
                        image={newItem.imagen || undefined}
                        alt={newItem.titulo || "nuevo ítem"}
                        onChange={(f) => void previewItemPhoto(f)}
                        className="aspect-[4/3] w-full"
                      />
                      <div className="p-4">
                        <p className="text-[15px] font-semibold leading-tight text-white">
                          {newItem.titulo || "Nombre del ítem"}
                        </p>
                        <p className="mt-0.5 text-[11px] uppercase tracking-wider text-white/30">
                          {CATEGORIES.find((c) => c.id === newItem.categoria)?.nombre || "Categoría"}
                        </p>
                        {newItem.descripcion && (
                          <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-white/45">
                            {newItem.descripcion}
                          </p>
                        )}
                        <div className="mt-3 flex items-center justify-between border-t border-white/[0.07] pt-3">
                          <span className="text-sm font-semibold text-[var(--color-orange)]">${newItem.precio}</span>
                          <span className="text-[11px] uppercase tracking-wider text-emerald-300/80">Disponible</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </Card>

              {CATEGORIES.map((cat) => {
                const list = items
                  .filter((i) => i.category === cat.id && matchItem(i))
                  .sort((a, b) => a.orden - b.orden);
                if (!list.length) return null;
                const total = items.filter((i) => i.category === cat.id).length;
                return (
                  <section key={cat.id}>
                    <div className="flex items-end justify-between border-b border-white/10 pb-3">
                      <h2 className="font-display text-[1.4rem] uppercase tracking-tight text-white">{cat.nombre}</h2>
                      <span className="text-[11px] uppercase tracking-[0.14em] text-white/30">
                        {q ? `${list.length} / ${total} ítems` : `${total} ítems`}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                      {list.map((item) => (
                        <div key={item.id} className="group relative flex flex-col border border-white/10 bg-[var(--color-bg)] p-3 sm:p-4">
                          <div className="relative">
                            <PhotoPicker
                              image={item.image}
                              alt={item.title}
                              onChange={(f) => void changeItemPhoto(item, f)}
                              className="aspect-[4/3] w-full"
                            />
                            <div className="absolute left-2 top-2 flex flex-col gap-1">
                              {item.disponible === false && <Badge tone="red">No disp.</Badge>}
                              {item.destacado && <Badge tone="orange">Destacado</Badge>}
                              {item.nuevo && <Badge tone="blue">Nuevo</Badge>}
                            </div>
                            {savingIds.has(item.id) && (
                              <span className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center bg-black/70">
                                <Spinner />
                              </span>
                            )}
                          </div>
                          <div className="mt-4 min-w-0 flex-1">
                            <input
                              className="w-full bg-transparent text-[15px] font-semibold leading-tight text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                              value={item.title}
                              onChange={(e) =>
                                setItems((prev) =>
                                  prev.map((i) => (i.id === item.id ? { ...i, title: e.target.value } : i)),
                                )
                              }
                              onBlur={(e) => saveItemPatch(item, { title: e.target.value })}
                            />
                            <div className="mt-2 flex items-center gap-2">
                              <div className="relative">
                                <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-white/35">
                                  $
                                </span>
                                <input
                                  type="number"
                                  step="0.1"
                                  className="w-20 border border-white/10 bg-black/40 py-1.5 pl-6 pr-2 text-sm text-white focus:border-[var(--color-orange)]/60 focus:outline-none"
                                  value={item.price}
                                  onChange={(e) => saveItemPatch(item, { price: Number(e.target.value) })}
                                />
                              </div>
                              <span className="ml-auto text-[10px] uppercase tracking-wider text-white/25">
                                #{item.orden}
                              </span>
                            </div>
                          </div>
                          <div className="mt-4 border-t border-white/[0.07] pt-3">
                            <div className="flex items-center justify-between">
                              <Toggle
                                checked={item.disponible !== false}
                                label={`Disponible: ${item.title}`}
                                onChange={() => saveItemPatch(item, { disponible: item.disponible === false })}
                              />
                              <div className="flex items-center gap-1">
                                <IconButton size="sm" label="Mover arriba" onClick={() => void moveItem(item, "up")}>
                                  <Icon name="up" className="h-3.5 w-3.5" />
                                </IconButton>
                                <IconButton size="sm" label="Mover abajo" onClick={() => void moveItem(item, "down")}>
                                  <Icon name="down" className="h-3.5 w-3.5" />
                                </IconButton>
                                <IconButton size="sm" label="Editar ítem" onClick={() => setEditItem(toEditable(item))}>
                                  <Icon name="edit" className="h-3.5 w-3.5" />
                                </IconButton>
                              </div>
                            </div>
                            <div className="mt-2 flex items-center justify-end gap-1">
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
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          )}

          {/* PEDIDOS */}
          {tab === "pedidos" && supabase && (
            <PedidosDesk supabase={supabase} success={success} error={error} />
          )}

          {/* VENTAS */}
          {tab === "ventas" && supabase && <SalesDashboard supabase={supabase} />}

          {/* MEDIA */}
          {tab === "media" && (
            <div className="space-y-6">
              <label className="flex cursor-pointer flex-col items-center justify-center border border-dashed border-white/20 bg-white/[0.03] p-10 text-center transition hover:border-white/35 hover:bg-white/[0.05]">
                <span className="flex h-12 w-12 items-center justify-center bg-white/[0.06] text-[var(--color-orange)]">
                  <Icon name="upload" className="h-5 w-5" />
                </span>
                <span className="mt-3 font-semibold text-white">Subir foto o video</span>
                <span className="mt-1 text-sm text-white/50">JPG, PNG, WebP, AVIF, MP4 — máx 50MB</span>
                <input
                  type="file"
                  accept="image/*,video/mp4,video/webm"
                  className="mt-4 text-sm text-white/60 file:mr-3 file:border-0 file:bg-[var(--color-orange)] file:px-4 file:py-2 file:text-sm file:font-semibold file:text-black"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void uploadMedia(f);
                  }}
                />
              </label>
              {media.length === 0 ? (
                <EmptyState
                  icon="image"
                  title="Sin archivos todavía"
                  description="Subí tu primera foto o video para usar en el menú y en las promos."
                />
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3">
                  {media.map((m) => (
                    <Card key={m.id} className="overflow-hidden">
                      {m.kind === "image" ? (
                        <button
                          type="button"
                          onClick={() => setZoomMedia(m)}
                          className="group relative block w-full"
                          aria-label={`Ver en grande: ${m.alt || m.path}`}
                          title="Ver en grande"
                        >
                          <img src={m.public_url} alt={m.alt || ""} className="aspect-video w-full object-cover transition group-hover:opacity-80" />
                          <span className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center bg-black/60 text-white/80 opacity-0 transition group-hover:opacity-100">
                            <Icon name="zoom" className="h-4 w-4" />
                          </span>
                        </button>
                      ) : (
                        <video src={m.public_url} className="aspect-video w-full object-cover" controls muted />
                      )}
                      <div className="flex items-center justify-between gap-2 p-3">
                        <p className="truncate text-xs text-white/55">{m.alt || m.path}</p>
                        <IconButton label="Eliminar archivo" variant="danger" onClick={() => askDeleteMedia(m)}>
                          <Icon name="trash" className="h-4 w-4" />
                        </IconButton>
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* PROMOS */}
          {tab === "promos" && (
            <div className="space-y-8">
              <Card id="nueva-promo" className="p-5 sm:p-6 scroll-mt-[72px]">
                <div className="mb-5 border-b border-white/10 pb-4">
                  <h2 className="font-display text-lg uppercase tracking-tight text-[var(--color-orange)]">Nueva promo</h2>
                  <p className="mt-1 text-xs text-white/40">Mirá cómo se verá el banner en la web</p>
                </div>
                <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
                  <form onSubmit={savePromo} className="space-y-4">
                    <div>
                      <input
                        required
                        aria-invalid={!!promoErrors.titulo}
                        placeholder="Título de la promo"
                        value={newPromo.titulo}
                        onChange={(e) => {
                          setNewPromo({ ...newPromo, titulo: e.target.value });
                          if (promoErrors.titulo) setPromoErrors({});
                        }}
                        className={inputClass}
                      />
                      {promoErrors.titulo && <p className="mt-1 text-xs text-red-300">{promoErrors.titulo}</p>}
                    </div>
                    <textarea
                      placeholder="Copy (opcional)"
                      value={newPromo.copy}
                      onChange={(e) => setNewPromo({ ...newPromo, copy: e.target.value })}
                      className={inputClass}
                      rows={2}
                    />
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="block">
                        <span className={labelClass}>Desde</span>
                        <input
                          type="datetime-local"
                          value={newPromo.starts_at}
                          onChange={(e) => setNewPromo({ ...newPromo, starts_at: e.target.value })}
                          className={`${inputClass} mt-1.5`}
                        />
                      </label>
                      <label className="block">
                        <span className={labelClass}>Hasta</span>
                        <input
                          type="datetime-local"
                          value={newPromo.ends_at}
                          onChange={(e) => setNewPromo({ ...newPromo, ends_at: e.target.value })}
                          className={`${inputClass} mt-1.5`}
                        />
                      </label>
                    </div>
                    <div className="flex flex-wrap items-center gap-4">
                      <div className="relative">
                        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-white/35">
                          %
                        </span>
                        <input
                          type="number"
                          placeholder="Descuento"
                          value={newPromo.descuento_pct}
                          onChange={(e) => setNewPromo({ ...newPromo, descuento_pct: Number(e.target.value) })}
                          className="w-32 pl-7"
                        />
                      </div>
                      <label className="flex items-center gap-2.5 text-sm text-white/70">
                        <Toggle
                          checked={newPromo.activo}
                          label="Promo activa"
                          onChange={() => setNewPromo({ ...newPromo, activo: !newPromo.activo })}
                        />
                        Activa
                      </label>
                      <button
                        type="submit"
                        aria-label="Crear promo"
                        title="Crear promo"
                        className="ml-auto inline-flex h-11 items-center justify-center gap-2 bg-[var(--color-orange)] px-5 text-sm font-semibold text-black shadow-[var(--shadow-cta)] transition hover:bg-[var(--color-orange-soft)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                      >
                        <Icon name="plus" className="h-4 w-4" />
                        Crear
                      </button>
                    </div>
                  </form>

                  <div className="lg:sticky lg:top-[72px]">
                    <p className="mb-3 text-[11px] font-medium uppercase tracking-[0.14em] text-white/35">
                      Vista previa
                    </p>
                    <div className="flex min-h-[12rem] flex-col items-center justify-center bg-[var(--color-orange)] px-6 py-12 text-center text-black">
                      <span className="text-[11px] font-bold uppercase tracking-[0.2em] opacity-70">Promo</span>
                      <p className="font-display mt-2 text-[1.6rem] uppercase leading-none tracking-tight">
                        {newPromo.titulo || "Título de la promo"}
                      </p>
                      {newPromo.copy && <p className="mx-auto mt-3 max-w-sm text-sm text-black/70">{newPromo.copy}</p>}
                      {newPromo.descuento_pct > 0 && (
                        <p className="font-display mt-2 text-2xl">{newPromo.descuento_pct}% off</p>
                      )}
                      <span className="mt-6 inline-block bg-black px-6 py-3 text-sm font-semibold text-white">
                        Pedir ahora
                      </span>
                    </div>
                  </div>
                </div>
              </Card>

              {promos.length === 0 ? (
                <EmptyState
                  icon="star"
                  title="Sin promos todavía"
                  description="Creá tu primera promo para mostrarla como banner en la portada del sitio."
                  action={
                    <button
                      type="button"
                      onClick={() => document.getElementById("nueva-promo")?.scrollIntoView({ behavior: "smooth", block: "start" })}
                      className="inline-flex h-10 items-center gap-2 bg-[var(--color-orange)] px-4 text-sm font-semibold text-black transition hover:bg-[var(--color-orange-soft)]"
                    >
                      <Icon name="plus" className="h-4 w-4" />
                      Crear promo
                    </button>
                  }
                />
              ) : (
                <div className="space-y-3">
                  {promos.map((p) => {
                    const st = promoStatus(p);
                    return (
                      <Card key={p.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold text-white">{p.titulo}</p>
                            <Badge tone={st.tone}>{st.label}</Badge>
                          </div>
                          {p.copy && <p className="mt-0.5 text-sm text-white/55">{p.copy}</p>}
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-white/45">
                            {p.descuento_pct != null && (
                              <span className="font-semibold text-[var(--color-orange)]">{p.descuento_pct}% off</span>
                            )}
                            {p.starts_at && <span>desde {new Date(p.starts_at).toLocaleDateString("es")}</span>}
                            {p.ends_at && <span>hasta {new Date(p.ends_at).toLocaleDateString("es")}</span>}
                          </div>
                        </div>
                        <div className="flex items-center gap-4">
                          <div className="flex items-center gap-2">
                            <Toggle
                              checked={p.activo}
                              label={`Activa: ${p.titulo}`}
                              onChange={() => togglePromo(p)}
                            />
                            <span className="text-[11px] uppercase tracking-wider text-white/45">
                              {p.activo ? "Activa" : "Inactiva"}
                            </span>
                          </div>
                          <IconButton label="Editar promo" onClick={() => setEditPromo(p)}>
                            <Icon name="edit" className="h-4 w-4" />
                          </IconButton>
                          <IconButton label="Eliminar promo" variant="danger" onClick={() => askDeletePromo(p)}>
                            <Icon name="trash" />
                          </IconButton>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* RESEÑAS */}
          {tab === "reseñas" && (
            <div className="space-y-8">
              <Card id="nueva-resena" className="p-5 sm:p-6 scroll-mt-[72px]">
                <div className="mb-5 border-b border-white/10 pb-4">
                  <h2 className="font-display text-lg uppercase tracking-tight text-[var(--color-orange)]">Nueva reseña</h2>
                  <p className="mt-1 text-xs text-white/40">Se muestra en la home en la sección «Calificación»</p>
                </div>
                <form onSubmit={createResena} className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <input
                        required
                        aria-invalid={!!resenaErrors.autor}
                        placeholder="Autor (nombre o @handle)"
                        value={newResena.autor}
                        onChange={(e) => {
                          setNewResena({ ...newResena, autor: e.target.value });
                          if (resenaErrors.autor) setResenaErrors({});
                        }}
                        className={inputClass}
                      />
                      {resenaErrors.autor && <p className="mt-1 text-xs text-red-300">{resenaErrors.autor}</p>}
                    </div>
                    <label className="block">
                      <span className={labelClass}>Estrellas</span>
                      <select
                        value={newResena.estrellas}
                        onChange={(e) => setNewResena({ ...newResena, estrellas: Number(e.target.value) })}
                        className={`${inputClass} mt-1.5`}
                      >
                        {[5, 4, 3, 2, 1].map((n) => (
                          <option key={n} value={n}>
                            {"★".repeat(n)}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div>
                    <textarea
                      required
                      aria-invalid={!!resenaErrors.texto}
                      placeholder="Texto de la reseña"
                      value={newResena.texto}
                      onChange={(e) => {
                        setNewResena({ ...newResena, texto: e.target.value });
                        if (resenaErrors.texto) setResenaErrors({});
                      }}
                      className={inputClass}
                      rows={3}
                    />
                    {resenaErrors.texto && <p className="mt-1 text-xs text-red-300">{resenaErrors.texto}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-5">
                    <label className="flex items-center gap-2.5 text-sm text-white/70">
                      <Toggle
                        checked={newResena.destacado}
                        label="Destacada"
                        onChange={() => setNewResena({ ...newResena, destacado: !newResena.destacado })}
                      />
                      Destacada
                    </label>
                    <label className="flex items-center gap-2.5 text-sm text-white/70">
                      <Toggle
                        checked={newResena.activo}
                        label="Visible"
                        onChange={() => setNewResena({ ...newResena, activo: !newResena.activo })}
                      />
                      Visible
                    </label>
                    <button
                      type="submit"
                      aria-label="Crear reseña"
                      title="Crear reseña"
                      className="ml-auto inline-flex h-11 items-center justify-center gap-2 bg-[var(--color-orange)] px-5 text-sm font-semibold text-black shadow-[var(--shadow-cta)] transition hover:bg-[var(--color-orange-soft)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                    >
                      <Icon name="plus" className="h-4 w-4" />
                      Crear
                    </button>
                  </div>
                </form>
              </Card>

              {resenas.length === 0 ? (
                <EmptyState
                  icon="star"
                  title="Sin reseñas todavía"
                  description="Creá tu primera reseña para sumar prueba social en la home."
                  action={
                    <button
                      type="button"
                      onClick={() => document.getElementById("nueva-resena")?.scrollIntoView({ behavior: "smooth", block: "start" })}
                      className="inline-flex h-10 items-center gap-2 bg-[var(--color-orange)] px-4 text-sm font-semibold text-black transition hover:bg-[var(--color-orange-soft)]"
                    >
                      <Icon name="plus" className="h-4 w-4" />
                      Crear reseña
                    </button>
                  }
                />
              ) : (
                <div className="space-y-3">
                  {resenas.map((r) => (
                    <Card key={r.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
                      <div className="min-w-0 max-w-2xl">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm tracking-wider text-[var(--color-orange)]" aria-label={`${r.estrellas} de 5 estrellas`}>
                            {"★".repeat(Math.min(5, Math.max(1, r.estrellas)))}
                          </span>
                          <p className="font-semibold text-white">{r.autor}</p>
                          {r.destacado && <Badge tone="orange">Destacada</Badge>}
                          {!r.activo && <Badge tone="neutral">Oculta</Badge>}
                        </div>
                        <p className="mt-1 text-sm leading-relaxed text-white/55">{r.texto}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-4">
                        <label className="flex items-center gap-2">
                          <Toggle
                            checked={r.destacado}
                            label={`Destacada: ${r.autor}`}
                            onChange={() => toggleResenaDestacado(r)}
                          />
                          <span className="text-[11px] uppercase tracking-wider text-white/45">Destacada</span>
                        </label>
                        <label className="flex items-center gap-2">
                          <Toggle
                            checked={r.activo}
                            label={`Visible: ${r.autor}`}
                            onChange={() => toggleResenaActivo(r)}
                          />
                          <span className="text-[11px] uppercase tracking-wider text-white/45">
                            {r.activo ? "Visible" : "Oculta"}
                          </span>
                        </label>
                        <IconButton label="Editar reseña" onClick={() => setEditResena(r)}>
                          <Icon name="edit" className="h-4 w-4" />
                        </IconButton>
                        <IconButton label="Eliminar reseña" variant="danger" onClick={() => askDeleteResena(r)}>
                          <Icon name="trash" />
                        </IconButton>
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* CONTENIDO */}
          {tab === "contenido" && (
            <div className="space-y-8">
              <Card className="p-5 sm:p-6">
                <div className="mb-5 border-b border-white/10 pb-4">
                  <h2 className="font-display text-lg uppercase tracking-tight text-white">Fotos de las categorías · Inicio</h2>
                  <p className="mt-1 text-xs text-white/40">
                    Elegí una foto y mirá la vista previa tal como se ve en Inicio. Se publica recién al guardar.
                  </p>
                </div>
                <div className="mx-auto grid w-full max-w-3xl grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {[...categories]
                    .sort((a, b) => a.orden - b.orden)
                    .map((cat, i) => {
                      const pending = pendingCatPhotos[cat.id];
                      const big = i === 0;
                      const display =
                        pending?.previewUrl ||
                        sitePhotoValue(`cat_${cat.id}`, CAT_PHOTO_FALLBACK[cat.id] || "/media/burger-bacon.jpg");
                      return (
                        <div
                          key={cat.id}
                          className={`relative overflow-hidden rounded-[var(--radius-lg)] bg-[var(--color-tile)] ${
                            big ? "min-h-[220px] sm:col-span-2 sm:row-span-2 sm:min-h-[300px]" : "min-h-[130px] sm:min-h-[150px]"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => catInputRefs.current[cat.id]?.click()}
                            className="group absolute inset-0 block w-full text-left"
                            aria-label={`Cambiar foto de ${cat.nombre}`}
                          >
                            <img src={display} alt="" className="absolute inset-0 h-full w-full object-cover" />
                            <span className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
                            <span className="absolute inset-0 bg-[var(--color-orange)]/20 opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
                            <span className="absolute inset-x-0 bottom-0 p-3">
                              <span className="block text-[9px] font-bold uppercase tracking-[0.2em] text-[var(--color-orange)]">
                                {CAT_TAGLINES[cat.id] || "Imperdible"}
                              </span>
                              <span className="font-display mt-0.5 block text-sm uppercase leading-tight text-white">
                                {cat.nombre}
                              </span>
                            </span>
                            <span className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-[var(--radius-sm)] bg-black/40 text-white opacity-0 transition group-hover:opacity-100">
                              <Icon name="camera" className="h-3.5 w-3.5" />
                            </span>
                            {pending && (
                              <span className="absolute left-2 top-2">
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
                {(() => {
                  const pendingCount = Object.values(pendingCatPhotos).filter(Boolean).length;
                  return (
                    <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-white/10 pt-4">
                      <p className="mr-auto text-xs text-white/40">
                        {pendingCount === 0
                          ? "Sin cambios pendientes"
                          : `${pendingCount} cambio${pendingCount === 1 ? "" : "s"} pendiente${pendingCount === 1 ? "" : "s"} de guardar`}
                      </p>
                      <button
                        type="button"
                        onClick={discardCatPhotoChanges}
                        disabled={pendingCount === 0 || catSaving}
                        className="inline-flex h-11 items-center justify-center gap-2 border border-white/15 px-5 text-sm font-semibold text-white/70 transition hover:border-white/30 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        Descartar
                      </button>
                      <button
                        type="button"
                        onClick={() => void saveCategoryPhotos()}
                        disabled={pendingCount === 0 || catSaving}
                        className="inline-flex h-11 items-center justify-center gap-2 bg-[var(--color-orange)] px-5 text-sm font-semibold text-black shadow-[var(--shadow-cta)] transition hover:bg-[var(--color-orange-soft)] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {catSaving ? <Spinner /> : <Icon name="check" className="h-4 w-4" />}
                        {catSaving ? "Guardando…" : "Guardar cambios"}
                      </button>
                    </div>
                  );
                })()}
              </Card>

              <Card className="p-5 sm:p-6">
                <div className="mb-5 border-b border-white/10 pb-4">
                  <h2 className="font-display text-lg uppercase tracking-tight text-white">Fotos del sitio</h2>
                  <p className="mt-1 text-xs text-white/40">Tocá cada foto para reemplazarla. Se guardan automáticamente.</p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {SITE_PHOTOS.map((slot) => (
                    <div key={slot.key} className="border border-white/10 bg-[var(--color-bg)] p-3">
                      <PhotoPicker
                        image={sitePhotoValue(slot.key, slot.fallback)}
                        alt={`${slot.apartado} · ${slot.label}`}
                        onChange={(f) => void changeSitePhoto(slot.key, f)}
                        className="aspect-[4/3] w-full"
                      />
                      <p className="mt-2.5 text-sm font-semibold text-white">{slot.label}</p>
                      <p className="text-[11px] uppercase tracking-wider text-white/30">{slot.apartado}</p>
                    </div>
                  ))}
                </div>
              </Card>

              <Card className="p-5 sm:p-6">
                <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg uppercase tracking-tight text-white">Operación</h2>
                    <p className="mt-1 text-xs text-white/40">
                      Cierre manual y horario que bloquea el checkout online.
                    </p>
                  </div>
                  <Toggle
                    checked={content.find((r) => r.section_key === "ops" && r.field_key === "cerrado")?.value_text === "1"}
                    label={
                      content.find((r) => r.section_key === "ops" && r.field_key === "cerrado")?.value_text === "1"
                        ? "Cerrado ahora"
                        : "Abierto (según horario)"
                    }
                    onChange={() => {
                      setContent((prev) => {
                        const next = [...prev];
                        const idx = next.findIndex((r) => r.section_key === "ops" && r.field_key === "cerrado");
                        const cur = idx >= 0 ? next[idx].value_text === "1" : false;
                        const row = { section_key: "ops", field_key: "cerrado", value_text: cur ? "0" : "1" };
                        if (idx >= 0) next[idx] = row;
                        else next.push(row);
                        return next;
                      });
                    }}
                  />
                </div>
                <p className="text-[12px] text-white/45">
                  Guardá los textos abajo para publicar el cierre / horario (
                  <code className="text-white/60">ops.horario</code> formato{" "}
                  <code className="text-white/60">Mo-Su 17:00-23:00</code>).
                </p>
              </Card>

              <Card className="p-5 sm:p-6">
                <div className="mb-5 flex items-center justify-between">
                  <h2 className="font-display text-lg uppercase tracking-tight text-white">Textos del sitio</h2>
                  <button
                    type="button"
                    onClick={() => void saveContent()}
                    aria-label="Guardar textos"
                    title="Guardar textos"
                    className="inline-flex h-11 items-center justify-center gap-2 bg-[var(--color-orange)] px-5 text-sm font-semibold text-black shadow-[var(--shadow-cta)] transition hover:bg-[var(--color-orange-soft)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]"
                  >
                    <Icon name="check" className="h-4 w-4" />
                    Guardar
                  </button>
                </div>
                <div className="grid gap-5 sm:grid-cols-2">
                  {content
                    .filter((row) => row.section_key !== "media")
                    .map((row, idx) => (
                      <label key={`${row.section_key}.${row.field_key}`} className="block">
                        <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--color-muted)]">
                          {row.section_key}.{row.field_key}
                        </span>
                        <textarea
                          className={`${inputClass} mt-1.5`}
                          rows={2}
                          value={row.value_text || ""}
                          onChange={(e) => {
                            const next = [...content];
                            const realIdx = next.findIndex(
                              (r) => r.section_key === row.section_key && r.field_key === row.field_key,
                            );
                            if (realIdx >= 0) next[realIdx] = { ...row, value_text: e.target.value };
                            setContent(next);
                          }}
                        />
                      </label>
                    ))}
                </div>
              </Card>
            </div>
          )}
        </div>
      </main>

      {/* Overlays */}
      <ConfirmDialog request={confirmReq} onClose={() => setConfirmReq(null)} />
      <CommandPalette
        items={items}
        promoTitles={promos.map((p) => ({ id: p.id, titulo: p.titulo }))}
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onAction={handlePaletteAction}
      />
      <ToastHost toasts={toasts} onDismiss={dismiss} onAction={(id) => {
        const t = toasts.find((x) => x.id === id);
        t?.action?.onAction();
        dismiss(id);
      }} />

      {editItem && (
        <ItemEditModal item={editItem} onClose={() => setEditItem(null)} onSave={saveItemFull} />
      )}

      {editPromo && (
        <PromoEditModal promo={editPromo} onClose={() => setEditPromo(null)} onSave={savePromoEdit} />
      )}

      {editResena && (
        <ReviewEditModal resena={editResena} onClose={() => setEditResena(null)} onSave={saveResenaEdit} />
      )}

      {zoomMedia && (
        <div
          className="fixed inset-0 z-[65] flex items-center justify-center bg-black/90 p-6"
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
            <Icon name="x" className="h-5 w-5" />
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
  const set = <K extends keyof typeof draft>(k: K, v: (typeof draft)[K]) => setDraft((d) => ({ ...d, [k]: v }));

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={`Editar promo ${promo.titulo}`}>
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto border border-white/10 bg-[var(--color-panel)] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="font-display text-lg uppercase tracking-tight text-white">Editar promo</h3>
            <p className="mt-1 text-xs text-white/40">{promo.id}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar edición" className="inline-flex h-9 w-9 items-center justify-center text-white/50 transition hover:text-white">
            <Icon name="x" className="h-5 w-5" />
          </button>
        </div>

        <form
          className="mt-5 space-y-4"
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
          <label className="block">
            <span className={labelClass}>Título</span>
            <input required className={`${inputClass} mt-1.5`} value={draft.titulo} onChange={(e) => set("titulo", e.target.value)} />
          </label>
          <label className="block">
            <span className={labelClass}>Copy</span>
            <textarea rows={2} className={`${inputClass} mt-1.5`} value={draft.copy} onChange={(e) => set("copy", e.target.value)} />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className={labelClass}>Descuento (%)</span>
              <input type="number" className={`${inputClass} mt-1.5`} value={draft.descuento_pct} onChange={(e) => set("descuento_pct", Number(e.target.value))} />
            </label>
            <label className="flex items-end justify-between gap-3 border border-white/10 bg-black/30 px-3.5 py-3">
              <span className="text-sm text-white/70">Activa</span>
              <Toggle checked={draft.activo} label="Activa" onChange={() => set("activo", !draft.activo)} />
            </label>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className={labelClass}>Desde</span>
              <input type="datetime-local" className={`${inputClass} mt-1.5`} value={draft.starts_at} onChange={(e) => set("starts_at", e.target.value)} />
            </label>
            <label className="block">
              <span className={labelClass}>Hasta</span>
              <input type="datetime-local" className={`${inputClass} mt-1.5`} value={draft.ends_at} onChange={(e) => set("ends_at", e.target.value)} />
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="inline-flex h-11 items-center justify-center border border-white/15 bg-white/[0.04] px-4 text-sm font-medium text-white/80 transition hover:bg-white/10">
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex h-11 min-w-[8rem] items-center justify-center gap-2 bg-[var(--color-orange)] px-5 text-sm font-semibold text-black shadow-[var(--shadow-cta)] transition hover:bg-[var(--color-orange-soft)] disabled:opacity-60"
            >
              {busy && <Spinner />}
              Guardar
            </button>
          </div>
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
  const set = <K extends keyof typeof draft>(k: K, v: (typeof draft)[K]) => setDraft((d) => ({ ...d, [k]: v }));

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={`Editar reseña de ${resena.autor}`}>
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto border border-white/10 bg-[var(--color-panel)] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="font-display text-lg uppercase tracking-tight text-white">Editar reseña</h3>
            <p className="mt-1 text-xs text-white/40">{resena.id}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar edición" className="inline-flex h-9 w-9 items-center justify-center text-white/50 transition hover:text-white">
            <Icon name="x" className="h-5 w-5" />
          </button>
        </div>

        <form
          className="mt-5 space-y-4"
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
          <label className="block">
            <span className={labelClass}>Autor</span>
            <input required className={`${inputClass} mt-1.5`} value={draft.autor} onChange={(e) => set("autor", e.target.value)} />
          </label>
          <label className="block">
            <span className={labelClass}>Texto</span>
            <textarea required rows={4} className={`${inputClass} mt-1.5`} value={draft.texto} onChange={(e) => set("texto", e.target.value)} />
          </label>
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="block">
              <span className={labelClass}>Estrellas</span>
              <select className={`${inputClass} mt-1.5`} value={draft.estrellas} onChange={(e) => set("estrellas", Number(e.target.value))}>
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>
                    {"★".repeat(n)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center justify-between gap-3 border border-white/10 bg-black/30 px-3.5 py-3">
              <span className="text-sm text-white/70">Destacada</span>
              <Toggle checked={draft.destacado} label="Destacada" onChange={() => set("destacado", !draft.destacado)} />
            </label>
            <label className="flex items-center justify-between gap-3 border border-white/10 bg-black/30 px-3.5 py-3">
              <span className="text-sm text-white/70">Visible</span>
              <Toggle checked={draft.activo} label="Visible" onChange={() => set("activo", !draft.activo)} />
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="inline-flex h-11 items-center justify-center border border-white/15 bg-white/[0.04] px-4 text-sm font-medium text-white/80 transition hover:bg-white/10">
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex h-11 min-w-[8rem] items-center justify-center gap-2 bg-[var(--color-orange)] px-5 text-sm font-semibold text-black shadow-[var(--shadow-cta)] transition hover:bg-[var(--color-orange-soft)] disabled:opacity-60"
            >
              {busy && <Spinner />}
              Guardar
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
