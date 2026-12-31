import type { DeliveryZona, Resena, SiteContentMap } from "../../lib/catalog";
import { SITE } from "./site";

export const LEGACY_PLACEHOLDER_AUTHORS = new Set<string>([]);

export const FALLBACK_RESENAS: Resena[] = [];

export const FALLBACK_ZONAS: DeliveryZona[] = [];

export const DEFAULT_SITE_CONTENT: SiteContentMap = {
  "home.tagline": "",
  "home.slogan": "",
  "contacto.horarios": SITE.hoursPlaceholder,
  "contacto.zonas_delivery": "Consultar por WhatsApp al pedir",
  "ops.horario": "",
  "ops.cerrado": "0",
  "ops.delivery_local": "0",
  "ops.delivery_externo": "0",
  "ops.delivery_propio": "1",
  "pago.titular": "",
  "pago.pago_movil": "",
  "pago.banco": "",
  "pago.instrucciones": "Realizá el pago con uno de los métodos disponibles y subí el comprobante en tu enlace de pedido.",
  "media.hero_bg": "",
  "media.nosotros_hero": "",
  "media.nosotros_cocina": "",
  "media.nosotros_mesa": "",
  "media.social_1": "",
  "media.social_2": "",
  "media.social_3": "",
  "media.social_4": "",
};
