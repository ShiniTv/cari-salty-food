import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { CATALOGO_CSV_HEADERS, type CatalogoFila } from "../../lib/catalogoCsv";
import { downloadCsv } from "../../lib/csv";
import { DAY_OPTIONS, formatOpeningHours, parseOpeningHoursParts, type OpeningHoursParts } from "../../lib/hours";
import { Card, inputClass, labelClass, Spinner } from "./ui";

type Zone = { id?: string; nombre: string; costo_usd: number };
type ConfirmKey = "pagos" | "whatsapp" | "horarios" | "entrega";
type Form = {
  nombre: string;
  whatsapp: string;
  direccion: string;
  ciudad: string;
  estado: string;
  horario: string;
  delivery_local: boolean;
  delivery_externo: boolean;
  pickup: boolean;
  zonas: Zone[];
};
type Data = {
  instalacion: {
    modo: "cari" | "clean";
    publicado_at: string | null;
    version_app: string | null;
    commit_git: string | null;
    version_migracion: string | null;
    dominio: string | null;
    titularidad: Record<string, string>;
    instalado_at: string;
    configuracion_confirmada: unknown;
  };
  actual: { version: string; commit: string | null };
  versiones: {
    id: number;
    version_app: string;
    commit_git: string | null;
    version_migracion: string | null;
    origen: string;
    created_at: string;
  }[];
  pruebas: {
    pedidos: { id: string; codigo: string; estado: string; total_estimado: number; created_at: string }[];
    turnos: { id: string; estado: string; abierto_at: string; cerrado_at: string | null }[];
    comprobantes_pendientes: number;
  };
  productos: { id: string; titulo: string; precio: number }[];
  contenido?: Record<string, string>;
  zonas?: Zone[];
  pagos?: { id: string; nombre: string; activo: boolean }[];
  requisitos?: Record<string, boolean>;
  configuracion?: Record<string, unknown>;
};

const CONFIRMATIONS: { key: ConfirmKey; label: string }[] = [
  { key: "pagos", label: "Confirmo los métodos y datos de pago" },
  { key: "whatsapp", label: "Confirmo el número de WhatsApp" },
  { key: "horarios", label: "Confirmo los horarios de atención" },
  { key: "entrega", label: "Confirmo las opciones de entrega y retiro" },
];
const REQUIREMENTS: Record<string, string> = {
  marca: "Nombre del negocio",
  pagos: "Métodos de pago",
  whatsapp: "WhatsApp",
  horarios: "Horarios",
  entrega: "Entrega",
  catalogo: "Catálogo",
};
const EMPTY_CONFIRM: Record<ConfirmKey, boolean> = {
  pagos: false,
  whatsapp: false,
  horarios: false,
  entrega: false,
};

const primary =
  "inline-flex h-11 items-center justify-center bg-[var(--color-orange)] px-4 text-[12px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)] disabled:cursor-not-allowed disabled:opacity-40 sm:h-9";
const secondary =
  "inline-flex h-11 items-center justify-center border border-white/15 px-4 text-[12px] font-semibold text-white transition hover:border-white/30 hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40 sm:h-9";
const muted = "text-[13px] leading-relaxed text-white/60";
const check = "flex min-h-9 items-center gap-2 text-[13px] text-white";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="space-y-4 p-4 sm:p-5">
      <h2 className="font-display text-[15px] uppercase tracking-tight text-white">{title}</h2>
      {children}
    </Card>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className={labelClass}>{label}</span>
      <span className="mt-1 block">{children}</span>
    </label>
  );
}

function formFrom(data: Data): Form {
  const c = data.contenido ?? {};
  return {
    nombre: c["brand.nombre"] ?? "",
    whatsapp: c["brand.whatsapp"] ?? "",
    direccion: c["brand.direccion"] ?? "",
    ciudad: c["brand.ciudad"] ?? "",
    estado: c["brand.estado"] ?? "",
    horario: c["ops.horario"] ?? "",
    delivery_local: c["ops.delivery_local"] === "1",
    delivery_externo: c["ops.delivery_externo"] === "1",
    pickup: c["ops.pickup"] !== "0",
    zonas: (data.zonas ?? []).map((z) => ({ ...z })),
  };
}

