import { formatPrice } from "../../data/menu";
import { formatVes } from "../../lib/money";
import { ESTADO_LABELS } from "../../lib/orders";
import { METODO_PAGO_LABELS, TIPO_LABELS } from "../../lib/pos";
import { ROLE_LABELS } from "../../lib/roles";

/* Readable Spanish labels and values for audit, support and subscription data. */

type Dict = Record<string, string>;

function lookup(dict: Dict, key: string | null | undefined): string | undefined {
  return key != null && Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : undefined;
}

export function prettify(raw: string): string {
  const text = raw
    .replace(/_json$/, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_.]+/g, " ")
    .replace(/\b(usd|ves|usdt|id|csv)\b/gi, (m) => m.toUpperCase())
    .trim();
  if (!text) return raw;
  const body = /[a-z0-9][A-Z]/.test(raw) ? text.toLowerCase() : text;
  return body.charAt(0).toUpperCase() + body.slice(1);
}

/* ---- Money ---- */

export function formatUsd(value: number | string | null | undefined): string {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return "—";
  return `${n < 0 ? "-" : ""}${formatPrice(Math.abs(n))}`;
}

export function formatBs(value: number | string | null | undefined): string {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return "—";
  return `${n < 0 ? "-" : ""}Bs ${formatVes(Math.abs(n))}`;
}

export function formatAmount(value: number | string, currency: string | null | undefined): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  if (currency === "USD") return formatUsd(n);
  if (currency === "VES") return formatBs(n);
  const amount = `${n < 0 ? "-" : ""}${formatVes(Math.abs(n))}`;
  return currency ? `${amount} ${currency}` : amount;
}

export function formatNumber(value: number, maxDigits = 2): string {
  return new Intl.NumberFormat("es-VE", { maximumFractionDigits: maxDigits }).format(value);
}

/* ---- Dates ---- */

const TZ = "America/Caracas";

export function formatDateTime(value: string | null | undefined, seconds = false): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return new Intl.DateTimeFormat("es-VE", {
    timeZone: TZ,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    ...(seconds ? { second: "2-digit" as const } : {}),
  }).format(d);
}

export function formatDay(value: string | null | undefined): string {
  if (!value) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : value;
}

/* ---- Dictionaries ---- */

export const TABLE_LABELS: Dict = {
  pedidos: "Pedidos",
  items: "Productos",
  pagos: "Pagos",
  stock_movimientos: "Inventario",
  caja_turnos: "Caja",
  profiles: "Equipo",
  cupones: "Cupones",
  promotions: "Promociones",
  instalacion: "Instalación",
  auditoria: "Auditoría",
  archivos: "Archivos",
  cajas: "Cajas",
  categorias: "Categorías",
  categorias_gasto: "Categorías de gasto",
  clientes: "Clientes",
  combo_componentes: "Componentes de combos",
  combos: "Combos",
  delivery_zonas: "Zonas de delivery",
  exchange_rates: "Tasas de cambio",
  facturas_compra: "Facturas de compra",
  gastos: "Gastos",
  media_assets: "Imágenes",
  membresias: "Membresías",
  mesas: "Mesas",
  metodos_pago: "Métodos de pago",
  organizaciones: "Organizaciones",
  pagos_turno_diferido: "Pagos diferidos de turno",
  proveedores: "Proveedores",
  repartidor_ubicaciones: "Ubicación de repartidores",
  resenas: "Reseñas",
  saas_auditoria: "Historial de suscripción",
  saas_pagos: "Pagos de suscripción",
  saas_soporte: "Accesos de soporte",
  saas_suscripcion: "Suscripción",
  site_content: "Contenido del sitio",
  sucursales: "Sucursales",
};

const RECORD_LABELS: Dict = {
  pedidos: "Pedido",
  items: "Producto",
  pagos: "Pago",
  stock_movimientos: "Movimiento de inventario",
  caja_turnos: "Turno de caja",
  profiles: "Cuenta del equipo",
  cupones: "Cupón",
  promotions: "Promoción",
  instalacion: "Instalación",
};

const ACTION_LABELS: Dict = {
  insert: "Creación",
  update: "Modificación",
  delete: "Eliminación",
  publicar: "Publicación",
  retirar: "Retiro de publicación",
  configurar: "Configuración",
  limpieza_selectiva: "Limpieza de pruebas",
  "datos.exportar": "Datos exportados",
  "soporte.otorgar": "Acceso de soporte concedido",
  "soporte.revocar": "Acceso de soporte revocado",
  "soporte.leer": "Consulta de soporte",
  "soporte.denegado": "Consulta de soporte denegada",
  "suscripcion.configurar": "Suscripción configurada",
  "suscripcion.suspender": "Suscripción suspendida",
  "suscripcion.reactivar": "Suscripción reactivada",
  "suscripcion.cancelar": "Suscripción cancelada",
  "suscripcion.registrar_pago": "Pago de suscripción registrado",
};

