import type { APIRoute } from "astro";
import { z } from "zod";
import { authorizePermission } from "../../../lib/staffAuth";
import { createServiceClient } from "../../../lib/supabase/client";
import { modifierGroupsSchema } from "../../../lib/modificadores";
import {
  ejecutarOperacion,
  idempotenciaInvalida,
  leerIdempotencia,
  respuestaErrorOperacion,
} from "../../../lib/operaciones";
import { logError } from "../../../lib/observability";

const stock = z.number().int().min(0).max(1_000_000).nullable();

const schema = z
  .object({
    item_id: z.string().min(1).max(200),
    patch: z
      .object({
        titulo: z.string().max(300),
        descripcion: z.string().max(5000).nullable(),
        precio: z.number().min(0).max(1_000_000),
        categoria: z.string().min(1).max(200),
        disponible: z.boolean(),
        disponible_manual: z.boolean(),
        destacado: z.boolean(),
        nuevo: z.boolean(),
        imagen_url: z.string().max(4000).nullable(),
        media_id: z.string().nullable(),
        modificadores: modifierGroupsSchema,
      })
      .partial()
      .strict(),
    stock: stock.optional(),
    stock_anterior: stock.optional(),
  })
  .strict();

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export const PATCH: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizePermission(request, "menu.editar");
    if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return json({ ok: false, error: "Datos del producto inválidos" }, 400);
    const idem = leerIdempotencia(request, parsed.data);
    if (idem.invalida) return idempotenciaInvalida();
    const db = createServiceClient();
    if (!db) return json({ ok: false, error: "Backend no configurado" }, 503);

    const body = parsed.data;
    if (body.stock !== undefined && body.stock_anterior === undefined) {
      return json({ ok: false, error: "Falta el stock anterior" }, 400);
    }
    const { data, error } = await ejecutarOperacion(db, "editar_item", body, auth.userId, idem);
    if (error) return respuestaErrorOperacion(error, "No pudimos guardar el producto");
    return json(data);
  } catch (err) {
    logError("api.gm.items.patch", err);
    return json({ ok: false, error: "No pudimos guardar el producto" }, 500);
  }
};
