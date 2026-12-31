import { SITE } from "../data/site";
import { getSiteContent, type SiteContentMap } from "./catalog";
import { resolveBrand } from "./brand";
import { isCleanInstallation, setInstallationBrand } from "./installation";
import { formatHoursForCustomer } from "./hours";
import { CITY_CENTER, type LatLng } from "./geo";

type PublicSite = {
  [K in keyof typeof SITE as Exclude<K, "geo">]: (typeof SITE)[K] extends string ? string : (typeof SITE)[K];
} & { geo: Readonly<LatLng> };

/** Datos públicos del negocio para páginas renderizadas en el servidor. */
export async function getPublicSite(): Promise<{
  clean: boolean;
  site: PublicSite;
  content: SiteContentMap;
  brand: ReturnType<typeof resolveBrand>;
}> {
  const clean = isCleanInstallation();
  if (!clean) {
    return { clean, site: SITE, content: {}, brand: resolveBrand() };
  }
  const content = await getSiteContent();
  const brand = resolveBrand(content);
  setInstallationBrand(brand);
  const location = [brand.ciudad, brand.estado].filter(Boolean).join(", ");
  const site: PublicSite = {
    name: brand.nombre,
    handle: brand.instagramHandle.replace(/^@/, ""),
    tagline: brand.tagline,
    slogan: brand.slogan,
    crunchy: "",
    city: brand.ciudad,
    state: brand.estado,
    country: "Venezuela",
    address: brand.direccion,
    whatsappDisplay: brand.whatsappDisplay,
    whatsappE164: brand.whatsappE164,
    whatsappUrl: brand.whatsappUrl,
    instagramUrl: brand.instagramUrl,
    instagramHandle: brand.instagramHandle,
    hoursPlaceholder: content["contacto.horarios"] ||
      (content["ops.horario"] ? formatHoursForCustomer(content["ops.horario"]) : "Consultá los horarios del negocio"),
    openingHours: content["ops.horario"] || "",
    geo: { ...CITY_CENTER },
    deliveryNote: location ? `Delivery y retiro en ${location}` : "Delivery y retiro",
  };
  return { clean, site, content, brand };
}
