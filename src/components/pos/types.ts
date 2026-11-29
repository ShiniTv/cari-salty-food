import type { PedidoEstado } from "../../lib/orders";

export type CatalogItem = {
  id: string;
  title: string;
  price: number;
  disponible: boolean;
  image: string | null;
  category: string;
};

export type DeliveryZona = { id: string; nombre: string; costo_usd: number };

export type CatalogSnapshot = {
  items: CatalogItem[];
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
  comprobante_url: string | null;
  pago_referencia?: string | null;
  created_at: string;
};

export const PEDIDO_COLUMNS =
  "id, codigo, items_json, total_estimado, subtotal, descuento, costo_envio, total_bs, nombre_cliente, telefono, direccion, notas, tipo, mesa, mesa_id, canal, estado, metodo_pago, comprobante_url, pago_referencia, created_at";

export function pedidoLines(pedido: PosPedidoRow): TicketLine[] {
  return Array.isArray(pedido.items_json) ? (pedido.items_json as TicketLine[]) : [];
}

export function usd(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

export function minutesAgo(iso: string, now: number): number {
  return Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
}