function date(value: string | null | undefined): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("es-VE", { dateStyle: "short", timeStyle: "short" });
}

function key(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function sameJson(a: unknown, b: unknown): boolean {
  const norm = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(norm);
    if (v && typeof v === "object") {
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>)
          .sort(([x], [y]) => x.localeCompare(y))
          .map(([k, value]) => [k, norm(value)]),
      );
    }
    return v;
  };
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}

type ApiResult = Record<string, unknown> & { ok?: boolean; error?: string; errores?: string[] };

export function InstalacionPanel({ supabase }: { supabase: SupabaseClient<Database> }) {
  const [data, setData] = useState<Data | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [details, setDetails] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [confirm, setConfirm] = useState(EMPTY_CONFIRM);

  const [csv, setCsv] = useState("");
  const [csvRows, setCsvRows] = useState<CatalogoFila[] | null>(null);
  const [csvKey, setCsvKey] = useState("");
  const [fileInput, setFileInput] = useState(0);
  const [fileName, setFileName] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const [product, setProduct] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [orderKey, setOrderKey] = useState("");
  const [selectedOrders, setSelectedOrders] = useState<string[]>([]);
  const [selectedShifts, setSelectedShifts] = useState<string[]>([]);
  const [deleteConfirm, setDeleteConfirm] = useState(false);

  const request = useCallback(
    async (url: string, body?: unknown, idem?: string): Promise<ApiResult> => {
      const { data: session } = await supabase.auth.getSession();
      const token = session.session?.access_token;
      if (!token) throw new Error("Sesión expirada. Recargá el panel.");
      const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
      if (body !== undefined) headers["Content-Type"] = "application/json";
      if (idem) headers["Idempotency-Key"] = idem;
      const res = await fetch(url, {
        method: body === undefined ? "GET" : "POST",
        headers,
        cache: "no-store",
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const result = (await res.json().catch(() => null)) as ApiResult | null;
      if (!res.ok || !result?.ok) {
        setDetails(result?.errores ?? []);
        throw new Error(result?.error || "No pudimos completar la operación");
      }
      return result;
    },
    [supabase],
  );

  const load = useCallback(async () => {
    const result = (await request("/api/gm/instalacion")) as unknown as Data;
    setData(result);
    setForm(result.instalacion.modo === "clean" ? formFrom(result) : null);
    setConfirm(EMPTY_CONFIRM);
    setSelectedOrders((prev) => prev.filter((id) => result.pruebas.pedidos.some((p) => p.id === id)));
    setSelectedShifts((prev) => prev.filter((id) => result.pruebas.turnos.some((t) => t.id === id)));
    setProduct((prev) =>
      result.productos.some((p) => p.id === prev) ? prev : result.productos[0]?.id ?? "",
    );
  }, [request]);

  useEffect(() => {
    let alive = true;
    void load()
      .catch((err) => {
        if (alive) setError(err instanceof Error ? err.message : "No pudimos cargar la instalación");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [load]);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setDetails([]);
    setMessage("");
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No pudimos completar la operación");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <Spinner />
      </div>
    );
  }

  const clean = data?.instalacion.modo === "clean";
  const published = Boolean(data?.instalacion.publicado_at);
  const dirty = Boolean(data && form && !sameJson(form, formFrom(data)));
  const ready = Boolean(data?.requisitos && Object.values(data.requisitos).every(Boolean));
  const changedSincePublish = Boolean(
    published && clean && data?.configuracion &&
      !sameJson(data.configuracion, data.instalacion.configuracion_confirmada),
  );
  const hours = form ? parseOpeningHoursParts(form.horario) : null;

  function update<K extends keyof Form>(field: K, value: Form[K]) {
    setForm((prev) => (prev ? { ...prev, [field]: value } : prev));
  }
  function updateHours(part: Partial<OpeningHoursParts>) {
    const base: OpeningHoursParts = hours ?? {
      startDay: "Mo",
      endDay: "Su",
      openTime: "09:00",
      closeTime: "18:00",
    };
    update("horario", formatOpeningHours({ ...base, ...part }));
  }

  const toggle = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto py-3 md:pr-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-xl uppercase tracking-tight text-white">Instalación y pruebas</h1>
          {data && (
            <p className={`mt-1 ${muted}`}>
              {clean
                ? published
                  ? `Sitio publicado desde ${date(data.instalacion.publicado_at)}.`
                  : "El sitio todavía no está publicado. Los visitantes no pueden ver la tienda ni hacer pedidos."
                : "El sitio está publicado. Desde acá podés importar el menú, crear pedidos de prueba y ver la versión instalada."}
            </p>
          )}
        </div>
        <button type="button" className={secondary} disabled={busy} onClick={() => void run(load)}>
          Actualizar
        </button>
      </div>

      {error && (
        <div role="alert" className="border border-red-400/40 p-3 text-[13px] text-red-300">
          <p>{error}</p>
          {details.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {details.map((d, i) => <li key={i}>{d}</li>)}
            </ul>
          )}
        </div>
      )}
      {message && <p role="status" className="border border-emerald-400/40 p-3 text-[13px] text-emerald-300">{message}</p>}

      {data && clean && form && (
        <>
          <Section title="Configuración del negocio">
            <form
              className="space-y-5"
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  const result = await request("/api/gm/instalacion", { accion: "guardar", ...form });
                  await load();
                  setMessage(
                    published && result.publicado === false
                      ? "Configuración guardada. El sitio quedó en vista previa hasta que vuelvas a confirmarlo."
                      : "Configuración guardada.",
                  );
                });
              }}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Nombre del negocio">
                  <input className={inputClass} required maxLength={120} value={form.nombre} onChange={(e) => update("nombre", e.target.value)} />
                </Field>
                <Field label="WhatsApp">
                  <input className={inputClass} type="tel" maxLength={30} placeholder="0412-0000000" value={form.whatsapp} onChange={(e) => update("whatsapp", e.target.value)} />
                </Field>
                <Field label="Dirección">
                  <input className={inputClass} maxLength={300} value={form.direccion} onChange={(e) => update("direccion", e.target.value)} />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Ciudad">
                    <input className={inputClass} maxLength={120} value={form.ciudad} onChange={(e) => update("ciudad", e.target.value)} />
                  </Field>
                  <Field label="Estado">
                    <input className={inputClass} maxLength={120} value={form.estado} onChange={(e) => update("estado", e.target.value)} />
                  </Field>
                </div>
              </div>

              <fieldset className="space-y-2">
                <legend className="mb-2 text-[13px] font-semibold text-white">Horario de atención</legend>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Field label="Desde">
                    <select className={inputClass} value={hours?.startDay ?? ""} onChange={(e) => updateHours({ startDay: e.target.value as OpeningHoursParts["startDay"] })}>
                      {!hours && <option value="">Elegir</option>}
                      {DAY_OPTIONS.map((d) => <option key={d.code} value={d.code}>{d.label}</option>)}
                    </select>
                  </Field>
                  <Field label="Hasta">
                    <select className={inputClass} value={hours?.endDay ?? ""} onChange={(e) => updateHours({ endDay: e.target.value as OpeningHoursParts["endDay"] })}>
                      {!hours && <option value="">Elegir</option>}
                      {DAY_OPTIONS.map((d) => <option key={d.code} value={d.code}>{d.label}</option>)}
                    </select>
                  </Field>
                  <Field label="Apertura">
                    <input className={inputClass} type="time" value={hours?.openTime ?? ""} onChange={(e) => e.target.value && updateHours({ openTime: e.target.value })} />
                  </Field>
                  <Field label="Cierre">
                    <input className={inputClass} type="time" value={hours?.closeTime ?? ""} onChange={(e) => e.target.value && updateHours({ closeTime: e.target.value })} />
                  </Field>
                </div>
              </fieldset>

              <fieldset className="space-y-2">
                <legend className="mb-2 text-[13px] font-semibold text-white">Entrega</legend>
                <div className="flex flex-wrap gap-x-6">
                  <label className={check}><input type="checkbox" checked={form.pickup} onChange={(e) => update("pickup", e.target.checked)} /> Retiro en el local</label>
                  <label className={check}><input type="checkbox" checked={form.delivery_local} onChange={(e) => update("delivery_local", e.target.checked)} /> Delivery propio</label>
                  <label className={check}><input type="checkbox" checked={form.delivery_externo} onChange={(e) => update("delivery_externo", e.target.checked)} /> Motorizado externo</label>
                </div>
                {(form.delivery_local || form.zonas.length > 0) && (
                  <div className="space-y-2">
                    {form.zonas.map((zone, index) => (
                      <div key={zone.id ?? `nueva-${index}`} className="grid grid-cols-[1fr_7rem_auto] items-end gap-2">
                        <Field label="Zona">
                          <input className={inputClass} required maxLength={120} value={zone.nombre} onChange={(e) => update("zonas", form.zonas.map((z, i) => i === index ? { ...z, nombre: e.target.value } : z))} />
                        </Field>
                        <Field label="Costo USD">
                          <input className={inputClass} required type="number" min={0} max={100000} step="0.01" value={Number.isFinite(zone.costo_usd) ? zone.costo_usd : ""} onChange={(e) => update("zonas", form.zonas.map((z, i) => i === index ? { ...z, costo_usd: e.target.value === "" ? Number.NaN : Number(e.target.value) } : z))} />
                        </Field>
                        <button type="button" className={secondary} onClick={() => update("zonas", form.zonas.filter((_, i) => i !== index))} aria-label={`Quitar zona ${zone.nombre || index + 1}`}>Quitar</button>
                      </div>
                    ))}
                    <button type="button" className={secondary} onClick={() => update("zonas", [...form.zonas, { nombre: "", costo_usd: 0 }])}>Agregar zona</button>
                  </div>
                )}
              </fieldset>
              {published && <p className={muted}>Si cambiás el nombre, WhatsApp, horarios o entrega, el sitio volverá a vista previa hasta que lo confirmes.</p>}
              <button type="submit" className={primary} disabled={busy}>Guardar configuración</button>
            </form>
          </Section>

          <Section title="Pagos">
            {data.pagos?.some((p) => p.activo) ? (
              <ul className="list-disc pl-5 text-[13px] text-white">
                {data.pagos.filter((p) => p.activo).map((p) => <li key={p.id}>{p.nombre}</li>)}
              </ul>
            ) : (
              <p className={muted}>Todavía no hay métodos de pago activos.</p>
            )}
            <div className="flex flex-wrap gap-2">
              <a className={secondary} href="/gm?tab=pagos">Configurar métodos de pago</a>
              {!data.pagos?.some((p) => p.activo) && (
                <button
                  type="button"
                  className={secondary}
                  disabled={busy}
                  onClick={() => void run(async () => {
                    await request("/api/gm/metodos-pago", {
                      tipo: "efectivo_usd",
                      nombre: "Efectivo USD",
                      moneda: "USD",
                      datos_json: {},
                      activo: true,
                    });
                    await load();
                    setMessage("Pago en efectivo agregado.");
                  })}
                >
                  Agregar efectivo en USD
                </button>
              )}
            </div>
          </Section>
        </>
      )}

      {data && (
        <Section title="Importar catálogo">
          <p className={muted}>
            Descargá la plantilla y completá titulo, categoria y precio en USD. Las demás columnas son opcionales.
            Cada importación agrega hasta 500 productos con identificadores nuevos y crea las categorías que falten.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={secondary} disabled={busy} onClick={() => downloadCsv("plantilla-catalogo.csv", CATALOGO_CSV_HEADERS, [])}>
              Descargar plantilla CSV
            </button>
            <button type="button" className={secondary} disabled={busy} onClick={() => fileRef.current?.click()}>
              Elegir archivo CSV
            </button>
            <span className="min-w-0 truncate text-[13px] text-white/60">{fileName || "Ningún archivo elegido"}</span>
            <input
              key={fileInput}
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              disabled={busy}
              className="sr-only"
              aria-label="Archivo CSV del catálogo"
              onChange={(e) => {
                const file = e.target.files?.[0];
                setCsv("");
                setCsvRows(null);
                setCsvKey("");
                setFileName(file?.name ?? "");
                if (!file) return;
                void run(async () => {
                  if (file.size > 1_000_000) throw new Error("El archivo supera el máximo de 1 MB");
                  const content = await file.text();
                  const result = await request("/api/gm/catalogo-importar", { accion: "validar", csv: content });
                  setCsv(content);
                  setCsvRows(result.filas as CatalogoFila[]);
                  setCsvKey(key());
                });
              }}
            />
          </div>
          {csvRows && (
            <div className="space-y-3">
              <p className="text-[13px] text-white">{csvRows.length} producto(s) listos para importar.</p>
              <div className="max-h-64 overflow-auto border border-[var(--color-border)]">
                <table className="w-full text-left text-[13px] text-white">
                  <thead className="text-[var(--color-muted)]">
                    <tr><th className="p-2">Producto</th><th className="p-2">Categoría</th><th className="p-2">Precio</th></tr>
                  </thead>
                  <tbody>
                    {csvRows.slice(0, 50).map((row, i) => (
                      <tr key={i} className="border-t border-[var(--color-border)]">
                        <td className="p-2">{row.titulo}</td>
                        <td className="p-2">{row.categoria}</td>
                        <td className="p-2">${row.precio.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {csvRows.length > 50 && <p className={muted}>Se muestran los primeros 50 productos.</p>}
              <button
                type="button"
                className={primary}
                disabled={busy}
                onClick={() => void run(async () => {
                  const result = await request("/api/gm/catalogo-importar", { accion: "importar", csv, clave: csvKey });
                  setCsv("");
                  setCsvRows(null);
                  setCsvKey("");
                  setFileInput((n) => n + 1);
                  setFileName("");
                  const draft = dirty ? form : null;
                  await load();
                  if (draft) setForm(draft);
                  setMessage(`Se importaron ${String(result.productos)} producto(s).`);
                })}
              >
                Importar productos
              </button>
            </div>
          )}
        </Section>
      )}

      {data && clean && (
        <Section title="Vista previa y publicación">
          <ul className="grid gap-2 sm:grid-cols-3">
            {Object.entries(REQUIREMENTS).map(([k, label]) => (
              <li key={k} className="text-[13px] text-white">
                {label}:{" "}
                <span className={data.requisitos?.[k] ? "text-emerald-300" : "text-amber-300"}>
                  {data.requisitos?.[k] ? "completo" : "pendiente"}
                </span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={secondary}
              disabled={busy}
              onClick={() => void run(async () => {
                const result = await request("/api/instalacion/preview", { destino: "/" });
                window.location.assign(String(result.destino || "/"));
              })}
            >
              Ver sitio en vista previa
            </button>
            <a className={secondary} href="/pos">Abrir caja</a>
            <a className={secondary} href="/cocina">Abrir cocina</a>
          </div>
          {changedSincePublish && (
            <p className="text-[13px] text-amber-300">La configuración cambió después de la última publicación. Revisala y volvé a confirmarla.</p>
          )}
          {(!published || changedSincePublish) && (
            <div className="space-y-2">
              {CONFIRMATIONS.map((c) => (
                <label key={c.key} className={check}>
                  <input
                    type="checkbox"
                    checked={confirm[c.key]}
                    disabled={busy}
                    onChange={(e) => setConfirm((prev) => ({ ...prev, [c.key]: e.target.checked }))}
                  />
                  {c.label}
                </label>
              ))}
              {dirty && <p className="text-[13px] text-amber-300">Guardá los cambios de configuración antes de publicar.</p>}
              {data.pruebas.pedidos.length > 0 && (
                <p className={muted}>Tenés pedidos de prueba. Podés borrarlos en la sección de datos de prueba.</p>
              )}
              <button
                type="button"
                className={primary}
                disabled={busy || dirty || !ready || !Object.values(confirm).every(Boolean)}
                onClick={() => void run(async () => {
                  await request("/api/gm/instalacion", {
                    accion: "publicar",
                    confirmaciones: confirm,
                    configuracion: data.configuracion,
                  });
                  await load();
                  setMessage("El sitio está publicado.");
                })}
              >
                Publicar sitio
              </button>
            </div>
          )}
          {published && (
            <button
              type="button"
              className={secondary}
              disabled={busy}
              onClick={() => {
                if (!window.confirm("¿Retirar el sitio público? Los visitantes no podrán hacer pedidos.")) return;
                void run(async () => {
                  await request("/api/gm/instalacion", { accion: "retirar" });
                  await load();
                  setMessage("El sitio volvió a vista previa.");
                });
              }}
            >
              Retirar publicación
            </button>
          )}
        </Section>
      )}

      {data && (
        <Section title="Datos de prueba">
          <p className={muted}>
            Los pedidos de prueba se envían a cocina y quedan marcados para poder borrarlos.
            {clean && !published ? " Todos los pedidos creados antes de publicar son de prueba." : ""}
          </p>
          <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_7rem_auto]">
            <Field label="Producto">
              <select className={inputClass} value={product} onChange={(e) => { setProduct(e.target.value); setOrderKey(""); }}>
                {data.productos.length === 0 && <option value="">Sin productos disponibles</option>}
                {data.productos.map((p) => <option key={p.id} value={p.id}>{p.titulo} — ${Number(p.precio).toFixed(2)}</option>)}
              </select>
            </Field>
            <Field label="Cantidad">
              <input className={inputClass} type="number" min={1} max={50} value={quantity} onChange={(e) => { setQuantity(Number(e.target.value)); setOrderKey(""); }} />
            </Field>
            <button
              type="button"
              className={secondary}
              disabled={busy || !product || !Number.isInteger(quantity) || quantity < 1 || quantity > 50}
              onClick={() => void run(async () => {
                const idem = orderKey || key();
                setOrderKey(idem);
                const result = await request("/api/gm/pruebas", {
                  accion: "crear",
                  items: [{ id: product, qty: quantity }],
                }, idem);
                setOrderKey("");
                const draft = dirty ? form : null;
                await load();
                if (draft) setForm(draft);
                setMessage(`Pedido de prueba ${String(result.codigo)} enviado a cocina.`);
              })}
            >
              Crear pedido de prueba
            </button>
          </div>

          {data.pruebas.pedidos.length === 0 && data.pruebas.turnos.length === 0 ? (
            <p className={muted}>No hay datos de prueba registrados.</p>
          ) : (
            <div className="space-y-3">
              <button
                type="button"
                className={secondary}
                disabled={busy}
                onClick={() => {
                  setSelectedOrders(data.pruebas.pedidos.map((p) => p.id));
                  setSelectedShifts(data.pruebas.turnos.map((t) => t.id));
                  setDeleteConfirm(false);
                }}
              >
                Seleccionar todos los datos de prueba
              </button>
              <ul className="max-h-72 divide-y divide-[var(--color-border)] overflow-y-auto">
                {data.pruebas.pedidos.map((p) => (
                  <li key={p.id}>
                    <label className={check}>
                      <input type="checkbox" checked={selectedOrders.includes(p.id)} onChange={() => { setSelectedOrders((prev) => toggle(prev, p.id)); setDeleteConfirm(false); }} />
                      <span>{p.codigo} · {p.estado.replaceAll("_", " ")} · ${Number(p.total_estimado).toFixed(2)} · {date(p.created_at)}</span>
                    </label>
                  </li>
                ))}
                {data.pruebas.turnos.map((t) => (
                  <li key={t.id}>
                    <label className={check}>
                      <input type="checkbox" checked={selectedShifts.includes(t.id)} onChange={() => { setSelectedShifts((prev) => toggle(prev, t.id)); setDeleteConfirm(false); }} />
                      <span>Turno de caja de prueba · {t.estado} · {date(t.abierto_at)}</span>
                    </label>
                  </li>
                ))}
              </ul>
              <label className={check}>
                <input type="checkbox" checked={deleteConfirm} onChange={(e) => setDeleteConfirm(e.target.checked)} />
                Confirmo el borrado definitivo de los datos de prueba seleccionados
              </label>
              <button
                type="button"
                className={secondary}
                disabled={busy || !deleteConfirm || selectedOrders.length + selectedShifts.length === 0}
                onClick={() => void run(async () => {
                  const result = await request("/api/gm/pruebas", {
                    accion: "borrar",
                    pedidos: selectedOrders,
                    turnos: selectedShifts,
                    confirmar: true,
                  });
                  setSelectedOrders([]);
                  setSelectedShifts([]);
                  setDeleteConfirm(false);
                  const draft = dirty ? form : null;
                  await load();
                  if (draft) setForm(draft);
                  setMessage(`Se borraron ${String(result.pedidos)} pedido(s) y ${String(result.turnos)} turno(s) de prueba.`);
                })}
              >
                Borrar selección de prueba
              </button>
            </div>
          )}
          {data.pruebas.comprobantes_pendientes > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <p className={muted}>{data.pruebas.comprobantes_pendientes} comprobante(s) pendientes de borrar.</p>
              <button type="button" className={secondary} disabled={busy} onClick={() => void run(async () => {
                await request("/api/gm/pruebas", { accion: "reintentar_comprobantes" });
                const draft = dirty ? form : null;
                await load();
                if (draft) setForm(draft);
              })}>Reintentar borrado de comprobantes</button>
            </div>
          )}
        </Section>
      )}

      {data && (
        <Section title="Versión y cuentas">
          <dl className="grid gap-3 sm:grid-cols-2">
            <div>
              <dt className={labelClass}>Versión registrada</dt>
              <dd className="mt-1 text-[13px] text-white">{data.instalacion.version_app || "Sin registrar"}{data.instalacion.commit_git ? ` · ${data.instalacion.commit_git.slice(0, 7)}` : ""}</dd>
            </div>
            <div>
              <dt className={labelClass}>Versión en ejecución</dt>
              <dd className="mt-1 text-[13px] text-white">{data.actual.version}{data.actual.commit ? ` · ${data.actual.commit.slice(0, 7)}` : ""}</dd>
            </div>
            <div>
              <dt className={labelClass}>Última migración registrada</dt>
              <dd className="mt-1 text-[13px] text-white">{data.instalacion.version_migracion || "Sin registrar"}</dd>
            </div>
            <div>
              <dt className={labelClass}>Dominio</dt>
              <dd className="mt-1 break-all text-[13px] text-white">{data.instalacion.dominio || "Sin registrar"}</dd>
            </div>
          </dl>
          {Object.keys(data.instalacion.titularidad ?? {}).length > 0 && (
            <ul className="grid gap-1 text-[13px] text-white sm:grid-cols-2">
              {Object.entries(data.instalacion.titularidad).map(([name, owner]) => (
                <li key={name}>
                  {({ supabase: "Supabase", vercel: "Vercel", dominio: "Dominio", datos: "Datos", codigo: "Código" } as Record<string, string>)[name] ?? name}:{" "}
                  {owner === "cliente" ? "cliente" : owner === "proveedor" ? "proveedor" : String(owner)}
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            className={secondary}
            disabled={busy}
            onClick={() => void run(async () => {
              await request("/api/gm/instalacion", { accion: "registrar_version" });
              const draft = dirty ? form : null;
              await load();
              if (draft) setForm(draft);
              setMessage("Versión registrada.");
            })}
          >
            Registrar versión actual
          </button>
          {data.versiones.length > 0 && (
            <ul className="space-y-1 text-[13px] text-[var(--color-muted)]">
              {data.versiones.map((v) => (
                <li key={v.id}>
                  {date(v.created_at)} · {v.version_app}{v.commit_git ? ` · ${v.commit_git.slice(0, 7)}` : ""} · {v.origen}
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}
    </div>
  );
}
