import type { DeliveryZona, Resena, SiteContentMap } from "../../lib/catalog";
import { SITE } from "./site";

/** Seed placeholders from early migrations — not real Instagram comments. */
export const LEGACY_PLACEHOLDER_AUTHORS = new Set([
  "@sofi.comeria",
  "@alejandro.apure",
  "@losmarquitosve",
]);

export const FALLBACK_RESENAS: Resena[] = [
  {
    id: "ig-anareina44",
    autor: "@anareina44",
    texto: "Las mejores hamburguesas del mundo 🤤🔥",
    estrellas: 5,
    destacado: true,
  },
  {
    id: "ig-marionnyg",
    autor: "@marionnyg",
    texto: "Las mejores 😍🔥🤤",
    estrellas: 5,
    destacado: true,
  },
  {
    id: "ig-isaacphotooo",
    autor: "@isaacphotooo",
    texto: "Se puede pedir una burger así de grande?! 🔥😍",
    estrellas: 5,
    destacado: true,
  },
  {
    id: "ig-maylisjazpe",
    autor: "@maylis.jazpe",
    texto: "Para una hamburguesa tan grande merece un mordisco más grande y no lo pienso discutir. 😂",
    estrellas: 5,
    destacado: false,
  },
  {
    id: "ig-marionnyg-2",
    autor: "@marionnyg",
    texto: "No me importa nada 😂 yo voy derechito por mi Burguer 😌😍",
    estrellas: 5,
    destacado: false,
  },
  {
    id: "ig-mariex2",
    autor: "@mariex_2",
    texto: "Dios mío por Dios, qué pecado 😢… Y uno comiendo arepa",
    estrellas: 5,
    destacado: false,
  },
];

export const FALLBACK_ZONAS: DeliveryZona[] = [
  { id: "centro", nombre: "Centro / Casco", costo_usd: 1.5, activa: true, orden: 1 },
  { id: "barrios", nombre: "Barrios cercanos", costo_usd: 2, activa: true, orden: 2 },
  { id: "afuera", nombre: "Zonas alejadas", costo_usd: 3, activa: true, orden: 3 },
];

export const DEFAULT_SITE_CONTENT: SiteContentMap = {
    "home.tagline": SITE.tagline,
    "home.slogan": SITE.slogan,
    "contacto.horarios": SITE.hoursPlaceholder,
    "contacto.zonas_delivery": "Consultar por WhatsApp al pedir",
    "ops.horario": SITE.openingHours,
    "ops.cerrado": "0",
    "ops.delivery_local": "1",
    "ops.delivery_externo": "0",
    "ops.delivery_propio": "1",
    "pago.titular": "Cari Salty Food",
    "pago.pago_movil": SITE.whatsappDisplay,
    "pago.banco": "Consultar en el panel",
    "pago.instrucciones":
      "Realizá el pago por Pago Móvil o transferencia y subí el comprobante en tu enlace de pedido.",
    "nosotros.testimonio_1_quote":
      "La Cari es otra cosa: pan suave, crunch real y el cheddar en su punto. Las #1 de la ciudad, sin discusión.",
    "nosotros.testimonio_1_author": "@sofi.comeria",
    "nosotros.testimonio_2_quote":
      "Pedí por WhatsApp y llegó caliente. La Royal me salvó el viernes y el sabor se quedó hasta el lunes.",
    "nosotros.testimonio_2_author": "@alejandro.apure",
    "nosotros.testimonio_3_quote":
      "Vinimos por una burger y nos quedamos por los tequeños. Todo para compartir, todo delicioso.",
    "nosotros.testimonio_3_author": "@losmarquitosve",
    "media.hero_bg": "/media/hero-bg.avif",
    "media.nosotros_hero": "/media/burger-duo.jpg",
    "media.nosotros_cocina": "/media/burger-hands.jpg",
    "media.nosotros_mesa": "/media/food-3.jpg",
    "media.social_1": "/media/burger-duo.jpg",
    "media.social_2": "/media/burger-close.jpg",
    "media.social_3": "/media/food-3.jpg",
    "media.social_4": "/media/burger-bacon.jpg",
    "media.cat_burgers": "/media/burger-bacon.jpg",
    "media.cat_salchipapas": "/media/food-1.jpg",
    "media.cat_hotdogs": "/media/food-4.jpg",
    "media.cat_especial": "/media/food-2.jpg",
    "media.cat_raciones": "/media/food-3.jpg",
    "media.cat_extras": "/media/food-5.jpg",
    "media.cat_bebidas": "/media/food-6.jpg",
};
