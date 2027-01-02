import { ROUTE_LABELS } from "../../lib/roles";
import type { PermisoKey } from "../../lib/permisos";

export type Tab =
  | "menu"
  | "recetas"
  | "pedidos"
  | "reparto"
  | "salon"
  | "ventas"
  | "clientes"
  | "promos"
  | "media"
  | "contenido"
  | "marca"
  | "reseñas"
  | "equipo"
  | "contabilidad"
  | "pagos"
  | "auditoria"
  | "suscripcion"
  | "modulos"
  | "instalacion";

export type TabItem = { id: Tab; label: string; short: string; description: string };

/**
 * Grouped navigation. Seven sections never fit as flat links, and grouping also
 * makes it obvious which ones change the public site. The groups are the
 * top-level triggers of the header flyout.
 */
export const TAB_GROUPS: { id: string; title: string; items: TabItem[] }[] = [
  {
    id: "operacion",
    title: "Operación",
    items: [
      { id: "pedidos", label: "Pedidos", short: "O", description: "Cola en vivo, estados y cobros" },
      { id: "reparto", label: "Reparto", short: "D", description: "Repartidores en vivo y entregas" },
      { id: "salon", label: "Mesas", short: "S", description: "Mesas, zonas y capacidad" },
      { id: "ventas", label: "Ventas", short: "V", description: "Cierres, totales y métodos de pago" },
      { id: "clientes", label: "Clientes", short: "L", description: "Fichas por teléfono e historial" },
    ],
  },
  {
    id: "catalogo",
    title: "Catálogo",
    items: [
      { id: "menu", label: "Menú", short: "M", description: "Ítems, precios y disponibilidad" },
      { id: "recetas", label: "Recetas y costos", short: "F", description: "Insumos, escandallos y Food Cost" },
      { id: "promos", label: "Promos", short: "P", description: "Combos y descuentos del sitio" },
    ],
  },
  {
    id: "sitio",
    title: "Sitio",
    items: [
      { id: "marca", label: "Marca", short: "B", description: "Nombre, logo, color y contacto white-label" },
      { id: "media", label: "Imágenes", short: "I", description: "Librería de fotos del sitio" },
      { id: "reseñas", label: "Reseñas", short: "R", description: "Testimonios que se publican" },
      { id: "contenido", label: "Contenido", short: "C", description: "Textos de las páginas públicas" },
    ],
  },
  {
    id: "administracion",
    title: "Administración",
    items: [
      { id: "contabilidad", label: "Contabilidad", short: "K", description: "Gastos, proveedores, facturas y resultado" },
      { id: "pagos", label: "Métodos de pago", short: "G", description: "Bancos, Pago Móvil, Binance, Zelle y tasa USDT" },
      { id: "equipo", label: "Equipo", short: "E", description: "Cuentas de staff y roles" },
      { id: "modulos", label: "Módulos", short: "H", description: "Activar o desactivar funciones del negocio" },
      { id: "instalacion", label: "Instalación", short: "N", description: "Configuración inicial, importación, publicación y pruebas" },
      { id: "auditoria", label: "Auditoría", short: "U", description: "Historial de cambios y responsables" },
      { id: "suscripcion", label: "Suscripción y datos", short: "Y", description: "Suscripción, exportación y soporte temporal" },
    ],
  },
];

export const TAB_ITEMS: TabItem[] = TAB_GROUPS.flatMap((g) => g.items);

export const TAB_PERMISOS: Record<Tab, PermisoKey> = {
  pedidos: "pedidos.leer",
  reparto: "reparto.asignar",
  salon: "salon.operar",
  ventas: "ventas.ver",
  clientes: "clientes.ver",
  menu: "menu.editar",
  recetas: "menu.editar",
  promos: "promos.editar",
  marca: "marca.editar",
  media: "contenido.editar",
  reseñas: "contenido.editar",
  contenido: "contenido.editar",
  contabilidad: "contabilidad.ver",
  pagos: "metodos_pago.editar",
  equipo: "equipo.gestionar",
  modulos: "modulos.editar",
  instalacion: "instalacion.gestionar",
  auditoria: "auditoria.ver",
  suscripcion: "suscripcion.ver",
};

/** While permissions are still loading (`null`), keep tabs visible to avoid flicker. */
export function tabPermitida(permisos: ReadonlySet<string> | null, tab: Tab): boolean {
  if (!permisos) return true;
  return permisos.has(TAB_PERMISOS[tab]);
}

const TAB_IDS = new Set<string>(TAB_ITEMS.map((t) => t.id));

/** `/gm` opens on Pedidos. An unknown `tab` falls back there too. */
export function tabFromSearch(search: string): Tab {
  const raw = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search).get("tab");
  return raw && TAB_IDS.has(raw) ? (raw as Tab) : "pedidos";
}

/** Other staff screens an admin can jump to, plus the public site. */
export const STAFF_LINKS = [
  { href: "/pos", label: ROUTE_LABELS["/pos"], description: "Tomar pedidos y cobrar" },
  { href: "/salon", label: ROUTE_LABELS["/salon"], description: "Plano de mesas y rondas" },
  { href: "/cocina", label: ROUTE_LABELS["/cocina"], description: "Tablero de preparación" },
  { href: "/", label: "Sitio público", description: "Ver el menú como lo ve el cliente" },
] as const;
