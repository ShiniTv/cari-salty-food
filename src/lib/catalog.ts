import { createBrowserClient, createServiceClient, getSupabaseEnv } from "./supabase/client";
import {
  CATEGORIES,
  MENU_ITEMS,
  getItemById,
  type MenuCategory,
  type MenuItem,
  type MenuCategoryId,
} from "../data/menu";
import {
  DEFAULT_SITE_CONTENT,
  FALLBACK_RESENAS,
  FALLBACK_ZONAS,
  LEGACY_PLACEHOLDER_AUTHORS,
} from "../legado/cari/catalog";
import { isCleanInstallation } from "./installation";
import { parseModifierGroups, type ModifierGroup } from "./modificadores";
import { logError } from "./observability";
import { comboCatalogId, comboDisponible, comboStock } from "./combos";

export type Promotion = {
  id: string;
  titulo: string;
  copy: string | null;
  imagen_url: string | null;
  descuento_pct: number | null;
  banner: boolean;
  activo: boolean;
  starts_at?: string | null;
  ends_at?: string | null;
};

export type SiteContentMap = Record<string, string>;

export type Resena = {
  id: string;
  autor: string;
  texto: string;
  estrellas: number;
  destacado: boolean;
};

/** Prefer the photo attached in GM (`media_id`) over stale local `/media/…` placeholders. */
export function resolveItemImage(row: {
  imagen_url?: string | null;
  media_assets?: unknown;
}): string | undefined {
  const embedded = row.media_assets;
  const fromMedia = Array.isArray(embedded)
    ? (embedded[0] as { public_url?: string } | undefined)?.public_url
    : (embedded as { public_url?: string } | null)?.public_url;
  return fromMedia || row.imagen_url || undefined;
}

function rowToItem(r: {
  id: string;
  categoria: string;
  titulo: string;
  descripcion: string | null;
  imagen_url: string | null;
  media_id?: string | null;
  media_assets?: unknown;
  precio: number | string;
  disponible: boolean;
  orden: number;
  destacado: boolean;
  nuevo: boolean;
  alt_text?: string | null;
  modificadores?: unknown;
  stock?: number | null;
}): MenuItem {
  const mods = parseModifierGroups(r.modificadores);
  return {
    id: r.id,
    category: r.categoria as MenuCategoryId,
    title: r.titulo,
    description: r.descripcion || "",
    price: Number(r.precio),
    image: resolveItemImage(r) || (isCleanInstallation() ? undefined : getItemById(r.id)?.image),
    mediaId: r.media_id || undefined,
    disponible: r.disponible,
    stock: typeof r.stock === "number" ? r.stock : null,
    orden: r.orden,
    destacado: r.destacado,
    nuevo: r.nuevo,
    ...(mods.length > 0 ? { modificadores: mods } : {}),
  };
}

const ssrInFlight = new Map<string, Promise<unknown>>();

/**
 * Deduplicates concurrent identical SSR fetches (e.g. bursts or parallel page/component reads)
 * without caching stale results across sequential requests, so GM catalog/content edits appear
 * immediately on `/menu`, `/`, `/nosotros`, and `/contacto`.
 */
function cachedSsr<T>(key: string, loader: () => Promise<T>): Promise<T> {
  const existing = ssrInFlight.get(key);
  if (existing) return existing as Promise<T>;
  const promise = loader().finally(() => {
    ssrInFlight.delete(key);
  });
  ssrInFlight.set(key, promise);
  return promise;
}

export async function getCatalog(): Promise<{ categories: MenuCategory[]; items: MenuItem[] }> {
  return cachedSsr("catalog", async () => {
    const { configured } = getSupabaseEnv();
    if (!configured) {
      return isCleanInstallation() ? { categories: [], items: [] } : { categories: CATEGORIES, items: MENU_ITEMS };
    }

    const client = createServiceClient() || createBrowserClient();
    if (!client) return isCleanInstallation() ? { categories: [], items: [] } : { categories: CATEGORIES, items: MENU_ITEMS };

    try {
      const [{ data: cats }, { data: items }] = await Promise.all([
        client.from("categorias").select("*").order("orden"),
        client.from("items").select("*, media_assets(public_url)").order("orden"),
      ]);

      // When Supabase is configured, never silently swap in the local seed menu —
      // that hides an empty GM catalog and can sell/price against stale seed IDs.
      return {
        categories: (cats ?? []).map((c) => ({
          id: c.id as MenuCategoryId,
          nombre: c.nombre,
          orden: c.orden,
          highlight: !!c.highlight,
        })),
        items: [...(items ?? []).map(rowToItem), ...(await loadComboMenuItems(client))],
      };
    } catch {
      return { categories: [], items: [] };
    }
  });
}

