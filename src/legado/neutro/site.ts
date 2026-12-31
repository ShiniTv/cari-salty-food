/** Valores iniciales sin identidad de ningún negocio. La marca real se configura en el panel. */
export const SITE = {
  name: "Nuevo negocio",
  handle: "",
  tagline: "Pedí en línea",
  slogan: "Comida preparada para vos",
  crunchy: "",
  city: "",
  state: "",
  country: "Venezuela",
  address: "",
  whatsappDisplay: "",
  whatsappE164: "",
  whatsappUrl: "",
  instagramUrl: "",
  instagramHandle: "",
  hoursPlaceholder: "Consulta horarios por WhatsApp o Instagram",
  openingHours: "",
  // Centro geográfico de Venezuela.
  geo: { lat: 8, lng: -66 },
  deliveryNote: "Delivery y retiro",
} as const;
