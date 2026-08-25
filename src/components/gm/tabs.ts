import { ROUTE_LABELS } from "../../lib/roles";

export type Tab =
  | "menu"
  | "pedidos"
  | "ventas"
  | "promos"
  | "media"
  | "contenido"
  | "reseñas"
  | "equipo";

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
      { id: "ventas", label: "Ventas", short: "V", description: "Cierres, totales y métodos de pago" },
    ],
  },
  {
    id: "catalogo",
    title: "Catálogo",
    items: [
      { id: "menu", label: "Menú", short: "M", description: "Ítems, precios y disponibilidad" },
      { id: "promos", label: "Promos", short: "P", description: "Combos y descuentos del sitio" },
    ],
  },
  {
    id: "sitio",
    title: "Sitio",
    items: [
      { id: "media", label: "Imágenes", short: "I", description: "Librería de fotos del sitio" },
      { id: "reseñas", label: "Reseñas", short: "R", description: "Testimonios que se publican" },
      { id: "contenido", label: "Contenido", short: "C", description: "Textos de las páginas públicas" },
    ],
  },
  {
    id: "administracion",
    title: "Administración",
    items: [{ id: "equipo", label: "Equipo", short: "E", description: "Cuentas de staff y roles" }],
  },
];

export const TAB_ITEMS: TabItem[] = TAB_GROUPS.flatMap((g) => g.items);

/** Other staff screens an admin can jump to, plus the public site. */
export const STAFF_LINKS = [
  { href: "/pos", label: ROUTE_LABELS["/pos"], description: "Tomar pedidos y cobrar" },
  { href: "/cocina", label: ROUTE_LABELS["/cocina"], description: "Tablero de preparación" },
  { href: "/", label: "Sitio público", description: "Ver el menú como lo ve el cliente" },
] as const;
