import { useCallback, useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import type { MenuCategory, MenuItem } from "../../data/menu";

type ComboRow = {
  id: string;
  titulo: string;
  precio: number;
  categoria: string;
  disponible: boolean;
  combo_componentes: { item_id: string; cantidad: number }[];
};

export function CombosPanel({
  supabase,
  items,
  categories,
  success,
  error: notifyError,
}: {
  supabase: SupabaseClient<Database>;
  items: MenuItem[];
  categories: MenuCategory[];
  success: (msg: string) => void;
  error: (msg: string) => void;
}) {
  const [combos, setCombos] = useState<ComboRow[]>([]);
  const [titulo, setTitulo] = useState("");
  const [precio, setPrecio] = useState("0");
  const [categoria, setCategoria] = useState(categories[0]?.id ?? "burgers");
  const [itemId, setItemId] = useState(items[0]?.id ?? "");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    const res = await fetch("/api/gm/combos", { headers: { Authorization: `Bearer ${token}` } });
    const body = (await res.json().catch(() => null)) as { ok?: boolean; combos?: ComboRow[] } | null;
    if (res.ok && body?.ok) setCombos(body.combos ?? []);
  }, [supabase]);

  useEffect(() => {
    void load();
  }, [load]);

  async function create() {
    const price = Number(precio);
    if (!titulo.trim() || !(price >= 0) || !itemId) {
      notifyError("Completá nombre, precio y un componente");
      return;
    }
    setBusy(true);
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) {
      setBusy(false);
      return;
    }
    const res = await fetch("/api/gm/combos", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        titulo: titulo.trim(),
        precio: price,
        categoria,
        componentes: [{ item_id: itemId, cantidad: 1 }],
      }),
    });
    const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    setBusy(false);
    if (!res.ok || !body?.ok) {
      notifyError(body?.error || "No se pudo crear el combo");
      return;
    }
    setTitulo("");
    success("Combo creado");
    void load();
  }

  return (
    <section className="mt-3 border border-white/10 bg-[var(--color-panel)] p-3">
      <h2 className="font-display text-[13px] uppercase tracking-tight text-white">Combos</h2>
      <p className="mt-1 text-[12px] text-white/55">Precio propio. El servidor descuenta cada componente.</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <input className="h-10 border border-white/15 bg-black/40 px-2 text-[13px] text-white" placeholder="Nombre" value={titulo} onChange={(e) => setTitulo(e.target.value)} />
        <input className="h-10 border border-white/15 bg-black/40 px-2 text-[13px] text-white" placeholder="Precio USD" value={precio} onChange={(e) => setPrecio(e.target.value)} />
        <select className="h-10 border border-white/15 bg-black/40 px-2 text-[13px] text-white" value={categoria} onChange={(e) => setCategoria(e.target.value as MenuCategory["id"])}>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.nombre}</option>
          ))}
        </select>
        <select className="h-10 border border-white/15 bg-black/40 px-2 text-[13px] text-white" value={itemId} onChange={(e) => setItemId(e.target.value)}>
          {items.filter((i) => !i.id.startsWith("combo:")).map((i) => (
            <option key={i.id} value={i.id}>{i.title}</option>
          ))}
        </select>
      </div>
      <button type="button" disabled={busy} onClick={() => void create()} className="mt-2 h-10 bg-[var(--color-orange)] px-3 text-[12px] font-bold text-black disabled:opacity-40">
        Crear combo
      </button>
      <ul className="mt-3 space-y-1">
        {combos.map((combo) => (
          <li key={combo.id} className="flex justify-between gap-2 text-[12px] text-white/80">
            <span>{combo.titulo}</span>
            <span className="tabular-nums">{combo.precio}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
