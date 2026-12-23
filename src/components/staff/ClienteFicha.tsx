import { useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";

type Ficha = {
  id: string;
  telefono: string;
  nombre: string | null;
  notas: string | null;
};

type PedidoMini = {
  id: string;
  codigo: string;
  estado: string;
  total_estimado: number;
  created_at: string;
};

export function ClienteFicha({
  supabase,
  token,
}: {
  supabase: SupabaseClient<Database>;
  token?: string;
}) {
  const [telefono, setTelefono] = useState("");
  const [ficha, setFicha] = useState<Ficha | null>(null);
  const [pedidos, setPedidos] = useState<PedidoMini[]>([]);
  const [total, setTotal] = useState(0);
  const [notas, setNotas] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);

  async function authToken() {
    if (token) return token;
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  }

  async function search() {
    setError(null);
    const access = await authToken();
    if (!access) return;
    const res = await fetch(`/api/pos/clientes?telefono=${encodeURIComponent(telefono)}`, {
      headers: { Authorization: `Bearer ${access}` },
    });
    const body = (await res.json().catch(() => null)) as {
      ok?: boolean;
      error?: string;
      cliente?: Ficha | null;
      pedidos?: PedidoMini[];
      total_pagado?: number;
    } | null;
    setSearched(true);
    if (!res.ok || !body?.ok) {
      setError(body?.error || "No se pudo buscar");
      return;
    }
    setFicha(body.cliente ?? null);
    setPedidos(body.pedidos ?? []);
    setTotal(body.total_pagado ?? 0);
    setNotas(body.cliente?.notas ?? "");
  }

  async function saveNotas() {
    if (!ficha) return;
    const access = await authToken();
    if (!access) return;
    const res = await fetch("/api/pos/clientes", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${access}` },
      body: JSON.stringify({ id: ficha.id, notas }),
    });
    const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    if (!res.ok || !body?.ok) setError(body?.error || "No se pudo guardar la nota");
  }

  return (
    <section className="border border-white/10 bg-[var(--color-panel)] p-3">
      <h2 className="font-display text-[13px] uppercase tracking-tight text-white">Cliente</h2>
      <div className="mt-2 flex gap-2">
        <input
          className="h-10 min-w-0 flex-1 border border-white/15 bg-black/40 px-2 text-[13px] text-white"
          placeholder="Teléfono"
          value={telefono}
          onChange={(e) => setTelefono(e.target.value)}
          aria-label="Teléfono del cliente"
        />
        <button type="button" onClick={() => void search()} className="h-10 bg-[var(--color-orange)] px-3 text-[12px] font-bold text-black">
          Buscar
        </button>
      </div>
      {error && <p className="mt-2 text-[12px] text-red-200" role="alert">{error}</p>}
      {searched && !ficha && !error && <p className="mt-2 text-[12px] text-white/55">Sin ficha para ese teléfono.</p>}
      {ficha && (
        <div className="mt-3">
          <p className="text-[14px] font-semibold text-white">{ficha.nombre || "Sin nombre"}</p>
          <p className="text-[12px] text-white/55">{ficha.telefono}</p>
          <p className="mt-1 text-[12px] text-white/70">Pagado: {total.toFixed(2)} USD</p>
          <textarea
            className="mt-2 min-h-16 w-full border border-white/15 bg-black/40 px-2 py-1.5 text-[12px] text-white"
            value={notas}
            onChange={(e) => setNotas(e.target.value)}
            aria-label="Notas del cliente"
          />
          <button type="button" onClick={() => void saveNotas()} className="mt-1 text-[12px] text-white/70 underline">
            Guardar nota
          </button>
          <ul className="mt-2 space-y-1">
            {pedidos.map((p) => (
              <li key={p.id} className="flex justify-between text-[12px] text-white/75">
                <span>{p.codigo}</span>
                <span>{p.estado.replace(/_/g, " ")}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