export async function getAllItemsForPricing(): Promise<
  {
    id: string;
    titulo: string;
    precio: number;
    disponible: boolean;
    imagen_url?: string | null;
    modificadores?: ModifierGroup[];
    stock?: number | null;
  }[]
> {
  const { configured } = getSupabaseEnv();
  if (!configured) {
    if (isCleanInstallation()) return [];
    return MENU_ITEMS.map((i) => ({
      id: i.id,
      titulo: i.title,
      precio: i.price,
      disponible: i.disponible !== false,
      imagen_url: i.image || null,
      modificadores: i.modificadores ?? [],
      stock: null,
    }));
  }

  const client = createServiceClient() || createBrowserClient();
  if (!client) {
    // Fail closed for pricing when env says Supabase is on but the client cannot
    // be built — checkout will 400 instead of charging seed prices.
    return [];
  }

  const { data, error } = await client
    .from("items")
    .select("*, media_assets(public_url)");
  if (error) {
    logError("catalog.getAllItemsForPricing", new Error(error.message), { code: error.code });
    return [];
  }
  const itemRows = (data ?? []).map((r) => ({
    id: r.id,
    titulo: r.titulo,
    precio: Number(r.precio),
    disponible: r.disponible,
    imagen_url: resolveItemImage(r) || (isCleanInstallation() ? null : getItemById(r.id)?.image) || null,
    modificadores: parseModifierGroups(r.modificadores),
    stock: typeof (r as { stock?: number | null }).stock === "number" ? (r as { stock: number }).stock : null,
  }));
  const combos = await loadComboPricingRows(client);
  return [...itemRows, ...combos];
}

type ComboJoin = {
  id: string;
  titulo: string;
  descripcion: string | null;
  precio: number;
  categoria: string;
  imagen_url: string | null;
  disponible: boolean;
  combo_componentes?: {
    item_id: string;
    cantidad: number;
    items?: { titulo: string; disponible: boolean; stock: number | null } | { titulo: string; disponible: boolean; stock: number | null }[] | null;
  }[];
};

function comboParts(row: ComboJoin) {
  return (row.combo_componentes ?? []).map((c) => {
    const item = Array.isArray(c.items) ? c.items[0] : c.items;
    return {
      id: c.item_id,
      qty: c.cantidad,
      title: item?.titulo,
      disponible: item?.disponible !== false,
      stock: typeof item?.stock === "number" ? item.stock : null,
    };
  });
}

async function loadComboRows(client: NonNullable<ReturnType<typeof createServiceClient> | ReturnType<typeof createBrowserClient>>): Promise<ComboJoin[]> {
  try {
    const result = await client
      .from("combos")
      .select("id, titulo, descripcion, precio, categoria, imagen_url, disponible, combo_componentes(item_id, cantidad, items(titulo, disponible, stock))");
    if (!result || result.error || !result.data) return [];
    return result.data as unknown as ComboJoin[];
  } catch {
    return [];
  }
}

async function loadComboMenuItems(
  client: NonNullable<ReturnType<typeof createServiceClient> | ReturnType<typeof createBrowserClient>>,
): Promise<MenuItem[]> {
  const rows = await loadComboRows(client);
  return rows.map((row) => {
    const parts = comboParts(row);
    const disponible = comboDisponible(
      row.disponible,
      parts.map((p) => ({ disponible: p.disponible, stock: p.stock, cantidad: p.qty })),
    );
    return {
      id: comboCatalogId(row.id),
      category: row.categoria as MenuCategoryId,
      title: row.titulo,
      description: row.descripcion || parts.map((p) => `${p.qty}× ${p.title ?? p.id}`).join(" · "),
      price: Number(row.precio),
      image: row.imagen_url || undefined,
      disponible,
      stock: comboStock(parts),
      orden: 999,
    };
  });
}

async function loadComboPricingRows(
  client: NonNullable<ReturnType<typeof createServiceClient> | ReturnType<typeof createBrowserClient>>,
) {
  const rows = await loadComboRows(client);
  return rows.map((row) => {
    const parts = comboParts(row);
    return {
      id: comboCatalogId(row.id),
      titulo: row.titulo,
      precio: Number(row.precio),
      disponible: comboDisponible(
        row.disponible,
        parts.map((p) => ({ disponible: p.disponible, stock: p.stock, cantidad: p.qty })),
      ),
      imagen_url: row.imagen_url,
      modificadores: [],
      stock: comboStock(parts),
      kind: "combo" as const,
      componentes: parts,
    };
  });
}

