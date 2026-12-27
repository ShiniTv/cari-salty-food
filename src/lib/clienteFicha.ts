import type { createServiceClient } from "./supabase/client";
import { mismoTelefono, normalizeTelefono, pareceTelefono, telefonoVariantes } from "./clientes";
import { logError } from "./observability";
import { isValidPedidoCodigo } from "./portalPrivacy";

type ServiceClient = NonNullable<ReturnType<typeof createServiceClient>>;

type ClienteRow = {
  id: string;
  telefono: string;
  nombre: string | null;
  notas: string | null;
  creado_at: string;
};

type PedidoFichaRow = {
  id: string;
  codigo: string;
  estado: string;
  total_estimado: number;
  pagado_at: string | null;
  created_at: string;
  telefono: string | null;
  cliente_id: string | null;
  nombre_cliente: string | null;
};

export type ClienteCoincidencia = {
  telefono: string;
  nombre: string | null;
  pedidos: number;
  ultimo: string | null;
};

const CLIENTE_SELECT = "id, telefono, nombre, notas, creado_at";
const PEDIDO_SELECT = "id, codigo, estado, total_estimado, pagado_at, created_at, telefono, cliente_id, nombre_cliente";

function pedidoCerrado(estado: string) {
  return estado === "cancelado" || estado === "no_disponible";
}

