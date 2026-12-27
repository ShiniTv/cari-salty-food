import type { APIRoute } from "astro";
import { z } from "zod";
import { authorizeStaff } from "../../../lib/staffAuth";
import { requireCajaUnlock } from "../../../lib/cajaUnlock";
import { createServiceClient } from "../../../lib/supabase/client";
import { checkRateLimitDurable } from "../../../lib/ratelimit";
import { logError } from "../../../lib/observability";
import {
  ejecutarOperacion,
  idempotenciaInvalida,
  leerIdempotencia,
  respuestaErrorOperacion,
} from "../../../lib/operaciones";

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

const adjustSchema = z.object({
  item_id: z.string().min(1).max(80),
  delta: z.number().int().min(-9999).max(9999),
  motivo: z.enum(["entrada", "merma", "ajuste"]),
});

export const GET: APIRoute = async ({ request }) => {
  const auth = await authorizeStaff(request, ["gm", "recepcion"]);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
  const supabase = createServiceClient();
  if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

  const [{ data: items, error: itemsErr }, { data: moves, error: movesErr }] = await Promise.all([
    supabase.from("items").select("id, titulo, stock, disponible, disponible_manual").order("titulo"),
    supabase
      .from("stock_movimientos")
      .select("id, item_id, delta, motivo, pedido_id, created_at")
      .order("created_at", { ascending: false })
      .limit(40),
  ]);
  if (itemsErr || movesErr) {
    logError("api.pos.stock.get", itemsErr || movesErr);
    return json({ ok: false, error: "No pudimos leer el inventario" }, 503);
  }
  return json({ ok: true, items: items ?? [], movimientos: moves ?? [] });
};

export const POST: APIRoute = async ({ request }) => {
  try {
    const auth = await authorizeStaff(request, ["gm", "recepcion"]);
    if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
    if (!(await checkRateLimitDurable(`pos-stock:${auth.userId}`, 40, 60_000))) {
      return json({ ok: false, error: "Demasiados ajustes seguidos" }, 429);
    }
    const supabase = createServiceClient();
    if (!supabase) return json({ ok: false, error: "Backend no configurado" }, 503);

    const unlock = await requireCajaUnlock(request, auth, supabase);
    if (!unlock.ok) return json({ ok: false, error: unlock.error }, unlock.status);

    const parsed = adjustSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success || parsed.data.delta === 0) return json({ ok: false, error: "Ajuste inválido" }, 400);
    if (auth.role === "recepcion" && parsed.data.motivo !== "merma") {
      return json({ ok: false, error: "Recepción solo puede registrar merma" }, 403);
    }
    if (parsed.data.motivo === "merma" && parsed.data.delta > 0) {
      return json({ ok: false, error: "La merma descuenta unidades" }, 400);
    }
    if (auth.role === "gm" && parsed.data.motivo === "entrada" && parsed.data.delta < 0) {
      return json({ ok: false, error: "La entrada suma unidades" }, 400);
    }

    const idem = leerIdempotencia(request, parsed.data);
    if (idem.invalida) return idempotenciaInvalida();
    const { data, error } = await ejecutarOperacion(supabase, "stock", parsed.data, auth.userId, idem);
    if (error) return respuestaErrorOperacion(error, "No pudimos ajustar el stock");
    return json(data);
  } catch (err) {
    logError("api.pos.stock.post", err);
    return json({ ok: false, error: "No pudimos ajustar el stock" }, 500);
  }
};
