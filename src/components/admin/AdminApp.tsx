import { useEffect, useMemo, useState } from "react";
import { createBrowserClient, getSupabaseEnv } from "../../lib/supabase/client";
import { MENU_ITEMS, CATEGORIES, formatPrice, type MenuItem } from "../../data/menu";
import type { User } from "@supabase/supabase-js";

type Tab = "menu" | "pedidos" | "contenido";

type Pedido = {
  id: string;
  items_json: { title: string; qty: number; price: number }[];
  total_estimado: number;
  nombre_cliente: string | null;
  telefono: string | null;
  notas: string | null;
  estado: string;
  created_at: string;
};

type ContentRow = {
  id?: string;
  section_key: string;
  field_key: string;
  value_text: string | null;
};

export function AdminApp() {
  const { configured } = getSupabaseEnv();
  const supabase = useMemo(() => createBrowserClient(), []);
  const [user, setUser] = useState<User | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authMsg, setAuthMsg] = useState("");
  const [tab, setTab] = useState<Tab>("menu");
  const [items, setItems] = useState<MenuItem[]>(MENU_ITEMS);
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [content, setContent] = useState<ContentRow[]>([
    { section_key: "contacto", field_key: "horarios", value_text: "Consulta horarios por WhatsApp o Instagram" },
    { section_key: "contacto", field_key: "zonas_delivery", value_text: "Consultar por WhatsApp al pedir" },
    { section_key: "home", field_key: "tagline", value_text: "Creadores de las burgers #1 de la ciudad" },
    { section_key: "home", field_key: "slogan", value_text: "Aquí serás un poco FELIZ" },
  ]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setUser(data.session?.user ?? null));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      setUser(session?.user ?? null);
    });
    return () => sub.subscription.unsubscribe();
  }, [supabase]);

  useEffect(() => {
    if (!supabase || !user) return;
    void loadRemote();
  }, [supabase, user]);

  async function loadRemote() {
    if (!supabase) return;
    const [{ data: remoteItems }, { data: remotePedidos }, { data: remoteContent }] = await Promise.all([
      supabase.from("items").select("*").order("orden"),
      supabase.from("pedidos").select("*").order("created_at", { ascending: false }).limit(50),
      supabase.from("site_content").select("*"),
    ]);

    if (remoteItems?.length) {
      setItems(
        remoteItems.map((r) => ({
          id: r.id,
          category: r.categoria as MenuItem["category"],
          title: r.titulo,
          description: r.descripcion || "",
          price: Number(r.precio),
          image: r.imagen_url || undefined,
          disponible: r.disponible,
          orden: r.orden,
          destacado: r.destacado,
          nuevo: r.nuevo,
        })),
      );
    }
    if (remotePedidos) setPedidos(remotePedidos as Pedido[]);
    if (remoteContent?.length) setContent(remoteContent as ContentRow[]);
  }

  async function login(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) {
      setAuthMsg("Configurá PUBLIC_SUPABASE_URL y PUBLIC_SUPABASE_ANON_KEY en .env");
      return;
    }
    setAuthMsg("");
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setAuthMsg(error.message);
  }

  async function magicLink(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${window.location.origin}/admin` },
    });
    setAuthMsg(error ? error.message : "Revisá tu correo para el magic link.");
  }

  async function logout() {
    await supabase?.auth.signOut();
  }

  async function toggleDisponible(item: MenuItem) {
    const next = { ...item, disponible: item.disponible === false ? true : false };
    setItems((prev) => prev.map((i) => (i.id === item.id ? next : i)));
    if (supabase && configured) {
      await supabase.from("items").update({ disponible: next.disponible !== false }).eq("id", item.id);
    }
  }

  async function toggleDestacado(item: MenuItem) {
    const next = { ...item, destacado: !item.destacado };
    setItems((prev) => prev.map((i) => (i.id === item.id ? next : i)));
    if (supabase && configured) {
      await supabase.from("items").update({ destacado: !!next.destacado }).eq("id", item.id);
    }
  }

  async function updatePrice(item: MenuItem, price: number) {
    const next = { ...item, price };
    setItems((prev) => prev.map((i) => (i.id === item.id ? next : i)));
    if (supabase && configured) {
      await supabase.from("items").update({ precio: price }).eq("id", item.id);
    }
  }

  async function updatePedidoEstado(id: string, estado: string) {
    setPedidos((prev) => prev.map((p) => (p.id === id ? { ...p, estado } : p)));
    if (supabase && configured) {
      await supabase.from("pedidos").update({ estado }).eq("id", id);
    }
  }

  async function saveContent() {
    setSaving(true);
    if (supabase && configured) {
      for (const row of content) {
        await supabase.from("site_content").upsert(
          {
            section_key: row.section_key,
            field_key: row.field_key,
            value_text: row.value_text,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "section_key,field_key" },
        );
      }
    }
    setSaving(false);
  }

  if (!configured) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-white/10 bg-[var(--color-bg-elevated)] p-8 text-white">
        <h1 className="font-display text-3xl uppercase">Admin</h1>
        <p className="mt-4 text-white/70">
          Para activar el panel, creá un proyecto Supabase, corré las migraciones en{" "}
          <code className="text-[var(--color-orange)]">supabase/migrations</code> y configurá:
        </p>
        <pre className="mt-4 overflow-x-auto rounded-xl bg-black/50 p-4 text-xs text-white/80">
{`PUBLIC_SUPABASE_URL=...
PUBLIC_SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...`}
        </pre>
        <p className="mt-4 text-sm text-white/50">
          Mientras tanto el sitio usa el menú local seed y los pedidos van directo a WhatsApp.
        </p>
        <DemoMenu items={items} onToggle={toggleDisponible} onDestacado={toggleDestacado} onPrice={updatePrice} />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-white/10 bg-[var(--color-bg-elevated)] p-8 text-white">
        <h1 className="font-display text-3xl uppercase">Admin login</h1>
        <form className="mt-6 space-y-3" onSubmit={login}>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email"
            className="w-full rounded-xl border border-white/10 bg-black/40 px-4 py-3 outline-none focus:border-[var(--color-orange)]"
          />
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password (opcional si usás magic link)"
            className="w-full rounded-xl border border-white/10 bg-black/40 px-4 py-3 outline-none focus:border-[var(--color-orange)]"
          />
          <button type="submit" className="w-full rounded-[var(--radius-md)] bg-[var(--color-orange)] py-3 font-bold text-black">
            Entrar
          </button>
          <button
            type="button"
            onClick={magicLink}
            className="w-full rounded-[var(--radius-md)] border border-white/20 py-3 font-semibold text-white"
          >
            Enviar magic link
          </button>
        </form>
        {authMsg && <p className="mt-4 text-sm text-[var(--color-orange)]">{authMsg}</p>}
      </div>
    );
  }

  return (
    <div className="mx-auto w-[var(--container)] text-white">
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl uppercase">Panel Cari</h1>
          <p className="text-sm text-white/50">{user.email}</p>
        </div>
        <button type="button" onClick={logout} className="rounded-[var(--radius-md)] border border-white/20 px-4 py-2 text-sm">
          Salir
        </button>
      </div>

      <div className="mb-6 flex gap-2">
        {(["menu", "pedidos", "contenido"] as Tab[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`rounded-[var(--radius-md)] px-4 py-2 text-sm font-semibold capitalize ${
              tab === t ? "bg-[var(--color-orange)] text-black" : "bg-white/10"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === "menu" && (
        <DemoMenu items={items} onToggle={toggleDisponible} onDestacado={toggleDestacado} onPrice={updatePrice} />
      )}

      {tab === "pedidos" && (
        <div className="space-y-3">
          {!pedidos.length && <p className="text-white/50">Sin pedidos registrados aún.</p>}
          {pedidos.map((p) => (
            <article key={p.id} className="rounded-2xl border border-white/10 bg-[var(--color-bg-elevated)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">{p.nombre_cliente || "Sin nombre"} · {formatPrice(Number(p.total_estimado))}</p>
                <select
                  value={p.estado}
                  onChange={(e) => updatePedidoEstado(p.id, e.target.value)}
                  className="rounded-lg bg-black/40 px-3 py-1 text-sm"
                >
                  <option value="nuevo">nuevo</option>
                  <option value="confirmado">confirmado</option>
                  <option value="entregado">entregado</option>
                  <option value="cancelado">cancelado</option>
                </select>
              </div>
              <p className="mt-1 text-xs text-white/40">{new Date(p.created_at).toLocaleString("es-VE")}</p>
              <ul className="mt-2 text-sm text-white/70">
                {(Array.isArray(p.items_json) ? p.items_json : []).map((line, idx) => (
                  <li key={idx}>
                    {line.qty}x {line.title}
                  </li>
                ))}
              </ul>
              {p.notas && <p className="mt-2 text-sm text-white/50">Notas: {p.notas}</p>}
            </article>
          ))}
        </div>
      )}

      {tab === "contenido" && (
        <div className="space-y-4">
          {content.map((row, idx) => (
            <label key={`${row.section_key}-${row.field_key}`} className="block">
              <span className="text-xs uppercase tracking-wider text-white/40">
                {row.section_key}.{row.field_key}
              </span>
              <textarea
                className="mt-1 w-full rounded-xl border border-white/10 bg-black/40 px-4 py-3"
                rows={2}
                value={row.value_text || ""}
                onChange={(e) => {
                  const next = [...content];
                  next[idx] = { ...row, value_text: e.target.value };
                  setContent(next);
                }}
              />
            </label>
          ))}
          <button
            type="button"
            disabled={saving}
            onClick={saveContent}
            className="rounded-[var(--radius-md)] bg-[var(--color-orange)] px-5 py-3 font-bold text-black disabled:opacity-60"
          >
            {saving ? "Guardando..." : "Guardar textos"}
          </button>
        </div>
      )}
    </div>
  );
}