function escapeIlike(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

async function readClientes(supabase: ServiceClient, telefono: string): Promise<ClienteRow[]> {
  const variants = telefonoVariantes(telefono);
  if (variants.length === 0) return [];
  const { data, error } = await supabase.from("clientes").select(CLIENTE_SELECT).in("telefono", variants);
  if (error) throw error;
  return data ?? [];
}

async function canonicalizeCliente(supabase: ServiceClient, cliente: ClienteRow, telefono: string): Promise<ClienteRow> {
  if (cliente.telefono === telefono) return cliente;
  const { data, error } = await supabase
    .from("clientes")
    .update({ telefono })
    .eq("id", cliente.id)
    .select(CLIENTE_SELECT)
    .maybeSingle();
  if (error || !data) return cliente;
  return data;
}

async function readCliente(supabase: ServiceClient, telefono: string): Promise<ClienteRow | null> {
  const rows = await readClientes(supabase, telefono);
  const canonical = normalizeTelefono(telefono);
  if (!canonical || rows.length === 0) return null;
  const preferred = rows.find((row) => row.telefono === canonical) ?? rows[0] ?? null;
  if (!preferred) return null;
  return canonicalizeCliente(supabase, preferred, canonical);
}

async function pagePedidos(
  supabase: ServiceClient,
  filter: { clienteIds?: string[]; unlinkedOnly?: boolean },
): Promise<PedidoFichaRow[]> {
  const pedidos: PedidoFichaRow[] = [];
  const pageSize = 500;
  for (let from = 0; ; from += pageSize) {
    let query = supabase.from("pedidos").select(PEDIDO_SELECT).order("created_at", { ascending: false }).range(from, from + pageSize - 1);
    if (filter.clienteIds?.length) query = query.in("cliente_id", filter.clienteIds);
    if (filter.unlinkedOnly) query = query.is("cliente_id", null);
    const { data, error } = await query;
    if (error) throw error;
    const page = (data ?? []) as PedidoFichaRow[];
    pedidos.push(...page);
    if (page.length < pageSize) break;
  }
  return pedidos;
}

function fichaPayload(cliente: ClienteRow | null, matched: PedidoFichaRow[]) {
  const ordered = [...matched].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const pedidos = ordered.slice(0, 12).map((pedido) => ({
    id: pedido.id,
    codigo: pedido.codigo,
    estado: pedido.estado,
    total_estimado: pedido.total_estimado,
    pagado_at: pedido.pagado_at,
    created_at: pedido.created_at,
  }));
  const vivos = ordered.filter((pedido) => !pedidoCerrado(pedido.estado));
  const pagado = vivos
    .filter((pedido) => pedido.pagado_at)
    .reduce((sum, pedido) => sum + Number(pedido.total_estimado || 0), 0);
  const pendiente = vivos
    .filter((pedido) => !pedido.pagado_at)
    .reduce((sum, pedido) => sum + Number(pedido.total_estimado || 0), 0);
  return {
    cliente,
    pedidos,
    pedidos_total: ordered.length,
    total_pagado: Math.round(pagado * 100) / 100,
    total_pendiente: Math.round(pendiente * 100) / 100,
  };
}

/** Creates or refreshes the ficha and links the order. Mesa orders without phone are skipped. */
export async function attachCliente(
  supabase: ServiceClient,
  pedidoId: string,
  telefono: string | null | undefined,
  nombre: string | null | undefined,
): Promise<void> {
  const normalized = normalizeTelefono(telefono);
  if (!normalized) return;

  try {
    const existing = await readCliente(supabase, normalized);
    let clienteId = existing?.id ?? null;
    if (!clienteId) {
      const { data: created, error } = await supabase
        .from("clientes")
        .insert({ telefono: normalized, nombre: nombre?.trim() || null })
        .select("id")
        .maybeSingle();
      if (error) {
        const raced = await readCliente(supabase, normalized);
        if (!raced) throw error;
        clienteId = raced.id;
      } else {
        clienteId = created?.id ?? null;
      }
    } else if (nombre?.trim() && !existing?.nombre) {
      const { error } = await supabase.from("clientes").update({ nombre: nombre.trim() }).eq("id", clienteId);
      if (error) throw error;
    }

    if (clienteId) {
      const { error } = await supabase.from("pedidos").update({ cliente_id: clienteId }).eq("id", pedidoId);
      if (error) throw error;
    }
  } catch (err) {
    logError("clientes.attach", err, { pedidoId });
  }
}

/**
 * Looks up the ficha by phone. Orders placed before the ficha existed are matched
 * by the phone on the pedido and linked, so the desk can open history and notes.
 */
export async function resolveClienteFicha(supabase: ServiceClient, telefono: string) {
  const canonical = normalizeTelefono(telefono);
  if (!canonical) return fichaPayload(null, []);

  const variantes = await readClientes(supabase, canonical);
  let cliente = await readCliente(supabase, canonical);
  const linked = variantes.length
    ? await pagePedidos(supabase, { clienteIds: variantes.map((row) => row.id) })
    : [];
  const unlinked = (await pagePedidos(supabase, { unlinkedOnly: true })).filter((pedido) =>
    mismoTelefono(pedido.telefono, canonical),
  );
  const byId = new Map<string, PedidoFichaRow>();
  for (const pedido of [...linked, ...unlinked]) byId.set(pedido.id, pedido);
  const matched = [...byId.values()];

  if (!cliente && matched.length > 0) {
    const nombre = matched.find((pedido) => pedido.nombre_cliente?.trim())?.nombre_cliente?.trim() || null;
    const { data: created, error } = await supabase
      .from("clientes")
      .insert({ telefono: canonical, nombre })
      .select(CLIENTE_SELECT)
      .maybeSingle();
    if (error) {
      cliente = await readCliente(supabase, canonical);
      if (!cliente) throw error;
    } else {
      cliente = created;
    }
  } else if (cliente && !cliente.nombre) {
    const nombre = matched.find((pedido) => pedido.nombre_cliente?.trim())?.nombre_cliente?.trim() || null;
    if (nombre) {
      const { error } = await supabase.from("clientes").update({ nombre }).eq("id", cliente.id);
      if (error) throw error;
      cliente = { ...cliente, nombre };
    }
  }

  if (cliente) {
    const pending = matched.filter((pedido) => pedido.cliente_id == null).map((pedido) => pedido.id);
    if (pending.length > 0) {
      const { error } = await supabase.from("pedidos").update({ cliente_id: cliente.id }).in("id", pending);
      if (error) throw error;
    }
  }

  return fichaPayload(cliente, matched);
}

export async function listRecentClientes(supabase: ServiceClient): Promise<ClienteCoincidencia[]> {
  const [{ data: pedidos, error: pedErr }, { data: clientes, error: cliErr }] = await Promise.all([
    supabase
      .from("pedidos")
      .select("telefono, nombre_cliente, created_at")
      .order("created_at", { ascending: false })
      .limit(80),
    supabase.from("clientes").select("telefono, nombre, creado_at").order("creado_at", { ascending: false }).limit(20),
  ]);
  if (pedErr) throw pedErr;
  if (cliErr) throw cliErr;

  const byPhone = new Map<string, ClienteCoincidencia>();
  for (const pedido of pedidos ?? []) {
    const telefono = normalizeTelefono(pedido.telefono);
    if (!telefono) continue;
    const current = byPhone.get(telefono);
    if (!current) {
      byPhone.set(telefono, {
        telefono,
        nombre: pedido.nombre_cliente?.trim() || null,
        pedidos: 1,
        ultimo: pedido.created_at,
      });
      continue;
    }
    current.pedidos += 1;
    if (!current.nombre && pedido.nombre_cliente?.trim()) current.nombre = pedido.nombre_cliente.trim();
  }
  for (const cliente of clientes ?? []) {
    const telefono = normalizeTelefono(cliente.telefono);
    if (!telefono) continue;
    const current = byPhone.get(telefono);
    if (!current) {
      byPhone.set(telefono, {
        telefono,
        nombre: cliente.nombre?.trim() || null,
        pedidos: 0,
        ultimo: cliente.creado_at,
      });
      continue;
    }
    if (cliente.nombre?.trim()) current.nombre = cliente.nombre.trim();
  }

  return [...byPhone.values()]
    .sort((a, b) => (b.ultimo ?? "").localeCompare(a.ultimo ?? ""))
    .slice(0, 12);
}

async function findPedidoByCodigo(supabase: ServiceClient, codigo: string): Promise<PedidoFichaRow | null> {
  const { data, error } = await supabase.from("pedidos").select(PEDIDO_SELECT).eq("codigo", codigo).maybeSingle();
  if (error) throw error;
  return data;
}

async function searchByNombre(supabase: ServiceClient, nombre: string): Promise<ClienteCoincidencia[]> {
  const pattern = `%${escapeIlike(nombre)}%`;
  const [{ data: clientes, error: cliErr }, { data: pedidos, error: pedErr }] = await Promise.all([
    supabase.from("clientes").select("telefono, nombre").ilike("nombre", pattern).limit(30),
    supabase
      .from("pedidos")
      .select("telefono, nombre_cliente, created_at")
      .ilike("nombre_cliente", pattern)
      .order("created_at", { ascending: false })
      .limit(40),
  ]);
  if (cliErr) throw cliErr;
  if (pedErr) throw pedErr;

  const byPhone = new Map<string, ClienteCoincidencia>();
  for (const pedido of pedidos ?? []) {
    const telefono = normalizeTelefono(pedido.telefono);
    if (!telefono) continue;
    const current = byPhone.get(telefono);
    if (!current) {
      byPhone.set(telefono, {
        telefono,
        nombre: pedido.nombre_cliente?.trim() || null,
        pedidos: 1,
        ultimo: pedido.created_at,
      });
      continue;
    }
    current.pedidos += 1;
    if (!current.nombre && pedido.nombre_cliente?.trim()) current.nombre = pedido.nombre_cliente.trim();
  }
  for (const cliente of clientes ?? []) {
    const telefono = normalizeTelefono(cliente.telefono);
    if (!telefono) continue;
    const current = byPhone.get(telefono);
    if (!current) {
      byPhone.set(telefono, {
        telefono,
        nombre: cliente.nombre?.trim() || null,
        pedidos: 0,
        ultimo: null,
      });
      continue;
    }
    if (cliente.nombre?.trim()) current.nombre = cliente.nombre.trim();
  }
  return [...byPhone.values()].sort((a, b) => (b.ultimo ?? "").localeCompare(a.ultimo ?? ""));
}

export async function lookupClientes(supabase: ServiceClient, raw: string) {
  const query = raw.trim();
  if (!query) return { error: "Escribí un teléfono, un nombre o un código" as const };

  const digits = query.replace(/\D/g, "");
  const phoneOnly = digits.length > 0 && !/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(query);
  if (phoneOnly || pareceTelefono(query)) {
    const telefono = normalizeTelefono(query);
    if (!telefono) return { error: "Teléfono inválido" as const };
    return { ficha: await resolveClienteFicha(supabase, telefono) };
  }

  const codigo = query.toUpperCase();
  if (isValidPedidoCodigo(codigo)) {
    const pedido = await findPedidoByCodigo(supabase, codigo);
    if (!pedido) return { ficha: fichaPayload(null, []) };
    const telefono = normalizeTelefono(pedido.telefono);
    if (telefono) return { ficha: await resolveClienteFicha(supabase, telefono) };
    return { ficha: fichaPayload(null, [pedido]) };
  }

  if (query.length < 2) return { error: "Escribí al menos 2 letras" as const };
  const coincidencias = await searchByNombre(supabase, query);
  if (coincidencias.length === 1) {
    return { ficha: await resolveClienteFicha(supabase, coincidencias[0].telefono) };
  }
  return { coincidencias };
}
