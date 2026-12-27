export type EstadoSuscripcion =
  | "sin_configurar"
  | "activa"
  | "aviso"
  | "gracia"
  | "bloqueo_pedidos"
  | "solo_lectura"
  | "cancelada";

export interface SuscripcionInfo {
  configurada: boolean;
  estado: EstadoSuscripcion;
  suscripcion?: {
    vencimiento: string;
    aviso_dias: number;
    gracia_dias: number;
    bloqueo_dias: number;
    moneda: string;
    precio_mensual_usd: number | null;
    precio_instalacion_usd: number | null;
    tasa_fuente: "bcv" | "manual";
    tasa_manual: number | null;
    piloto_inicio: string;
    piloto_dias: number;
    version: string;
  };
  inicio_bloqueo?: string;
  inicio_solo_lectura?: string;
}

export const ESTADO_SUSCRIPCION_LABEL: Record<EstadoSuscripcion, string> = {
  sin_configurar: "Sin restricciones de suscripción",
  activa: "Activa",
  aviso: "Próximo vencimiento",
  gracia: "Período de gracia",
  bloqueo_pedidos: "Pedidos nuevos bloqueados",
  solo_lectura: "Solo lectura",
  cancelada: "Cancelada",
};

export function bloqueaPedidosNuevos(estado: EstadoSuscripcion): boolean {
  return estado === "bloqueo_pedidos" || estado === "solo_lectura" || estado === "cancelada";
}

export function esSoloLectura(estado: EstadoSuscripcion): boolean {
  return estado === "solo_lectura" || estado === "cancelada";
}

export function mensajeSuscripcion(estado: EstadoSuscripcion): string {
  switch (estado) {
    case "aviso":
      return "La suscripción vence pronto.";
    case "gracia":
      return "La suscripción venció y está en período de gracia. Regularizá el pago para evitar restricciones.";
    case "bloqueo_pedidos":
      return "La suscripción no permite crear pedidos nuevos. Podés terminar los pedidos en curso.";
    case "solo_lectura":
    case "cancelada":
      return "La suscripción está en modo de solo lectura. Podés exportar los datos y terminar los pedidos en curso.";
    default:
      return "";
  }
}

/** Rutas que continúan disponibles para completar pedidos, exportar o gestionar soporte. */
export function rutaPermitidaEnRestriccion(path: string, method: string): boolean {
  const p = path.length > 1 ? path.replace(/\/+$/, "") : path;
  const m = method.toUpperCase();
  if (["GET", "HEAD", "OPTIONS"].includes(m)) return true;
  if (p === "/api/gm/soporte" || p === "/api/gm/exportar") return true;
  if (p === "/api/pos/pin" || p === "/api/pos/pedidos/enlace") return true;
  if (p === "/api/cupones/validar") return true;
  if (p === "/api/pos/cobrar" || p === "/api/pos/caja" || p === "/api/pos/repartidores") return true;
  if (/^\/api\/pos\/pedidos\/(estado|ajuste|retiro)$/.test(p)) return true;
  if (p === "/api/pos/pedidos" && m === "DELETE") return true;
  if (p === "/api/reparto/tomar") return true;
  if (/^\/api\/pedidos\/[^/]+\/(ajuste|cambio|comprobante)$/.test(p)) return true;
  if (p.startsWith("/api/cron/")) return true;
  return false;
}
