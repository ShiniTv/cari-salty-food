import { useCallback, useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import type { MesaRow } from "../../lib/mesas";
import { Card, Spinner } from "./ui";

export function MesasPanel({ supabase }: { supabase: SupabaseClient<Database> }) {
  const [mesas, setMesas] = useState<MesaRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const [numero, setNumero] = useState("");
  const [etiqueta, setEtiqueta] = useState("");
  const [zona, setZona] = useState("salon");
  const [capacidad, setCapacidad] = useState("4");

  const getToken = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  }, [supabase]);

  const load = useCallback(async () => {
    const token = await getToken();
    if (!token) return;
    const res = await fetch("/api/gm/mesas", {
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = (await res.json().catch(() => null)) as {
      ok?: boolean;
      mesas?: MesaRow[];
      error?: string;
    } | null;
    if (!res.ok || !json?.ok) {
      setError(json?.error || "No pudimos cargar las mesas");
    } else {
      setMesas(json.mesas ?? []);
      setError(null);
    }
    setLoading(false);
  }, [getToken]);

  useEffect(() => {
    void load();
  }, [load]);

  async function createMesa(e: React.FormEvent) {
    e.preventDefault();
    const num = Number.parseInt(numero, 10);
    if (!Number.isFinite(num) || num < 1) {
      setError("Indicá un número de mesa válido (1 o mayor).");
      return;
    }
    setBusy(true);
    setError(null);
    setFlash(null);
    const token = await getToken();
    if (!token) {
      setError("Sesión expirada");
      setBusy(false);
      return;
    }
    const cap = capacidad.trim() ? Number.parseInt(capacidad, 10) : null;
    const res = await fetch("/api/gm/mesas", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        numero: num,
        etiqueta: etiqueta.trim() || null,
        zona: zona.trim() || "salon",
        capacidad: cap && cap > 0 ? cap : null,
        activa: true,
      }),
    });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    setBusy(false);
    if (!res.ok || !json?.ok) {
      setError(json?.error || "No pudimos crear la mesa");
      return;
    }
    setNumero("");
    setEtiqueta("");
    setFlash(`Mesa ${num} creada`);
    await load();
  }

  async function toggleActiva(mesa: MesaRow) {
    setBusy(true);
    setError(null);
    const token = await getToken();
    if (!token) {
      setBusy(false);
      return;
    }
    const res = await fetch("/api/gm/mesas", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ id: mesa.id, activa: !mesa.activa }),
    });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    setBusy(false);
    if (!res.ok || !json?.ok) {
      setError(json?.error || "No pudimos actualizar la mesa");
      return;
    }
    await load();
  }

  async function removeMesa(mesa: MesaRow) {
    if (!window.confirm(`¿Eliminar Mesa ${mesa.numero}? Los pedidos anteriores conservan su etiqueta.`)) {
      return;
    }
    setBusy(true);
    setError(null);
    const token = await getToken();
    if (!token) {
      setBusy(false);
      return;
    }
    const res = await fetch("/api/gm/mesas", {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ id: mesa.id }),
    });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    setBusy(false);
    if (!res.ok || !json?.ok) {
      setError(json?.error || "No pudimos eliminar la mesa");
      return;
    }
    setFlash(`Mesa ${mesa.numero} eliminada`);
    await load();
  }

  return (
    <div className="space-y-6">
      <Card className="p-5">
        <h2 className="text-[16px] font-semibold text-white">Nueva mesa</h2>
        <p className="mt-1 text-[13px] text-white/55">
          Las mesas activas aparecen en el plano de <code>/salon</code> y en el selector del POS.
        </p>

        <form onSubmit={(e) => void createMesa(e)} className="mt-4 grid gap-3 sm:grid-cols-4">
          <input
            type="number"
            min={1}
            max={999}
            required
            value={numero}
            onChange={(e) => setNumero(e.target.value)}
            placeholder="Número (ej. 6)"
            className="h-10 border border-white/15 bg-black/40 px-3 text-[13px] text-white placeholder:text-white/35 focus:border-[var(--color-orange)]/70 focus:outline-none"
          />
          <input
            type="text"
            maxLength={40}
            value={etiqueta}
            onChange={(e) => setEtiqueta(e.target.value)}
            placeholder="Etiqueta (ej. Ventana)"
            className="h-10 border border-white/15 bg-black/40 px-3 text-[13px] text-white placeholder:text-white/35 focus:border-[var(--color-orange)]/70 focus:outline-none"
          />
          <input
            type="text"
            maxLength={40}
            value={zona}
            onChange={(e) => setZona(e.target.value)}
            placeholder="Zona (salon, terraza)"
            className="h-10 border border-white/15 bg-black/40 px-3 text-[13px] text-white placeholder:text-white/35 focus:border-[var(--color-orange)]/70 focus:outline-none"
          />
          <input
            type="number"
            min={1}
            max={50}
            value={capacidad}
            onChange={(e) => setCapacidad(e.target.value)}
            placeholder="Capacidad"
            className="h-10 border border-white/15 bg-black/40 px-3 text-[13px] text-white placeholder:text-white/35 focus:border-[var(--color-orange)]/70 focus:outline-none"
          />
          <div className="sm:col-span-4 flex items-center justify-between gap-3">
            <div className="text-[12px]">
              {error && <span className="text-red-400">{error}</span>}
              {flash && <span className="text-emerald-300">{flash}</span>}
            </div>
            <button
              type="submit"
              disabled={busy}
              className="bg-[var(--color-orange)] px-4 py-2 text-[12px] font-semibold uppercase tracking-[0.08em] text-black transition hover:brightness-110 disabled:opacity-40"
            >
              {busy ? "Guardando..." : "Agregar mesa"}
            </button>
          </div>
        </form>
      </Card>

      <Card className="p-5">
        <h2 className="text-[16px] font-semibold text-white">Mesas configuradas ({mesas.length})</h2>
        {loading ? (
          <div className="py-8 flex justify-center">
            <Spinner />
          </div>
        ) : mesas.length === 0 ? (
          <p className="mt-3 text-[13px] text-white/55">Todavía no hay mesas creadas.</p>
        ) : (
          <div className="mt-4 divide-y divide-white/10">
            {mesas.map((m) => (
              <div key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="text-[14px] font-semibold text-white">
                    Mesa {m.numero}
                    {m.etiqueta ? ` · ${m.etiqueta}` : ""}
                  </p>
                  <p className="text-[12px] text-white/50">
                    Zona: {m.zona}
                    {m.capacidad ? ` · ${m.capacidad} personas` : ""}
                    {!m.activa ? " · Inactiva" : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void toggleActiva(m)}
                    className="border border-white/15 px-3 py-1.5 text-[12px] text-white/80 hover:border-white/35 hover:text-white"
                  >
                    {m.activa ? "Desactivar" : "Activar"}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void removeMesa(m)}
                    className="border border-red-500/30 px-3 py-1.5 text-[12px] text-red-300 hover:border-red-400/60"
                  >
                    Eliminar
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