const ACTOR_LABELS: Dict = {
  staff: "Personal",
  authenticated: "Usuario autenticado",
  cliente: "Cliente",
  anon: "Visitante",
  service_role: "Sistema",
  sistema: "Sistema",
  postgres: "Sistema",
};

const FIELD_LABELS: Dict = {
  id: "Identificador",
  estado: "Estado",
  total_estimado: "Total",
  subtotal: "Subtotal",
  descuento: "Descuento",
  cupon_codigo: "Cupón",
  cupon_descuento: "Descuento del cupón",
  costo_envio: "Costo de envío",
  total_bs: "Total en bolívares",
  items_json: "Productos",
  pagado_at: "Cobrado",
  entregado_at: "Entregado",
  created_at: "Creado",
  updated_at: "Actualizado",
  metodo_pago: "Método de pago",
  pago_referencia: "Referencia de pago",
  referencia: "Referencia",
  motivo: "Motivo",
  anulado_at: "Anulado",
  anulado_por: "Anulado por",
  repartidor_id: "Repartidor",
  mesa_id: "Mesa",
  titulo: "Nombre",
  title: "Nombre",
  nombre: "Nombre",
  precio: "Precio",
  price: "Precio",
  stock: "Existencias",
  disponible: "Disponible",
  disponible_manual: "Disponibilidad manual",
  modificadores: "Opciones",
  categoria: "Categoría",
  pedido_id: "Pedido",
  tipo: "Tipo",
  canal: "Canal",
  moneda: "Moneda",
  importe: "Importe",
  tasa: "Tasa",
  monto_usd: "Monto en dólares",
  turno_id: "Turno de caja",
  origen: "Origen",
  item_id: "Producto",
  delta: "Variación de existencias",
  usuario_id: "Responsable",
  fondo_usd: "Fondo inicial en dólares",
  fondo_ves: "Fondo inicial en bolívares",
  total_esperado_usd: "Total esperado",
  total_contado_usd: "Total contado",
  diferencia_usd: "Diferencia",
  role: "Rol",
  alcance_reparto: "Alcance del repartidor",
  codigo: "Código",
  codigos: "Códigos",
  valor: "Valor",
  minimo_usd: "Compra mínima",
  max_usos: "Usos máximos",
  activo: "Activo",
  activa: "Activa",
  starts_at: "Vigente desde",
  ends_at: "Vigente hasta",
  descuento_pct: "Descuento",
  confirmaciones: "Confirmaciones",
  pagos: "Métodos de pago",
  whatsapp: "WhatsApp",
  horarios: "Horarios",
  entrega: "Entrega",
  zonas: "Zonas de delivery",
  pedidos: "Pedidos",
  turnos: "Turnos de caja",
  qty: "Cantidad",
  notes: "Notas",
  notas: "Notas",
  componentes: "Componentes",
  opciones: "Opciones",
  requerido: "Obligatorio",
  max: "Máximo",
  kind: "Tipo",
  productos: "Productos",
  cajas_abiertas: "Cajas abiertas",
  ultima_tasa: "Última tasa",
  suscripcion: "Suscripción",
  pedidos_por_estado: "Pedidos por estado",
};

const OTHER_STATES: Dict = {
  nuevo: "Nuevo",
  ajuste_pendiente: "Esperando cambio",
  esperando_pago: "Esperando pago",
  confirmado: "Confirmado",
  eliminado: "Eliminado",
  abierto: "Abierto",
  cerrado: "Cerrado",
};

export const CONCEPT_LABELS: Dict = { instalacion: "Instalación", mensualidad: "Mensualidad" };

const VALUE_LABELS: Record<string, Dict> = {
  metodo_pago: { ...METODO_PAGO_LABELS, sin_especificar: "Sin especificar" },
  role: ROLE_LABELS,
  alcance_reparto: { local: "Repartidor del local", externo: "Motorizado externo" },
  tipo: {
    ...TIPO_LABELS,
    cobro: "Cobro",
    devolucion: "Devolución",
    ajuste_historico: "Ajuste histórico",
    pct: "Porcentaje",
    fijo: "Monto fijo",
  },
  canal: { web: "Web", pos: "Caja", telefono: "Teléfono", salon: "Salón", mesa: "QR de mesa" },
  origen: {
    caja: "Caja",
    pos: "Caja",
    web: "Web",
    reparto: "Reparto",
    gm: "Administración",
    historico: "Histórico",
    instalacion: "Instalación",
    actualizacion: "Actualización",
    despliegue: "Despliegue",
  },
  moneda: { USD: "Dólares (USD)", VES: "Bolívares (VES)", USDT: "USDT" },
  kind: { item: "Producto", combo: "Combo" },
};

