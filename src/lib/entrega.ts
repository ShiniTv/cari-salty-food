export type RepartoModo = "local" | "externo";
export type AlcanceReparto = "local" | "externo";

export type EntregaPedido = {
  tipo?: string | null;
  retiro_tercero?: boolean | null;
  reparto_modo?: string | null;
};

/** Missing key keeps the current shop behavior: local delivery stays on. */
export function deliveryLocalActivo(content: Record<string, string | undefined> | null | undefined): boolean {
  return content?.["ops.delivery_local"] !== "0";
}

/** External couriers stay off until the GM turns the switch on. */
export function deliveryExternoActivo(content: Record<string, string | undefined> | null | undefined): boolean {
  return content?.["ops.delivery_externo"] === "1";
}

export function modoReparto(pedido: EntregaPedido): RepartoModo | null {
  if (pedido.tipo !== "delivery") return null;
  return pedido.reparto_modo === "externo" ? "externo" : "local";
}

/** Zone fee applies only to the restaurant's own delivery. */
export function costoEnvioDeModo(repartoModo: RepartoModo | null, zonaUsd: number): number {
  return repartoModo === "local" ? zonaUsd : 0;
}

export function etiquetaEntrega(pedido: EntregaPedido): string {
  if (pedido.retiro_tercero) return "Retiro por delivery del cliente";
  if (pedido.tipo === "delivery" && pedido.reparto_modo === "externo") return "Motorizado externo";
  if (pedido.tipo === "delivery") return "Delivery";
  if (pedido.tipo === "local") return "En local";
  if (pedido.tipo === "pickup") return "Pick-up";
  return "Delivery";
}

export function alcanceDe(raw: string | null | undefined): AlcanceReparto {
  return raw === "externo" ? "externo" : "local";
}

export function puedeTomarPedido(
  alcance: AlcanceReparto,
  pedido: EntregaPedido & { pagado_at?: string | null; estado?: string | null; repartidor_id?: string | null },
): boolean {
  if (pedido.tipo !== "delivery" || pedido.estado !== "listo" || pedido.repartidor_id) return false;
  if (!pedido.pagado_at) return false;
  return modoReparto(pedido) === alcance;
}

export function vistaDisponibleExterna(pedido: {
  id: string;
  codigo: string;
  referencia?: string | null;
  items_json?: unknown;
  created_at: string;
}) {
  const referencia = pedido.referencia?.trim() || "";
  return {
    id: pedido.id,
    codigo: pedido.codigo,
    direccion: null,
    referencia: referencia ? referencia.slice(0, 40) : "Dirección al tomar el pedido",
    lat: null,
    lng: null,
    items: Array.isArray(pedido.items_json)
      ? (pedido.items_json as { qty?: number }[]).reduce((n, line) => n + (line.qty || 0), 0)
      : 0,
    created_at: pedido.created_at,
    envio_cliente: true,
  };
}

/** True when PostgREST reports that the delivery-mode columns are not migrated yet. */
export function schemaEntregaAusente(message: string | null | undefined): boolean {
  const text = (message || "").toLowerCase();
  return text.includes("retiro_tercero") || text.includes("reparto_modo") || text.includes("alcance_reparto");
}

export function pedidoNecesitaModoNuevo(retiroTercero: boolean, repartoModo: string | null): boolean {
  return retiroTercero || repartoModo === "externo";
}

export function resolveEntregaPublica(input: {
  tipo: "delivery" | "pickup" | "local";
  retiroTercero?: boolean | null;
  repartoModo?: string | null;
  deliveryLocal: boolean;
  deliveryExterno: boolean;
}):
  | { ok: true; tipo: "delivery" | "pickup" | "local"; retiro_tercero: boolean; reparto_modo: RepartoModo | null }
  | { ok: false; error: string } {
  if (input.tipo === "local") {
    return { ok: true, tipo: "local", retiro_tercero: false, reparto_modo: null };
  }
  if (input.tipo === "pickup") {
    return { ok: true, tipo: "pickup", retiro_tercero: Boolean(input.retiroTercero), reparto_modo: null };
  }
  const modo: RepartoModo = input.repartoModo === "externo" ? "externo" : "local";
  if (modo === "externo" && !input.deliveryExterno) {
    return { ok: false, error: "El motorizado externo no está disponible ahora" };
  }
  if (modo === "local" && !input.deliveryLocal) {
    return { ok: false, error: "El delivery del local no está disponible. Elegí retiro o pick-up." };
  }
  return { ok: true, tipo: "delivery", retiro_tercero: false, reparto_modo: modo };
}
