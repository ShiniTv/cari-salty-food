import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./supabase/client";
import { isPortalToken } from "./portalLinks";

export async function getStaffPortalUrl(
  supabase: SupabaseClient<Database> | null,
  codigo: string,
): Promise<string> {
  const session = supabase ? (await supabase.auth.getSession()).data.session : null;
  if (!session) throw new Error("Sesión expirada. Volvé a entrar.");
  const res = await fetch("/api/pos/pedidos/enlace", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({ codigo }),
    cache: "no-store",
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok || typeof data.path !== "string") {
    throw new Error(typeof data?.error === "string" ? data.error : "No se pudo obtener el enlace seguro");
  }
  const token = data.path.startsWith("/pedido/") ? data.path.slice("/pedido/".length) : "";
  if (!isPortalToken(token)) throw new Error("No se pudo obtener el enlace seguro");
  return `${window.location.origin}/pedido/${token}`;
}

export function whatsappPhone(phone: string | null | undefined): string {
  const digits = (phone || "").replace(/\D/g, "");
  if (/^58\d{10}$/.test(digits)) return digits;
  if (/^0\d{10}$/.test(digits)) return `58${digits.slice(1)}`;
  return digits;
}
