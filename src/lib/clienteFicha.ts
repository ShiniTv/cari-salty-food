import type { createServiceClient } from "./supabase/client";
import { normalizeTelefono } from "./clientes";

type ServiceClient = NonNullable<ReturnType<typeof createServiceClient>>;

/** Creates or refreshes the ficha and links the order. Mesa orders without phone are skipped. */
export async function attachCliente(
  supabase: ServiceClient,
  pedidoId: string,
  telefono: string | null | undefined,
  nombre: string | null | undefined,
): Promise<void> {
  const normalized = normalizeTelefono(telefono);
  if (!normalized) return;

  const { data: existing } = await supabase
    .from("clientes")
    .select("id, nombre")
    .eq("telefono", normalized)
    .maybeSingle();

  let clienteId = existing?.id ?? null;
  if (!clienteId) {
    const { data: created } = await supabase
      .from("clientes")
      .insert({ telefono: normalized, nombre: nombre?.trim() || null })
      .select("id")
      .maybeSingle();
    clienteId = created?.id ?? null;
  } else if (nombre?.trim() && !existing?.nombre) {
    await supabase.from("clientes").update({ nombre: nombre.trim() }).eq("id", clienteId);
  }

  if (clienteId) {
    await supabase.from("pedidos").update({ cliente_id: clienteId }).eq("id", pedidoId);
  }
}
