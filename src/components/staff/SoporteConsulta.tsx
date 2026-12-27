import { useEffect, useState, type FormEvent } from "react";
import { inputClass } from "../gm/ui";

export function SoporteConsulta() {
  const [token, setToken] = useState("");
  const [recurso, setRecurso] = useState<"diagnostico" | "pedidos">("diagnostico");
  const [datos, setDatos] = useState<unknown>(null);
  const [vence, setVence] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!vence) return;
    const ms = Math.max(0, new Date(vence).getTime() - Date.now());
    const timer = window.setTimeout(() => {
      setDatos(null);
      setVence(null);
      setToken("");
      setError("El acceso de soporte venció.");
    }, ms);
    return () => window.clearTimeout(timer);
  }, [vence]);

  async function consultar(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setDatos(null);
    setVence(null);
    try {
      const res = await fetch(`/api/soporte?recurso=${recurso}`, {
        headers: { Authorization: `Bearer ${token.trim()}` },
        cache: "no-store",
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) throw new Error(body?.error || "No pudimos completar la consulta");
      setDatos(body.datos);
      setVence(body.expires_at);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No pudimos completar la consulta");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-3xl p-[var(--space-6)] text-[var(--color-white)]">
      <h1 className="text-2xl font-bold">Soporte temporal</h1>
      <p className="my-[var(--space-3)] text-[var(--color-muted)]">
        Acceso de solo lectura autorizado por el administrador del negocio. Cada consulta queda registrada.
      </p>
      <form onSubmit={(e) => void consultar(e)} className="grid gap-[var(--space-3)]">
        <label className="grid gap-[var(--space-1)]">
          Código de acceso
          <input type="password" autoComplete="off" required className={inputClass} value={token} onChange={(e) => setToken(e.target.value)} />
        </label>
        <label className="grid gap-[var(--space-1)]">
          Consulta
          <select className={inputClass} value={recurso} onChange={(e) => setRecurso(e.target.value as "diagnostico" | "pedidos")}>
            <option value="diagnostico">Diagnóstico general</option>
            <option value="pedidos">Últimos pedidos</option>
          </select>
        </label>
        <div className="flex gap-[var(--space-2)]">
          <button type="submit" disabled={busy} className="min-h-11 bg-[var(--color-orange)] px-[var(--space-4)] font-bold text-[var(--color-ink)] disabled:opacity-40">
            {busy ? "Consultando…" : "Consultar"}
          </button>
          <button type="button" className="min-h-11 border border-[var(--color-border)] px-[var(--space-4)]" onClick={() => {
            setToken(""); setDatos(null); setVence(null); setError(null);
          }}>Cerrar consulta</button>
        </div>
      </form>
      {error && <p role="alert" className="mt-[var(--space-4)] text-[var(--color-orange)]">{error}</p>}
      {datos != null && (
        <section className="mt-[var(--space-4)]">
          {vence && <p className="mb-[var(--space-2)] text-[var(--color-muted)]">Acceso válido hasta {new Date(vence).toLocaleString("es-VE", { timeZone: "America/Caracas" })}</p>}
          <pre className="overflow-auto border border-[var(--color-border)] bg-[var(--color-panel)] p-[var(--space-4)] text-[var(--text-sm)]">{JSON.stringify(datos, null, 2)}</pre>
        </section>
      )}
    </main>
  );
}
