export const SITE = {
  name: "Cari Salty Food",
  handle: "cari.saltyfood",
  tagline: "Creadores de las burgers #1 de la ciudad",
  slogan: "Aquí serás un poco FELIZ",
  crunchy: "Ordena lo + crunchy",
  city: "San Fernando de Apure",
  state: "Apure",
  country: "Venezuela",
  address: "Calle Muñoz, dos cuadras antes del Cementerio Viejo",
  whatsappDisplay: "0426-0478368",
  whatsappE164: "584260478368",
  whatsappUrl: "https://wa.me/584260478368",
  instagramUrl: "https://www.instagram.com/cari.saltyfood/",
  instagramHandle: "@cari.saltyfood",
  hoursPlaceholder: "Consulta horarios por WhatsApp o Instagram",
  openingHours: "Mo-Su 17:00-23:00",
  geo: { lat: 7.8836, lng: -67.4706 },
  deliveryNote: "Delivery & pick-up en San Fernando de Apure",
} as const;

export const NAV = [
  { href: "/", label: "Inicio" },
  { href: "/menu", label: "Menú" },
  { href: "/nosotros", label: "Nosotros" },
  { href: "/contacto", label: "Contacto" },
] as const;
