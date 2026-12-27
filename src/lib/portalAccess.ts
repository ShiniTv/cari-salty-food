import { timingSafeEqual } from "node:crypto";
import type { createServiceClient } from "./supabase/client";
import {
  isPortalToken,
  LEGACY_PORTAL_EXPIRED_ERROR,
  parsePortalIdentifier,
} from "./portalLinks";

type ServiceClient = NonNullable<ReturnType<typeof createServiceClient>>;

export type ResolvedPortal =
  | { ok: true; codigo: string; legacy: boolean }
  | { ok: false; status: 404 | 410 | 503; error: string };

const NOT_FOUND = { ok: false, status: 404, error: "Pedido no encontrado" } as const;

export function portalErrorResponse(status: number, error: string): Response {
  return new Response(JSON.stringify({ ok: false, error }), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}

/** Validates the identifier before accessing the database. */
export function precheckPortal(raw: string | undefined, invalidStatus: 400 | 404 = 404): Response | null {
  const parsed = parsePortalIdentifier(raw);
  if (parsed.kind === "expired") return portalErrorResponse(410, LEGACY_PORTAL_EXPIRED_ERROR);
  if (parsed.kind === "invalid") {
    return portalErrorResponse(invalidStatus, invalidStatus === 400 ? "Código inválido" : "Pedido no encontrado");
  }
  return null;
}

export async function resolvePortalAccess(
  db: ServiceClient,
  raw: string | undefined,
  now = Date.now(),
): Promise<ResolvedPortal> {
  const parsed = parsePortalIdentifier(raw, now);
  if (parsed.kind === "expired") return { ok: false, status: 410, error: LEGACY_PORTAL_EXPIRED_ERROR };
  if (parsed.kind === "invalid") return NOT_FOUND;
  if (parsed.kind === "legacy") return { ok: true, codigo: parsed.value, legacy: true };

  const { data: tokenRow, error } = await db
    .from("pedido_portal_tokens")
    .select("pedido_id, token")
    .eq("token", parsed.value)
    .maybeSingle();
  if (error) return { ok: false, status: 503, error: "Servicio no disponible temporalmente" };
  if (!tokenRow || !isPortalToken(tokenRow.token)) return NOT_FOUND;

  const a = Buffer.from(tokenRow.token);
  const b = Buffer.from(parsed.value);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return NOT_FOUND;

  const { data: pedido, error: pedidoError } = await db
    .from("pedidos")
    .select("codigo")
    .eq("id", tokenRow.pedido_id)
    .maybeSingle();
  if (pedidoError) return { ok: false, status: 503, error: "Servicio no disponible temporalmente" };
  if (!pedido) return NOT_FOUND;
  return { ok: true, codigo: pedido.codigo, legacy: false };
}

/** Returns the token of an order. Callers must authorize the recipient first. */
export async function getPortalToken(
  db: ServiceClient,
  order: { id?: string | null; codigo?: string | null },
): Promise<string | null> {
  let id = order.id ?? null;
  if (!id && order.codigo) {
    const { data, error } = await db.from("pedidos").select("id").eq("codigo", order.codigo).maybeSingle();
    if (error || !data) return null;
    id = data.id;
  }
  if (!id) return null;
  const { data, error } = await db
    .from("pedido_portal_tokens")
    .select("token")
    .eq("pedido_id", id)
    .maybeSingle();
  if (error || !data || !isPortalToken(data.token)) return null;
  return data.token;
}
