import type { APIRoute } from "astro";
import { getCatalog, getActiveDiscountPct, getDeliveryZonas, getSiteContent } from "../../lib/catalog";
import { getOpenStatus } from "../../lib/hours";
import { SITE } from "../../data/site";

/**
 * Lightweight catalog snapshot for cart revalidation + checkout UI.
 */
export const GET: APIRoute = async () => {
  const okHeaders = {
    "Content-Type": "application/json",
    "Cache-Control": "public, max-age=30, stale-while-revalidate=60",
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
    const hasItems = catalog.items.length > 0;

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
          modificadores: i.modificadores ?? [],
        })),
        descuento_pct: descuentoPct,
        zonas,
        open: {
          open: open.open,
          label: open.label,
          hours: open.hoursRaw,
        },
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
