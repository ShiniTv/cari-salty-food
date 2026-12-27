import type { PedidoEstado } from "../../lib/orders";
import type { ModifierGroup, SelectedModifier } from "../../lib/modificadores";

export type CatalogItem = {
  id: string;
  title: string;
  price: number;
  disponible: boolean;
  image: string | null;
  category: string;
  modificadores?: ModifierGroup[];
  stock?: number | null;
};

export type DeliveryZona = { id: string; nombre: string; costo_usd: number };

export type CatalogSnapshot = {
  items: CatalogItem[];
  categories?: { id: string; nombre: string }[];
  descuento_pct: number;
  zonas: DeliveryZona[];
};

/** A line on the register ticket. Prices are display-only; the server reprices. */
export type TicketLine = {
  id: string;
  title: string;
  price: number;
  qty: number;
  notes?: string;
  modificadores?: SelectedModifier[];
  modificadoresLabels?: string[];
};

export type PosPedidoRow = {
  id: string;
  codigo: string;
  items_json: unknown;
  total_estimado: number;
  subtotal: number | null;
  descuento: number | null;
  costo_envio: number | null;
  total_bs: number | null;
  nombre_cliente: string | null;
  telefono: string | null;
  direccion: string | null;
  notas: string | null;
  tipo: string | null;
  mesa: string | null;
  mesa_id: string | null;
  canal: string;
  estado: PedidoEstado;
  metodo_pago: string | null;
  pagado_at?: string | null;
  metodo_pago_id?: string | null;
  tasa_usdt_ves?: number | null;
  comprobante_url: string | null;
  pago_referencia?: string | null;
  motivo?: string | null;
  ajuste_json?: unknown;
  repartidor_id?: string | null;
  retiro_tercero?: boolean | null;
  reparto_modo?: string | null;
  created_at: string;
};

export const PEDIDO_COLUMNS =
  "id, codigo, items_json, total_estimado, subtotal, descuento, costo_envio, total_bs, nombre_cliente, telefono, direccion, notas, tipo, mesa, mesa_id, canal, estado, metodo_pago, metodo_pago_id, tasa_usdt_ves, comprobante_url, pago_referencia, motivo, ajuste_json, repartidor_id, pagado_at, retiro_tercero, reparto_modo, created_at";

export const PEDIDO_COLUMNS_LEGACY =
  "id, codigo, items_json, total_estimado, subtotal, descuento, costo_envio, total_bs, nombre_cliente, telefono, direccion, notas, tipo, mesa, mesa_id, canal, estado, metodo_pago, metodo_pago_id, tasa_usdt_ves, comprobante_url, pago_referencia, motivo, ajuste_json, repartidor_id, pagado_at, created_at";

/** Exact USDT amount expected when a customer chose Binance/USDT and a USDT/VES rate was recorded. */
export function orderUsdtAmount(
  totalBs: number | null | undefined,
  tasaUsdtVes: number | null | undefined,
  metodoPago: string | null | undefined,
): number | null {
  if (metodoPago !== "binance") return null;
  if (!totalBs || !tasaUsdtVes || tasaUsdtVes <= 0) return null;
  return Math.round((totalBs / tasaUsdtVes) * 100) / 100;
}

export function pedidoLines(pedido: PosPedidoRow): TicketLine[] {
  return Array.isArray(pedido.items_json) ? (pedido.items_json as TicketLine[]) : [];
}

export function usd(amount: number): string {
  return `${amount.toFixed(2).replace(".", ",")}$`;
}

export function itemCountLabel(count: number): string {
  return `${count} ${count === 1 ? "ítem" : "ítems"}`;
}

export function minutesAgo(iso: string, now: number): number {
  return Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
}
