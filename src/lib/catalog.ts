import { createBrowserClient, createServiceClient, getSupabaseEnv } from "./supabase/client";
import {
  CATEGORIES,
  MENU_ITEMS,
  getItemById,
  type MenuCategory,
  type MenuItem,
  type MenuCategoryId,
} from "../data/menu";
import { SITE } from "../data/site";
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

/** Seed placeholders from early migrations — not real Instagram comments. */
const LEGACY_PLACEHOLDER_AUTHORS = new Set([
  "@sofi.comeria",
  "@alejandro.apure",
  "@losmarquitosve",
]);

const FALLBACK_RESENAS: Resena[] = [
  {
    id: "ig-anareina44",
    autor: "@anareina44",
    texto: "Las mejores hamburguesas del mundo 🤤🔥",
    estrellas: 5,
    destacado: true,
  },
  {
    id: "ig-marionnyg",
    autor: "@marionnyg",
    texto: "Las mejores 😍🔥🤤",
    estrellas: 5,
    destacado: true,
  },
  {
    id: "ig-isaacphotooo",
    autor: "@isaacphotooo",
    texto: "Se puede pedir una burger así de grande?! 🔥😍",
    estrellas: 5,
    destacado: true,
  },
  {
    id: "ig-maylisjazpe",
    autor: "@maylis.jazpe",
    texto: "Para una hamburguesa tan grande merece un mordisco más grande y no lo pienso discutir. 😂",
    estrellas: 5,
    destacado: false,
  },
  {
    id: "ig-marionnyg-2",
    autor: "@marionnyg",
    texto: "No me importa nada 😂 yo voy derechito por mi Burguer 😌😍",
    estrellas: 5,
    destacado: false,
  },
  {
    id: "ig-mariex2",
    autor: "@mariex_2",
    texto: "Dios mío por Dios, qué pecado 😢… Y uno comiendo arepa",
    estrellas: 5,
    destacado: false,
  },
];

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

const FALLBACK_ZONAS: DeliveryZona[] = [
  { id: "centro", nombre: "Centro / Casco", costo_usd: 1.5, activa: true, orden: 1 },
  { id: "barrios", nombre: "Barrios cercanos", costo_usd: 2, activa: true, orden: 2 },
  { id: "afuera", nombre: "Zonas alejadas", costo_usd: 3, activa: true, orden: 3 },
];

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
    const defaults: SiteContentMap = {
      "home.tagline": SITE.tagline,
      "home.slogan": SITE.slogan,
      "contacto.horarios": SITE.hoursPlaceholder,
      "contacto.zonas_delivery": "Consultar por WhatsApp al pedir",
      "ops.horario": SITE.openingHours,
      "ops.cerrado": "0",
      "ops.delivery_local": "1",
      "ops.delivery_externo": "0",
      "ops.delivery_propio": "1",
      "pago.titular": "Cari Salty Food",
      "pago.pago_movil": SITE.whatsappDisplay,
      "pago.banco": "Consultar en el panel",
      "pago.instrucciones":
        "Realizá el pago por Pago Móvil o transferencia y subí el comprobante en tu enlace de pedido.",
      "nosotros.testimonio_1_quote":
        "La Cari es otra cosa: pan suave, crunch real y el cheddar en su punto. Las #1 de la ciudad, sin discusión.",
      "nosotros.testimonio_1_author": "@sofi.comeria",
      "nosotros.testimonio_2_quote":
        "Pedí por WhatsApp y llegó caliente. La Royal me salvó el viernes y el sabor se quedó hasta el lunes.",
      "nosotros.testimonio_2_author": "@alejandro.apure",
      "nosotros.testimonio_3_quote":
        "Vinimos por una burger y nos quedamos por los tequeños. Todo para compartir, todo delicioso.",
      "nosotros.testimonio_3_author": "@losmarquitosve",
      "media.hero_bg": "/media/hero-bg.avif",
      "media.nosotros_hero": "/media/burger-duo.jpg",
      "media.nosotros_cocina": "/media/burger-hands.jpg",
      "media.nosotros_mesa": "/media/food-3.jpg",
      "media.social_1": "/media/burger-duo.jpg",
      "media.social_2": "/media/burger-close.jpg",
      "media.social_3": "/media/food-3.jpg",
      "media.social_4": "/media/burger-bacon.jpg",
      "media.cat_burgers": "/media/burger-bacon.jpg",
      "media.cat_salchipapas": "/media/food-1.jpg",
      "media.cat_hotdogs": "/media/food-4.jpg",
      "media.cat_especial": "/media/food-2.jpg",
      "media.cat_raciones": "/media/food-3.jpg",
      "media.cat_extras": "/media/food-5.jpg",
      "media.cat_bebidas": "/media/food-6.jpg",
    };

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