/** Best active site-wide promo discount percentage (0 if none). */
export async function getActiveDiscountPct(): Promise<number> {
  const promos = await getActivePromotions();
  let best = 0;
  for (const p of promos) {
    const pct = Number(p.descuento_pct ?? 0);
    if (Number.isFinite(pct) && pct > best) best = pct;
  }
  return best;
}

export type DeliveryZona = {
  id: string;
  nombre: string;
  costo_usd: number;
  activa: boolean;
  orden: number;
};

export async function getDeliveryZonas(): Promise<DeliveryZona[]> {
  const { configured } = getSupabaseEnv();
  const fallback = isCleanInstallation() ? [] : FALLBACK_ZONAS;
  if (!configured) return fallback;

  const client = createServiceClient() || createBrowserClient();
  if (!client) return fallback;

  try {
    const { data } = await client
      .from("delivery_zonas")
      .select("id, nombre, costo_usd, activa, orden")
      .eq("activa", true)
      .order("orden");
    if (!data?.length) return fallback;
    return data.map((r) => ({
      id: r.id,
      nombre: r.nombre,
      costo_usd: Number(r.costo_usd),
      activa: r.activa,
      orden: r.orden,
    }));
  } catch {
    return fallback;
  }
}

export async function getDeliveryZonaById(id: string): Promise<DeliveryZona | null> {
  const zonas = await getDeliveryZonas();
  return zonas.find((z) => z.id === id) || null;
}

export async function getSiteContent(): Promise<SiteContentMap> {
  return cachedSsr("site_content", async () => {
    // Copia nueva en cada lectura: el modo limpio la modifica.
    const defaults: SiteContentMap = { ...DEFAULT_SITE_CONTENT };

    if (isCleanInstallation()) {
      for (const key of Object.keys(defaults)) {
        if (key.startsWith("media.") || key.startsWith("nosotros.") || key.startsWith("pago.")) defaults[key] = "";
      }
      Object.assign(defaults, {
        "home.tagline": "",
        "home.slogan": "",
        "ops.horario": "",
        "ops.delivery_local": "0",
        "ops.delivery_externo": "0",
        "ops.pickup": "1",
        "pago.instrucciones": "Realizá el pago con uno de los métodos disponibles y subí el comprobante en tu enlace de pedido.",
      });
    }

    const { configured } = getSupabaseEnv();
    if (!configured) return defaults;

    const client = createServiceClient() || createBrowserClient();
    if (!client) return defaults;

    try {
      const { data } = await client.from("site_content").select("section_key, field_key, value_text");
      if (!data?.length) return defaults;
      const map = { ...defaults };
      for (const row of data) {
        if (row.value_text) map[`${row.section_key}.${row.field_key}`] = row.value_text;
      }
      return map;
    } catch {
      return defaults;
    }
  });
}

export async function getActivePromotions(): Promise<Promotion[]> {
  const { configured } = getSupabaseEnv();
  if (!configured) return [];

  const client = createServiceClient() || createBrowserClient();
  if (!client) return [];

  try {
    const { data } = await client
      .from("promotions")
      .select("id, titulo, copy, imagen_url, descuento_pct, banner, activo, starts_at, ends_at")
      .eq("activo", true)
      .order("orden");

    const now = Date.now();
    return ((data || []) as Promotion[]).filter((p) => {
      if (p.starts_at && new Date(p.starts_at).getTime() > now) return false;
      if (p.ends_at && new Date(p.ends_at).getTime() < now) return false;
      return true;
    });
  } catch {
    return [];
  }
}

export function getFeaturedFromItems(items: MenuItem[], limit = 4): MenuItem[] {
  return items.filter((i) => i.destacado && i.disponible !== false).slice(0, limit);
}

export async function getReseñas(): Promise<Resena[]> {
  const { configured } = getSupabaseEnv();
  const fallback = isCleanInstallation() ? [] : FALLBACK_RESENAS;
  if (!configured) return fallback;

  const client = createServiceClient() || createBrowserClient();
  if (!client) return fallback;

  try {
    const { data } = await client
      .from("resenas")
      .select("id, autor, texto, estrellas, destacado")
      .eq("activo", true)
      .order("destacado", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(9);
    const mapped = (data ?? [])
      .map((r) => ({
        id: r.id,
        autor: (r.autor || "").trim(),
        texto: (r.texto || "").trim(),
        estrellas: r.estrellas,
        destacado: !!r.destacado,
      }))
      .filter(
        (r) =>
          r.texto.length > 0 &&
          r.autor.length > 0 &&
          !LEGACY_PLACEHOLDER_AUTHORS.has(r.autor),
      );
    return mapped.length ? mapped : fallback;
  } catch {
    return fallback;
  }
}