function DemoMenu({
  items,
  onToggle,
  onDestacado,
  onPrice,
}: {
  items: MenuItem[];
  onToggle: (i: MenuItem) => void;
  onDestacado: (i: MenuItem) => void;
  onPrice: (i: MenuItem, price: number) => void;
}) {
  return (
    <div className="mt-6 space-y-8">
      {CATEGORIES.map((cat) => {
        const list = items.filter((i) => i.category === cat.id).sort((a, b) => a.orden - b.orden);
        if (!list.length) return null;
        return (
          <section key={cat.id}>
            <h2 className="font-display mb-3 text-xl uppercase text-[var(--color-orange)]">{cat.nombre}</h2>
            <div className="space-y-2">
              {list.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-[var(--color-bg-elevated)] p-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{item.title}</p>
                    <p className="truncate text-xs text-white/40">{item.description}</p>
                  </div>
                  <input
                    type="number"
                    step="0.1"
                    className="w-24 rounded-lg bg-black/50 px-2 py-1 text-sm"
                    value={item.price}
                    onChange={(e) => onPrice(item, Number(e.target.value))}
                  />
                  <button
                    type="button"
                    onClick={() => onDestacado(item)}
                    className={`rounded-[var(--radius-md)] px-3 py-1 text-xs font-bold ${
                      item.destacado ? "bg-[var(--color-orange)] text-black" : "bg-white/10"
                    }`}
                  >
                    Destacado
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggle(item)}
                    className={`rounded-[var(--radius-md)] px-3 py-1 text-xs font-bold ${
                      item.disponible === false ? "bg-red-500/80 text-white" : "bg-emerald-500/80 text-black"
                    }`}
                  >
                    {item.disponible === false ? "Agotado" : "Disponible"}
                  </button>
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
