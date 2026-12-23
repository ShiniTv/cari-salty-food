export type PedidoEspera = {
  min: number;
  max: number;
  texto: string;
};

const ZONE_WAIT: Record<string, readonly [number, number]> = {
  centro: [30, 40],
  barrios: [40, 55],
  afuera: [50, 70],
};

const WAIT_STATES = new Set([
  "nuevo",
  "disponible",
  "esperando_pago",
  "pago_en_revision",
  "pagado",
  "en_preparacion",
]);

function range(min: number, max: number): PedidoEspera {
  return { min, max, texto: `${min}–${max} min` };
}

/** Orientative wait after the shop confirms. Not a kitchen promise. */
export function estimatePedidoEspera(
  tipo: string | null | undefined,
  zonaId: string | null | undefined,
): PedidoEspera {
  if (tipo === "pickup") return range(20, 30);
  if (tipo === "local") return range(15, 25);
  const zone = zonaId ? ZONE_WAIT[zonaId] : undefined;
  if (zone) return range(zone[0], zone[1]);
  return range(35, 55);
}

export function shouldShowPedidoEspera(estado: string | null | undefined): boolean {
  return typeof estado === "string" && WAIT_STATES.has(estado);
}

export function nextStepCopy(estado: string | null | undefined): string {
  switch (estado) {
    case "nuevo":
      return "Guardá este enlace. El estado se actualiza acá cuando el local confirme disponibilidad.";
    case "disponible":
      return "Hay stock. En un momento aparece cómo pagar en este mismo enlace.";
    case "ajuste_pendiente":
      return "Revisá los productos marcados y elegí qué hacer con cada uno.";
    case "esperando_pago":
      return "Pagá con los datos de esta pantalla y subí el comprobante acá.";
    case "pago_en_revision":
      return "El local está revisando el comprobante. Este enlace se actualiza solo.";
    case "pagado":
    case "en_preparacion":
      return "El pedido ya está en cocina. Seguí el estado desde este enlace.";
    case "listo":
      return "El pedido está listo. Si es retiro, pasá por el local; si es delivery, sale en camino.";
    case "en_camino":
      return "El repartidor ya salió. Podés seguir el delivery desde este enlace.";
    default:
      return "Guardá este enlace para volver a ver el pedido.";
  }
}
