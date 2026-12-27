import type { APIRoute } from "astro";
import { getCatalog, getActiveDiscountPct, getDeliveryZonas, getSiteContent } from "../../lib/catalog";
import { resolveBrand } from "../../lib/brand";
import { getOpenStatus } from "../../lib/hours";
import { SITE } from "../../data/site";

/**
 * Lightweight catalog snapshot for cart revalidation + checkout UI.
 */
export const GET: APIRoute = async () => {
  const okHeaders = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  };
  const noStoreHeaders = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  };

  try {
    const [catalog, descuentoPct, zonas, content] = await Promise.all([
      getCatalog(),
      getActiveDiscountPct(),
      getDeliveryZonas(),
      getSiteContent(),
    ]);
    const open = getOpenStatus(content["ops.horario"] || SITE.openingHours, content["ops.cerrado"] === "1");
    const brand = resolveBrand(content);
    const hasItems = catalog.items.length > 0;

    return new Response(
      JSON.stringify({
        ok: true,
        brand: {
          nombre: brand.nombre,
          razonSocial: brand.razonSocial,
          rif: brand.rif,
          direccion: brand.direccion,
          ciudad: brand.ciudad,
          estado: brand.estado,
          whatsappDisplay: brand.whatsappDisplay,
          whatsappUrl: brand.whatsappUrl,
          instagramHandle: brand.instagramHandle,
          ivaPct: brand.ivaPct,
          igtfPct: brand.igtfPct,
          anchoTicket: brand.anchoTicket,
          pieTicket: brand.pieTicket,
          subtitulo: brand.subtitulo,
          slogan: brand.slogan,
          tagline: brand.tagline,
          logoUrl: brand.logoUrl,
          colorPrimario: brand.colorPrimario,
        },
        items: catalog.items.map((i) => ({
          id: i.id,
          title: i.title,
          price: i.price,
          disponible: i.disponible !== false,
          image: i.image || null,
          category: i.category,
          modificadores: i.modificadores ?? [],
          stock: typeof i.stock === "number" ? i.stock : null,
        })),
        descuento_pct: descuentoPct,
        zonas,
        open: {
          open: open.open,
          label: open.label,
          hours: open.hoursRaw,
        },
        delivery_local: content["ops.delivery_local"] !== "0",
        delivery_externo: content["ops.delivery_externo"] === "1",
      }),
      { status: 200, headers: hasItems ? okHeaders : noStoreHeaders },
    );
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "Error interno" }), {
      status: 500,
      headers: noStoreHeaders,
    });
  }
};
