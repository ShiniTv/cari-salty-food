/**
 * Módulos opcionales de cada negocio. Se guardan en `site_content` bajo la
 * sección `modulos`; sin configuración todos quedan activos.
 * Caja, menú, pedidos, ventas y equipo son el núcleo y no se desactivan.
 */
export const MODULOS = [
  {
    id: "pedidos_web", grupo: "Ventas", nombre: "Pedidos web",
    descripcion: "Los clientes piden desde el sitio con retiro o delivery.",
    alDesactivar: "El sitio muestra el menú, pero no acepta pedidos web. Los pedidos en curso siguen disponibles.",
  },
  {
    id: "cupones", grupo: "Ventas", nombre: "Cupones",
    descripcion: "Códigos de descuento en el carrito.",
    alDesactivar: "Oculta los cupones en el carrito y en Promos. Los códigos se conservan.",
  },
  {
    id: "cocina", grupo: "Operación", nombre: "Pantalla de cocina",
    descripcion: "Tablero para preparar y marcar pedidos listos.",
    alDesactivar: "Cierra la pantalla de cocina. La caja avanza los pedidos desde En curso.",
  },
  {
    id: "salon", grupo: "Operación", nombre: "Salón y mesas",
    descripcion: "Mesas, pantalla de meseros y pedidos con QR.",
    alDesactivar: "Cierra la pantalla de meseros y los pedidos con QR. La caja sigue tomando pedidos en local.",
  },
  {
    id: "delivery", grupo: "Operación", nombre: "Delivery y reparto",
    descripcion: "Entregas a domicilio, repartidores y seguimiento.",
    alDesactivar: "Quita la opción de delivery en la web y en caja, y cierra la pantalla de repartidores.",
  },
  {
    id: "inventario", grupo: "Operación", nombre: "Ajuste de inventario en caja",
    descripcion: "La caja consulta y ajusta existencias.",
    alDesactivar: "Oculta el inventario en caja. Las existencias cargadas en el menú se siguen descontando.",
  },
  {
    id: "clientes", grupo: "Administración", nombre: "Fichas de clientes",
    descripcion: "Historial y notas por teléfono.",
    alDesactivar: "Oculta las fichas en el panel y en caja.",
  },
  {
    id: "contabilidad", grupo: "Administración", nombre: "Contabilidad",
    descripcion: "Gastos, proveedores, facturas y resultado.",
    alDesactivar: "Oculta la contabilidad. Los reportes de ventas siguen disponibles.",
  },
] as const;

export type ModuloId = (typeof MODULOS)[number]["id"];
export type Modulos = Record<ModuloId, boolean>;
export const MODULOS_SECCION = "modulos";
export const MODULO_IDS: ModuloId[] = MODULOS.map((m) => m.id);

export function modulosActivos(apagados: readonly ModuloId[] = []): Modulos {
  return Object.fromEntries(MODULO_IDS.map((id) => [id, !apagados.includes(id)])) as Modulos;
}

export const PLANTILLAS_MODULOS: { id: string; nombre: string; apagados: ModuloId[] }[] = [
  { id: "todo", nombre: "Todo activo", apagados: [] },
  { id: "restaurante", nombre: "Restaurante sin delivery", apagados: ["delivery"] },
  { id: "dark_kitchen", nombre: "Solo delivery", apagados: ["salon"] },
  { id: "mostrador", nombre: "Mostrador simple", apagados: ["pedidos_web", "cupones", "cocina", "salon", "delivery"] },
];

export function modulosDesdeContenido(content: Record<string, string | null | undefined> | null | undefined): Modulos {
  return modulosActivos(MODULO_IDS.filter((id) => content?.[`${MODULOS_SECCION}.${id}`] === "0"));
}

export function modulosDesdeFilas(rows: readonly { field_key: string; value_text: string | null }[] | null | undefined): Modulos {
  const map: Record<string, string | null> = {};
  for (const r of Array.isArray(rows) ? rows : []) map[`${MODULOS_SECCION}.${r.field_key}`] = r.value_text;
  return modulosDesdeContenido(map);
}

export function filasModulos(m: Modulos, now = new Date().toISOString()) {
  return MODULO_IDS.map((id) => ({
    section_key: MODULOS_SECCION, field_key: id, value_text: m[id] ? "1" : "0", updated_at: now,
  }));
}

export function nombreModulo(id: ModuloId): string {
  return MODULOS.find((m) => m.id === id)?.nombre ?? id;
}

export function mensajeModuloInactivo(id: ModuloId): string {
  return `El módulo «${nombreModulo(id)}» está desactivado en este negocio.`;
}

const RUTAS_STAFF: Record<string, ModuloId> = { "/cocina": "cocina", "/salon": "salon", "/reparto": "delivery" };
const TABS_GM: Record<string, ModuloId> = {
  reparto: "delivery", salon: "salon", clientes: "clientes", contabilidad: "contabilidad",
};

export function moduloDeRutaStaff(route: string): ModuloId | null { return RUTAS_STAFF[route] ?? null; }
export function moduloDeTab(tab: string): ModuloId | null { return TABS_GM[tab] ?? null; }
export function rutaStaffActiva(m: Modulos, route: string): boolean {
  const id = moduloDeRutaStaff(route);
  return !id || m[id];
}
export function tabActiva(m: Modulos, tab: string): boolean {
  const id = moduloDeTab(tab);
  return !id || m[id];
}

/** API exclusivas de un módulo. Crear pedidos se valida en cada endpoint, después de los reintentos. */
export function moduloDeApi(path: string): ModuloId | null {
  let p = path;
  try { p = decodeURIComponent(path); } catch { /* ruta mal formada */ }
  p = p.replace(/\/+$/, "");
  if (p.startsWith("/api/gm/contabilidad/")) return "contabilidad";
  if (p === "/api/gm/cupones" || p === "/api/cupones/validar") return "cupones";
  if (p === "/api/pos/clientes") return "clientes";
  if (p === "/api/pos/stock") return "inventario";
  if (p.startsWith("/api/reparto/") || p === "/api/pos/repartidores") return "delivery";
  if (p.startsWith("/api/mesas/") || p === "/api/gm/mesas") return "salon";
  return null;
}

export function moduloFaltantePedidoWeb(m: Modulos, pedido: { tipo: string; cupon_codigo?: string | null }): ModuloId | null {
  if (pedido.tipo === "local" ? !m.salon : !m.pedidos_web) return pedido.tipo === "local" ? "salon" : "pedidos_web";
  if (pedido.tipo === "delivery" && !m.delivery) return "delivery";
  if (pedido.cupon_codigo?.trim() && !m.cupones) return "cupones";
  return null;
}

export function moduloFaltantePedidoPos(m: Modulos, pedido: { tipo: string }, esMesero: boolean): ModuloId | null {
  if (esMesero && !m.salon) return "salon";
  if (pedido.tipo === "delivery" && !m.delivery) return "delivery";
  return null;
}

/** Aplica el módulo de delivery sobre las preferencias de entrega sin modificarlas en la base. */
export function aplicarModulosAContenido<T extends Record<string, string>>(content: T): T {
  if (content["modulos.delivery"] !== "0") return content;
  return { ...content, "ops.delivery_local": "0", "ops.delivery_externo": "0" };
}
