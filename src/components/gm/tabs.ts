import type { CariIconName } from "../ui/CariIcon";
import { ROUTE_LABELS } from "../../lib/roles";

export type Tab =
  | "menu"
  | "pedidos"
  | "reparto"
  | "salon"
  | "ventas"
  | "promos"
  | "media"
  | "contenido"
  | "marca"
  | "reseñas"
  | "equipo"
  | "contabilidad"
  | "pagos";

export type TabItem = {
  id: Tab;
  label: string;
  short: string;
  description: string;
  icon: CariIconName;
};

/**
 * Grouped navigation for the GM rail and drawer. Groups keep the 13 sections
 * scannable; each item stays one click away on desktop.
 */
export const TAB_GROUPS: { id: string; title: string; items: TabItem[] }[] = [
  {
    id: "operacion",
    title: "Operación",
    items: [
      { id: "pedidos", label: "Pedidos", short: "O", description: "Cola en vivo, estados y cobros", icon: "receipt" },
      { id: "reparto", label: "Reparto", short: "D", description: "Repartidores en vivo y entregas", icon: "truck" },
      { id: "salon", label: "Salón", short: "S", description: "Mesas, zonas y capacidad", icon: "store" },
      { id: "ventas", label: "Ventas", short: "V", description: "Cierres, totales y métodos de pago", icon: "chart" },
    ],
  },
  {
    id: "catalogo",
    title: "Catálogo",
    items: [
      { id: "menu", label: "Menú", short: "M", description: "Ítems, precios y disponibilidad", icon: "utensils" },
      { id: "promos", label: "Promos", short: "P", description: "Combos y descuentos del sitio", icon: "tag" },
    ],
  },
  {
    id: "sitio",
    title: "Sitio",
    items: [
      { id: "marca", label: "Marca", short: "B", description: "Nombre, logo, color y contacto white-label", icon: "sparkle" },
      { id: "media", label: "Imágenes", short: "I", description: "Librería de fotos del sitio", icon: "image" },
      { id: "reseñas", label: "Reseñas", short: "R", description: "Testimonios que se publican", icon: "chat" },
      { id: "contenido", label: "Contenido", short: "C", description: "Textos de las páginas públicas", icon: "type" },
    ],
  },
  {
    id: "administracion",
    title: "Administración",
    items: [
      { id: "contabilidad", label: "Contabilidad", short: "K", description: "Gastos, proveedores, facturas y resultado", icon: "wallet" },
      { id: "pagos", label: "Métodos de pago", short: "G", description: "Bancos, Pago Móvil, Binance, Zelle y tasa USDT", icon: "card" },
      { id: "equipo", label: "Equipo", short: "E", description: "Cuentas de staff y roles", icon: "users" },
    ],
  },
];

export const TAB_ITEMS: TabItem[] = TAB_GROUPS.flatMap((g) => g.items);

/** Other staff screens an admin can jump to, plus the public site. */
export const STAFF_LINKS = [
  { href: "/pos", label: ROUTE_LABELS["/pos"], description: "Tomar pedidos y cobrar", icon: "bag" },
  { href: "/salon", label: ROUTE_LABELS["/salon"], description: "Plano de mesas y rondas", icon: "store" },
  { href: "/cocina", label: ROUTE_LABELS["/cocina"], description: "Tablero de preparación", icon: "chef" },
  { href: "/", label: "Sitio público", description: "Ver el menú como lo ve el cliente", icon: "home" },
] as const;
