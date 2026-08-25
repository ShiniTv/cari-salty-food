import type { APIRoute } from "astro";
import { getCatalog, getActiveDiscountPct, getDeliveryZonas, getSiteContent } from "../../lib/catalog";
import { getOpenStatus } from "../../lib/hours";
import { SITE } from "../../data/site";

/**
 * Lightweight catalog snapshot for cart revalidation + checkout UI.
 */
export const GET: APIRoute = async () => {
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "public, max-age=30, stale-while-revalidate=60",
  };

  try {
    const [catalog, descuentoPct, zonas, content] = await Promise.all([
      getCatalog(),
      getActiveDiscountPct(),
      getDeliveryZonas(),
      getSiteContent(),
    ]);
    const open = getOpenStatus(content["ops.horario"] || SITE.openingHours, content["ops.cerrado"] === "1");

    return new Response(
      JSON.stringify({
        ok: true,
        items: catalog.items.map((i) => ({
          id: i.id,
          title: i.title,
          price: i.price,
          disponible: i.disponible !== false,
          image: i.image || null,
          category: i.category,
        })),
        descuento_pct: descuentoPct,
        zonas,
        open: {
          open: open.open,
          label: open.label,
          hours: open.hoursRaw,
        },
      }),
      { status: 200, headers },
    );
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "Error interno" }), {
      status: 500,
      headers,
    });
  }
};
