import type { APIRoute } from "astro";
import { z } from "zod";
import {
  installationAdmin,
  installationDbError,
  installationJson as json,
  readInstallationBody,
} from "../../../lib/installationApi";
import { getAllItemsForPricing, getSiteContent } from "../../../lib/catalog";
import { resolveBrand } from "../../../lib/brand";
import { cartLineSchema, generatePedidoCodigo, recalculatePedido } from "../../../lib/orders";
import {
  ejecutarOperacion,
  esColisionCodigo,
  leerIdempotencia,
  leerOperacionPrevia,
} from "../../../lib/operaciones";
import { verificarPedidoNuevo } from "../../../lib/suscripcionServer";
import { logError } from "../../../lib/observability";
import type { createServiceClient } from "../../../lib/supabase/client";

const schema = z.discriminatedUnion("accion", [
  z
    .object({
      accion: z.literal("crear"),
      items: z.array(cartLineSchema.pick({ id: true, qty: true, modificadores: true })).min(1).max(40),
    })
    .strict(),
  z
    .object({
      accion: z.literal("borrar"),
      pedidos: z.array(z.uuid()).max(500),
      turnos: z.array(z.uuid()).max(500),
      confirmar: z.literal(true),
    })
    .strict()
    .refine((v) => v.pedidos.length + v.turnos.length > 0, "Seleccioná los datos de prueba que querés borrar"),
  z.object({ accion: z.literal("reintentar_comprobantes") }).strict(),
]);

async function cleanProofs(db: NonNullable<ReturnType<typeof createServiceClient>>): Promise<number> {
  const { data, error } = await db.from("instalacion_comprobantes_pendientes").select("path").limit(500);
  if (error) {
    logError("api.gm.pruebas.comprobantes", new Error(error.message));
    return -1;
  }
  let pending = 0;
  for (const row of data ?? []) {
    try {
      const used = await db.from("pedidos").select("id").eq("comprobante_url", row.path).limit(1);
      if (used.error) throw new Error(used.error.message);
      if (!used.data?.length) {
        const removed = await db.storage.from("payment-proofs").remove([row.path]);
        if (removed.error) throw new Error(removed.error.message);
      }
      const deleted = await db.from("instalacion_comprobantes_pendientes").delete().eq("path", row.path);
      if (deleted.error) throw new Error(deleted.error.message);
    } catch (err) {
      pending++;
      logError("api.gm.pruebas.comprobante", err);
    }
  }
  return pending;
}

export const POST: APIRoute = async ({ request }) => {
  try {
    const admin = await installationAdmin(request);
    if (!admin.ok) return admin.response;
    const { db, userId } = admin;
    const body = await readInstallationBody(request);
    if (!body.ok) return body.response;
    const parsed = schema.safeParse(body.data);
    if (!parsed.success) {
      return json({ ok: false, error: parsed.error.issues[0]?.message || "Datos inválidos" }, 400);
    }
    const action = parsed.data;

    if (action.accion === "reintentar_comprobantes") {
      return json({ ok: true, comprobantes_pendientes: await cleanProofs(db) });
    }

    if (action.accion === "borrar") {
      const { data, error } = await db.rpc("instalacion_limpiar_pruebas", {
        p_actor: userId,
        p_pedidos: action.pedidos,
        p_turnos: action.turnos,
      });
      if (error) return installationDbError(error, "No pudimos borrar los datos de prueba");
      const result = (data ?? {}) as Record<string, unknown>;
      const pending = await cleanProofs(db);
      return json({
        ok: true,
        pedidos: result.pedidos ?? 0,
        turnos: result.turnos ?? 0,
        comprobantes_pendientes: pending,
      });
    }

    const idem = leerIdempotencia(request, action);
    if (idem.invalida || !idem.clave) {
      return json({ ok: false, error: "Falta una clave válida para crear el pedido de prueba" }, 400);
    }
    const previous = await leerOperacionPrevia(db, "crear_pedido_pos", userId, idem);
    if (previous.error) return installationDbError(previous.error, "No pudimos verificar el pedido");
    if (previous.data) return json(previous.data);

    const restriction = await verificarPedidoNuevo(db);
    if (restriction) return restriction;

    const [catalog, content] = await Promise.all([getAllItemsForPricing(), getSiteContent()]);
    const priced = recalculatePedido(action.items, catalog);
    if (!priced.ok) return json({ ok: false, error: priced.error }, 400);
    const prefix = resolveBrand(content).prefijoPedido;

    for (let attempt = 0; attempt < 4; attempt++) {
      const { data, error } = await ejecutarOperacion(
        db,
        "crear_pedido_pos",
        {
          row: {
            codigo: generatePedidoCodigo(prefix),
            items_json: priced.items,
            total_estimado: priced.total,
            subtotal: priced.subtotal,
            descuento: priced.descuento,
            descuento_pct: priced.descuento_pct,
            costo_envio: 0,
            nombre_cliente: "Pedido de prueba",
            notas: "PRUEBA",
            tipo: "local",
            canal: "pos",
            atendido_por: userId,
            estado: "en_preparacion",
            preparacion_at: new Date().toISOString(),
            es_prueba: true,
          },
          respuesta: { estado: "en_preparacion", total: priced.total, es_prueba: true },
        },
        userId,
        idem,
      );
      if (!error && data) return json(data);
      if (error && esColisionCodigo(error)) continue;
      if (error) return installationDbError(error, "No pudimos crear el pedido de prueba");
      break;
    }
    return json({ ok: false, error: "No pudimos crear el pedido de prueba" }, 500);
  } catch (error) {
    logError("api.gm.pruebas", error);
    return json({ ok: false, error: "No pudimos completar la operación de prueba" }, 500);
  }
};