const STOCK_REASONS: Dict = {
  reserva: "Reserva por pedido",
  reposicion: "Reposición por pedido",
  inicial: "Carga inicial",
  desactivar_control: "Control de existencias desactivado",
  activar_control: "Control de existencias activado",
  edicion_catalogo: "Edición del catálogo",
  entrada: "Entrada",
  merma: "Merma",
  ajuste: "Ajuste",
};

export const tableLabel = (k: string) => lookup(TABLE_LABELS, k) ?? prettify(k);
export const recordLabel = (k: string) => lookup(RECORD_LABELS, k) ?? tableLabel(k);
export const actionLabel = (k: string) => lookup(ACTION_LABELS, k) ?? prettify(k);
export const actorLabel = (k: string | null | undefined) => lookup(ACTOR_LABELS, k) ?? (k ? prettify(k) : "Sistema");
export const fieldLabel = (k: string) => lookup(FIELD_LABELS, k) ?? prettify(k);
export const roleLabel = (k: string) => lookup(ROLE_LABELS, k) ?? prettify(k);
export const stateLabel = (k: string) =>
  lookup(OTHER_STATES, k) ?? lookup(ESTADO_LABELS, k) ?? prettify(k);
export const conceptLabel = (k: string) => lookup(CONCEPT_LABELS, k) ?? prettify(k);
export const enumLabel = (field: string, value: string) => lookup(VALUE_LABELS[field] ?? {}, value) ?? prettify(value);

/* ---- Values ---- */

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/;

export const isUuid = (v: string) => UUID.test(v);
export const shortId = (v: string) => (UUID.test(v) ? `#${v.slice(0, 8)}` : v);

const USD_FIELDS = new Set(["total_estimado", "subtotal", "descuento", "cupon_descuento", "costo_envio", "precio", "price"]);

export type ValueContext = {
  table?: string;
  /** Known names for ids of people, orders, products or tables. */
  names?: Record<string, string>;
  /** Sibling values from the same side of the change. */
  siblings?: Record<string, unknown>;
};

export function namedId(id: string, names?: Record<string, string>): string | undefined {
  return names ? lookup(names, id) : undefined;
}

export function formatValue(field: string, value: unknown, ctx: ValueContext = {}): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Sí" : "No";

  const numeric =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value) && isNumericField(field)
        ? Number(value)
        : null;

  if (numeric !== null) {
    if (USD_FIELDS.has(field) || field.endsWith("_usd")) return formatUsd(numeric);
    if (field.endsWith("_bs") || field.endsWith("_ves")) return formatBs(numeric);
    if (field.endsWith("_pct")) return `${formatNumber(numeric)}%`;
    if (field === "importe") {
      const currency = ctx.siblings?.moneda;
      return formatAmount(numeric, typeof currency === "string" ? currency : null);
    }
    if (field === "valor" && ctx.table === "cupones") {
      if (ctx.siblings?.tipo === "pct") return `${formatNumber(numeric)}%`;
      if (ctx.siblings?.tipo === "fijo") return formatUsd(numeric);
    }
    if (field === "delta") return `${numeric > 0 ? "+" : ""}${formatNumber(numeric)}`;
    if (field.startsWith("tasa")) return `Bs ${formatNumber(numeric, 4)}`;
    return formatNumber(numeric, 4);
  }

  const text = String(value);
  if (field === "estado") return stateLabel(text);
  if (Object.prototype.hasOwnProperty.call(VALUE_LABELS, field)) return enumLabel(field, text);
  if (field === "motivo" && ctx.table === "stock_movimientos") return lookup(STOCK_REASONS, text) ?? text;
  if (field === "categoria" && /^[a-z0-9_-]+$/.test(text)) return prettify(text.replace(/-/g, " "));
  if (ISO_DAY.test(text) && /fecha|ultima_tasa|inicio|desde|hasta/.test(field)) return formatDay(text);
  if (ISO_TIME.test(text) && (field.endsWith("_at") || /[+-]\d{2}(:?\d{2})?$|Z$/.test(text))) return formatDateTime(text);
  if (field.endsWith("_id") || field === "id" || field.endsWith("_por")) return namedId(text, ctx.names) ?? shortId(text);
  return text;
}

function isNumericField(field: string): boolean {
  return (
    USD_FIELDS.has(field) ||
    /_(usd|bs|ves|pct)$/.test(field) ||
    ["importe", "tasa", "valor", "stock", "delta", "max_usos", "qty"].includes(field)
  );
}
