import type { APIRoute } from "astro";
import { getCatalog, getActiveDiscountPct, getDeliveryZonas, getSiteContent } from "../../lib/catalog";
import { resolveBrand } from "../../lib/brand";
import { getOpenStatus } from "../../lib/hours";
import { SITE } from "../../data/site";
import { isCleanInstallation } from "../../lib/installation";
import { aplicarModulosAContenido, modulosDesdeContenido } from "../../lib/modulos";
import { getInstallationState, getPreviewAdmin, getStaffFromRequest } from "../../lib/installationServer";

/**
 * Lightweight catalog snapshot for cart revalidation + checkout UI.
 */
export const GET: APIRoute = async ({ request }) => {
  const okHeaders = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  };
  const noStoreHeaders = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  };

  try {
    const clean = isCleanInstallation();
    if (clean) {
      const state = await getInstallationState();
      if (!state.published) {
        const allowed =
          !state.unavailable &&
          Boolean((await getPreviewAdmin(request)) || (await getStaffFromRequest(request)));
        if (!allowed) {
          const content = await getSiteContent();
          const brand = resolveBrand(content);
          return new Response(
            JSON.stringify({
              ok: true,
              publicado: false,
              brand: {
                nombre: brand.nombre,
                logoUrl: brand.logoUrl,
                colorPrimario: brand.colorPrimario,
                subtitulo: brand.subtitulo,
              },
              items: [],
              zonas: [],
              descuento_pct: 0,
              open: { open: false, label: "Próximamente", hours: "" },
              delivery_local: false,
              delivery_externo: false,
            }),
            { status: 200, headers: noStoreHeaders },
          );
        }
      }
    }

    const [catalog, descuentoPct, zonas, content] = await Promise.all([
      getCatalog(),
      getActiveDiscountPct(),
      getDeliveryZonas(),
      getSiteContent(),
    ]);
    const open = getOpenStatus(
      content["ops.horario"] || (clean ? "" : SITE.openingHours),
      content["ops.cerrado"] === "1",
    );
    if (clean && open.reason === "bad_config") {
      open.open = false;
      open.label = "Horario por confirmar";
    }
    const brand = resolveBrand(content);
    const modulos = modulosDesdeContenido(content);
    const entrega = aplicarModulosAContenido(content);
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
          ...(clean
            ? {
                whatsappE164: brand.whatsappE164,
                instagramUrl: brand.instagramUrl,
                prefijoPedido: brand.prefijoPedido,
              }
            : {}),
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
        ...(clean
          ? { categories: [...catalog.categories].sort((a, b) => a.orden - b.orden).map((c) => ({ id: c.id, nombre: c.nombre })) }
          : {}),
        descuento_pct: descuentoPct,
        zonas,
        open: {
          open: open.open,
          label: open.label,
          hours: open.hoursRaw,
        },
        delivery_local: entrega["ops.delivery_local"] !== "0",
        ...(clean ? { pickup: content["ops.pickup"] !== "0" } : {}),
        delivery_externo: entrega["ops.delivery_externo"] === "1",
        pedidos_web: modulos.pedidos_web,
        cupones: modulos.cupones,
        salon: modulos.salon,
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
