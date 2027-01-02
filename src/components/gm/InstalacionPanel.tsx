import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { CATALOGO_CSV_HEADERS, type CatalogoFila } from "../../lib/catalogoCsv";
import { downloadCsv } from "../../lib/csv";
import { useModulos } from "../../lib/useModulos";
import { validateMediaFile } from "../../lib/mediaUpload";
import { DAY_OPTIONS, formatOpeningHours, parseOpeningHoursParts, type OpeningHoursParts } from "../../lib/hours";
import { ConfirmDialog, type ConfirmRequest } from "./ConfirmDialog";
import { enumLabel, formatUsd, stateLabel } from "./panelLabels";
import {
  CheckRow,
  DataItem,
  dangerBtn,
  Field,
  GroupTitle,
  Notice,
  PanelSection as Section,
  SelectField,
  ToggleRow,
  panelField,
  panelHint as muted,
  panelScroll,
  primaryBtn as primary,
  rowClass,
  secondaryBtn as secondary,
  textBtn,
} from "./PanelKit";
import { Badge, IconButton, Spinner } from "./ui";
import { CariIcon } from "../ui/CariIcon";
import { GmSplitPanelSkeleton } from "../ui/Skeletons";
import { InstalacionSaludCard } from "./InstalacionSaludCard";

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
  const modulos = useModulos();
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
  const logoRef = useRef<HTMLInputElement>(null);

  const [product, setProduct] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [orderKey, setOrderKey] = useState("");
  const [selectedOrders, setSelectedOrders] = useState<string[]>([]);
  const [selectedShifts, setSelectedShifts] = useState<string[]>([]);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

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
      <div role="status" aria-label="Cargando instalación" className="flex min-h-0 flex-1 flex-col">
        <GmSplitPanelSkeleton />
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

  const dayOptions = [
    ...(hours ? [] : [{ value: "", label: "Elegí un día" }]),
    ...DAY_OPTIONS.map((d) => ({ value: d.code as string, label: d.label as string })),
  ];
  const payments = data?.pagos?.filter((p) => p.activo) ?? [];
  const logoUrl = data?.contenido?.["brand.logo_url"]?.trim() || "";
  const doneCount = Object.keys(REQUIREMENTS).filter((k) => data?.requisitos?.[k]).length;
  const testCount = data ? data.pruebas.pedidos.length + data.pruebas.turnos.length : 0;
  const selectedCount = selectedOrders.length + selectedShifts.length;

  async function uploadLogo(file: File) {
    const check = validateMediaFile(file);
    if (!check.ok) throw new Error(check.error);
    if (!file.type.startsWith("image/")) {
      throw new Error("El logo debe ser una imagen (PNG, JPG, WebP o SVG).");
    }
    const { data: sessionData } = await supabase.auth.getSession();
    const userId = sessionData.session?.user.id ?? null;
    if (!userId) throw new Error("Sesión expirada. Recargá el panel.");

    const path = `logo-${Date.now()}-${key().slice(0, 8)}.${check.ext}`;
    const { error: upErr } = await supabase.storage.from("menu-media").upload(path, file, {
      cacheControl: "3600",
      upsert: false,
      contentType: file.type,
    });
    if (upErr) throw new Error(upErr.message);

    const { data: pub } = supabase.storage.from("menu-media").getPublicUrl(path);
    const { error: assetErr } = await supabase.from("media_assets").insert({
      path,
      public_url: pub.publicUrl,
      kind: "image",
      alt: "Logo del negocio",
      bytes: file.size,
      created_by: userId,
    });
    if (assetErr) throw new Error(assetErr.message);

    const { error: contentErr } = await supabase.from("site_content").upsert(
      {
        section_key: "brand",
        field_key: "logo_url",
        value_text: pub.publicUrl,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "section_key,field_key" },
    );
    if (contentErr) throw new Error(contentErr.message);

    await load();
    setMessage("Logo actualizado.");
  }

  async function clearLogo() {
    const { data: sessionData } = await supabase.auth.getSession();
    const userId = sessionData.session?.user.id ?? null;
    if (!userId) throw new Error("Sesión expirada. Recargá el panel.");

    const { error: contentErr } = await supabase.from("site_content").upsert(
      {
        section_key: "brand",
        field_key: "logo_url",
        value_text: "",
        updated_at: new Date().toISOString(),
      },
      { onConflict: "section_key,field_key" },
    );
    if (contentErr) throw new Error(contentErr.message);

    await load();
    setMessage("Logo quitado.");
  }

  const logoSection = data && (
    <Section
      title="Logo del negocio"
      hint="Subí el logo que se mostrará en el encabezado, pie de página y tickets."
    >
      <div className="flex flex-wrap items-center gap-3">
        {logoUrl ? (
          <img
            src={logoUrl}
            alt="Logo actual"
            className="h-14 w-auto max-w-[160px] border border-white/15 bg-black/40 object-contain p-1.5"
          />
        ) : (
          <div className="flex h-14 w-28 items-center justify-center border border-dashed border-white/15 text-[11px] text-white/45">
            Sin logo
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={secondary}
            disabled={busy}
            onClick={() => logoRef.current?.click()}
          >
            <CariIcon name="upload" size={14} />
            {logoUrl ? "Cambiar logo" : "Subir logo"}
          </button>
          {logoUrl && (
            <button
              type="button"
              className={textBtn}
              disabled={busy}
              onClick={() => void run(clearLogo)}
            >
              Quitar
            </button>
          )}
        </div>
        <input
          ref={logoRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/svg+xml,image/avif"
          disabled={busy}
          tabIndex={-1}
          className="sr-only"
          aria-label="Subir logo del negocio"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            void run(() => uploadLogo(file));
          }}
        />
      </div>
    </Section>
  );

  const configSection = data && clean && form && (
    <Section title="Configuración del negocio" aside={dirty ? <Badge tone="orange">Sin guardar</Badge> : undefined}>
      <form
        className="space-y-4"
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
        <div className="grid gap-2.5 sm:grid-cols-2">
          <Field label="Nombre del negocio">
            <input className={panelField} required maxLength={120} value={form.nombre} onChange={(e) => update("nombre", e.target.value)} />
          </Field>
          <Field label="WhatsApp">
            <input className={panelField} type="tel" maxLength={30} placeholder="0412-0000000" value={form.whatsapp} onChange={(e) => update("whatsapp", e.target.value)} />
          </Field>
          <Field label="Dirección" className="sm:col-span-2">
            <input className={panelField} maxLength={300} value={form.direccion} onChange={(e) => update("direccion", e.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-2.5 sm:col-span-2">
            <Field label="Ciudad">
              <input className={panelField} maxLength={120} value={form.ciudad} onChange={(e) => update("ciudad", e.target.value)} />
            </Field>
            <Field label="Estado">
              <input className={panelField} maxLength={120} value={form.estado} onChange={(e) => update("estado", e.target.value)} />
            </Field>
          </div>
        </div>

        <div role="group" aria-label="Horario de atención" className="space-y-2 border-t border-white/10 pt-3">
          <GroupTitle>Horario de atención</GroupTitle>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <SelectField
              label="Desde"
              value={hours?.startDay ?? ""}
              options={dayOptions}
              onChange={(v) => updateHours({ startDay: v as OpeningHoursParts["startDay"] })}
            />
            <SelectField
              label="Hasta"
              value={hours?.endDay ?? ""}
              options={dayOptions}
              onChange={(v) => updateHours({ endDay: v as OpeningHoursParts["endDay"] })}
            />
            <Field label="Apertura">
              <input className={panelField} type="time" value={hours?.openTime ?? ""} onChange={(e) => e.target.value && updateHours({ openTime: e.target.value })} />
            </Field>
            <Field label="Cierre">
              <input className={panelField} type="time" value={hours?.closeTime ?? ""} onChange={(e) => e.target.value && updateHours({ closeTime: e.target.value })} />
            </Field>
          </div>
        </div>

        <div role="group" aria-label="Entrega" className="space-y-2 border-t border-white/10 pt-3">
          <GroupTitle>Entrega</GroupTitle>
          <div className="grid gap-1.5">
            <ToggleRow label="Retiro en el local" checked={form.pickup} onChange={() => update("pickup", !form.pickup)} />
            <ToggleRow label="Delivery propio" checked={form.delivery_local} onChange={() => update("delivery_local", !form.delivery_local)} />
            <ToggleRow label="Motorizado externo" checked={form.delivery_externo} onChange={() => update("delivery_externo", !form.delivery_externo)} />
          </div>
          {(form.delivery_local || form.zonas.length > 0) && (
            <div className="space-y-2 pt-1">
              {form.zonas.map((zone, index) => (
                <div key={zone.id ?? `nueva-${index}`} className="grid grid-cols-[minmax(0,1fr)_6.5rem_auto] items-end gap-2">
                  <Field label="Zona">
                    <input className={panelField} required maxLength={120} value={zone.nombre} onChange={(e) => update("zonas", form.zonas.map((z, i) => i === index ? { ...z, nombre: e.target.value } : z))} />
                  </Field>
                  <Field label="Costo USD">
                    <input className={panelField} required type="number" min={0} max={100000} step="0.01" value={Number.isFinite(zone.costo_usd) ? zone.costo_usd : ""} onChange={(e) => update("zonas", form.zonas.map((z, i) => i === index ? { ...z, costo_usd: e.target.value === "" ? Number.NaN : Number(e.target.value) } : z))} />
                  </Field>
                  <button
                    type="button"
                    aria-label={`Quitar zona ${zone.nombre || index + 1}`}
                    title={`Quitar zona ${zone.nombre || index + 1}`}
                    onClick={() => update("zonas", form.zonas.filter((_, i) => i !== index))}
                    className="flex h-11 w-11 items-center justify-center border border-white/12 bg-white/[0.03] text-red-300/70 transition hover:border-red-400/40 hover:bg-red-500/10 hover:text-red-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-9 sm:w-9"
                  >
                    <CariIcon name="trash" size={14} />
                  </button>
                </div>
              ))}
              <button type="button" className={secondary} onClick={() => update("zonas", [...form.zonas, { nombre: "", costo_usd: 0 }])}>
                <CariIcon name="plus" size={14} />
                Agregar zona
              </button>
            </div>
          )}
        </div>
        {published && <Notice tone="warning">Si cambiás el nombre, WhatsApp, horarios o entrega, el sitio volverá a vista previa hasta que lo confirmes.</Notice>}
        <button type="submit" className={`${primary} w-full sm:w-auto`} disabled={busy}>
          <CariIcon name="check" size={15} />
          Guardar configuración
        </button>
      </form>
    </Section>
  );

  const paymentsSection = data && clean && form && (
    <Section title="Pagos" aside={<Badge tone={payments.length ? "green" : "orange"}>{payments.length ? `${payments.length} ${payments.length === 1 ? "activo" : "activos"}` : "Pendiente"}</Badge>}>
      {payments.length ? (
        <ul className="flex flex-wrap gap-1.5">
          {payments.map((p) => (
            <li key={p.id} className="inline-flex items-center gap-1.5 border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-[12px] text-white/85">
              <CariIcon name="check" size={13} className="text-emerald-300" />
              {p.nombre}
            </li>
          ))}
        </ul>
      ) : (
        <p className={muted}>Todavía no hay métodos de pago activos.</p>
      )}
      <div className="flex flex-wrap gap-2">
        <a className={`${secondary} max-sm:w-full`} href="/gm?tab=pagos">
          <CariIcon name="edit" size={14} />
          Configurar métodos de pago
        </a>
        {!payments.length && (
          <button
            type="button"
            className={`${secondary} max-sm:w-full`}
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
            <CariIcon name="plus" size={14} />
            Agregar efectivo en USD
          </button>
        )}
      </div>
    </Section>
  );

  const importSection = data && (
    <Section
      title="Importar catálogo"
      hint="Descargá la plantilla y completá titulo, categoria y precio en USD. Las demás columnas son opcionales. Cada importación agrega hasta 500 productos con identificadores nuevos y crea las categorías que falten."
    >
      <div className="relative flex flex-wrap items-center gap-2">
        <button type="button" className={`${secondary} max-sm:w-full`} disabled={busy} onClick={() => downloadCsv("plantilla-catalogo.csv", CATALOGO_CSV_HEADERS, [])}>
          <CariIcon name="down" size={14} />
          Descargar plantilla CSV
        </button>
        <button type="button" className={`${secondary} max-sm:w-full`} disabled={busy} onClick={() => fileRef.current?.click()}>
          <CariIcon name="upload" size={14} />
          Elegir archivo CSV
        </button>
        <span className={`min-w-0 max-w-full truncate text-[12px] ${fileName ? "text-white/85" : "text-white/50"}`}>{fileName || "Ningún archivo elegido"}</span>
        <input
          key={fileInput}
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          disabled={busy}
          tabIndex={-1}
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
        <div className="space-y-2.5">
          <p className="text-[13px] font-medium text-white">
            {csvRows.length} {csvRows.length === 1 ? "producto listo" : "productos listos"} para importar.
          </p>
          <div className="cari-scroll-ghost max-h-64 overflow-y-auto border border-white/10">
            <table className="w-full text-left text-[12px] text-white">
              <thead className="sticky top-0 bg-[var(--color-panel)] text-[11px] uppercase tracking-wider text-white/55">
                <tr>
                  <th className="px-3 py-2 font-medium">Producto</th>
                  <th className="hidden px-2 py-2 font-medium sm:table-cell">Categoría</th>
                  <th className="px-3 py-2 text-right font-medium">Precio</th>
                </tr>
              </thead>
              <tbody>
                {csvRows.slice(0, 50).map((row, i) => (
                  <tr key={i} className="border-t border-white/[0.06]">
                    <td className="break-words px-3 py-1.5">
                      {row.titulo}
                      <span className="block text-[11px] text-white/50 sm:hidden">{row.categoria}</span>
                    </td>
                    <td className="hidden px-2 py-1.5 text-white/65 sm:table-cell">{row.categoria}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">{formatUsd(row.precio)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {csvRows.length > 50 && <p className={muted}>Se muestran los primeros 50 productos.</p>}
          <button
            type="button"
            className={`${primary} max-sm:w-full`}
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
            <CariIcon name="check" size={15} />
            Importar productos
          </button>
        </div>
      )}
    </Section>
  );

  const publishSection = data && clean && (
    <Section
      title="Vista previa y publicación"
      aside={<Badge tone={doneCount === Object.keys(REQUIREMENTS).length ? "green" : "orange"}>{doneCount} de {Object.keys(REQUIREMENTS).length}</Badge>}
    >
      <ul className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
        {Object.entries(REQUIREMENTS).map(([k, label]) => {
          const ok = Boolean(data.requisitos?.[k]);
          return (
            <li key={k} className={`flex items-start gap-2 ${rowClass}`}>
              <CariIcon name={ok ? "check" : "clock"} size={14} className={`mt-0.5 shrink-0 ${ok ? "text-emerald-300" : "text-[var(--color-orange)]"}`} />
              <span className="min-w-0">
                <span className="block text-[12px] font-medium text-white">{label}</span>
                <span className="block text-[11px] text-white/55">{ok ? "Completo" : "Pendiente"}</span>
              </span>
            </li>
          );
        })}
      </ul>
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <button
          type="button"
          className={`${secondary} col-span-2`}
          disabled={busy}
          onClick={() => void run(async () => {
            const result = await request("/api/instalacion/preview", { destino: "/" });
            window.location.assign(String(result.destino || "/"));
          })}
        >
          <CariIcon name="eye" size={14} />
          Ver sitio en vista previa
        </button>
        <a className={secondary} href="/pos">Abrir caja</a>
        {modulos.cocina && <a className={secondary} href="/cocina">Abrir cocina</a>}
        <a className={secondary} href="/gm?tab=modulos">Elegir módulos</a>
      </div>
      {changedSincePublish && (
        <Notice tone="warning">La configuración cambió después de la última publicación. Revisala y volvé a confirmarla.</Notice>
      )}
      {(!published || changedSincePublish) && (
        <div className="space-y-2.5 border-t border-white/10 pt-3">
          <div>
            {CONFIRMATIONS.map((c) => (
              <CheckRow
                key={c.key}
                checked={confirm[c.key]}
                disabled={busy}
                onChange={(checked) => setConfirm((prev) => ({ ...prev, [c.key]: checked }))}
              >
                {c.label}
              </CheckRow>
            ))}
          </div>
          {dirty && <Notice tone="warning">Guardá los cambios de configuración antes de publicar.</Notice>}
          {data.pruebas.pedidos.length > 0 && (
            <p className={muted}>Tenés pedidos de prueba. Podés borrarlos en la sección de datos de prueba.</p>
          )}
          <button
            type="button"
            className={`${primary} max-sm:w-full`}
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
          className={`${dangerBtn} max-sm:w-full`}
          disabled={busy}
          onClick={() =>
            setConfirmReq({
              title: "Retirar publicación",
              message: "¿Retirar el sitio público? Los visitantes no podrán hacer pedidos.",
              confirmLabel: "Retirar",
              danger: true,
              onConfirm: () =>
                run(async () => {
                  await request("/api/gm/instalacion", { accion: "retirar" });
                  await load();
                  setMessage("El sitio volvió a vista previa.");
                }),
            })
          }
        >
          Retirar publicación
        </button>
      )}
    </Section>
  );

  const testSection = data && (
    <Section
      title="Datos de prueba"
      aside={testCount > 0 ? <Badge>{testCount}</Badge> : undefined}
      hint={`Los pedidos de prueba se envían a cocina y quedan marcados para poder borrarlos.${clean && !published ? " Todos los pedidos creados antes de publicar son de prueba." : ""}`}
    >
      <div className="grid grid-cols-[6rem_minmax(0,1fr)] items-end gap-2 sm:grid-cols-[minmax(0,1fr)_5.5rem]">
        <SelectField
          fieldClassName="max-sm:col-span-2"
          label="Producto"
          value={product}
          disabled={data.productos.length === 0}
          options={
            data.productos.length === 0
              ? [{ value: "", label: "Sin productos disponibles" }]
              : data.productos.map((p) => ({ value: p.id, label: `${p.titulo} · ${formatUsd(p.precio)}` }))
          }
          onChange={(v) => { setProduct(v); setOrderKey(""); }}
        />
        <Field label="Cantidad">
          <input className={panelField} type="number" min={1} max={50} value={quantity} onChange={(e) => { setQuantity(Number(e.target.value)); setOrderKey(""); }} />
        </Field>
        <button
          type="button"
          className={`${secondary} sm:col-span-2 sm:justify-self-start`}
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
          <CariIcon name="plus" size={14} className="shrink-0" />
          Crear pedido de prueba
        </button>
      </div>

      {testCount === 0 ? (
        <p className="border border-dashed border-white/12 px-3 py-4 text-center text-[12px] text-white/55">No hay datos de prueba registrados.</p>
      ) : (
        <div className="space-y-2 border-t border-white/10 pt-2.5">
          <div className="flex items-center justify-between gap-2">
            <GroupTitle>{selectedCount} de {testCount} seleccionados</GroupTitle>
            <button
              type="button"
              className={`${textBtn} -mr-2`}
              disabled={busy}
              aria-label="Seleccionar todos los datos de prueba"
              onClick={() => {
                setSelectedOrders(data.pruebas.pedidos.map((p) => p.id));
                setSelectedShifts(data.pruebas.turnos.map((t) => t.id));
                setDeleteConfirm(false);
              }}
            >
              Seleccionar todo
            </button>
          </div>
          <ul className="cari-scroll-ghost max-h-72 divide-y divide-white/[0.08] overflow-y-auto border border-white/10">
            {data.pruebas.pedidos.map((p) => (
              <li key={p.id}>
                <CheckRow className="px-3" checked={selectedOrders.includes(p.id)} onChange={() => { setSelectedOrders((prev) => toggle(prev, p.id)); setDeleteConfirm(false); }}>
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="font-semibold text-white">{p.codigo}</span>
                    <span className="tabular-nums text-white">{formatUsd(p.total_estimado)}</span>
                  </span>
                  <span className="mt-0.5 block text-[11px] text-white/55">{stateLabel(p.estado)} · {date(p.created_at)}</span>
                </CheckRow>
              </li>
            ))}
            {data.pruebas.turnos.map((t) => (
              <li key={t.id}>
                <CheckRow className="px-3" checked={selectedShifts.includes(t.id)} onChange={() => { setSelectedShifts((prev) => toggle(prev, t.id)); setDeleteConfirm(false); }}>
                  <span className="block font-semibold text-white">Turno de caja de prueba</span>
                  <span className="mt-0.5 block text-[11px] text-white/55">{stateLabel(t.estado)} · {date(t.abierto_at)}</span>
                </CheckRow>
              </li>
            ))}
          </ul>
          <CheckRow checked={deleteConfirm} onChange={setDeleteConfirm}>
            <span className="text-[12px]">Confirmo el borrado definitivo de los datos de prueba seleccionados</span>
          </CheckRow>
          <button
            type="button"
            className={`${dangerBtn} max-sm:w-full`}
            disabled={busy || !deleteConfirm || selectedCount === 0}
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
            <CariIcon name="trash" size={14} />
            Borrar selección de prueba
          </button>
        </div>
      )}
      {data.pruebas.comprobantes_pendientes > 0 && (
        <Notice tone="warning" className="flex flex-wrap items-center justify-between gap-2">
          <p>{data.pruebas.comprobantes_pendientes} comprobante(s) pendientes de borrar.</p>
          <button type="button" className={secondary} disabled={busy} onClick={() => void run(async () => {
            await request("/api/gm/pruebas", { accion: "reintentar_comprobantes" });
            const draft = dirty ? form : null;
            await load();
            if (draft) setForm(draft);
          })}>Reintentar borrado de comprobantes</button>
        </Notice>
      )}
    </Section>
  );

  const versionSection = data && (
    <Section title="Versión y cuentas">
      <dl className="grid gap-1.5 sm:grid-cols-2">
        <DataItem label="Versión registrada">{data.instalacion.version_app || "Sin registrar"}{data.instalacion.commit_git ? ` · ${data.instalacion.commit_git.slice(0, 7)}` : ""}</DataItem>
        <DataItem label="Versión en ejecución">{data.actual.version}{data.actual.commit ? ` · ${data.actual.commit.slice(0, 7)}` : ""}</DataItem>
        <DataItem label="Última migración registrada">{data.instalacion.version_migracion || "Sin registrar"}</DataItem>
        <DataItem label="Dominio">{data.instalacion.dominio || "Sin registrar"}</DataItem>
      </dl>
      {Object.keys(data.instalacion.titularidad ?? {}).length > 0 && (
        <div className="space-y-2">
          <GroupTitle>Titularidad</GroupTitle>
          <dl className="divide-y divide-white/[0.06]">
            {Object.entries(data.instalacion.titularidad).map(([name, owner]) => (
              <div key={name} className="flex items-center justify-between gap-3 py-1.5 text-[12px]">
                <dt className="text-white/75">
                  {({ supabase: "Supabase", vercel: "Vercel", dominio: "Dominio", datos: "Datos", codigo: "Código" } as Record<string, string>)[name] ?? name}
                </dt>
                <dd><Badge>{String(owner)}</Badge></dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      <button
        type="button"
        className={`${secondary} max-sm:w-full`}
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
        <div className="space-y-1.5 border-t border-white/10 pt-3">
          <GroupTitle>Historial de versiones</GroupTitle>
          <ul className="cari-scroll-ghost max-h-48 divide-y divide-white/[0.06] overflow-y-auto pr-2 text-[12px]">
            {data.versiones.map((v) => (
              <li key={v.id} className="flex flex-wrap items-baseline justify-between gap-x-3 py-1.5">
                <span className="text-white/85">
                  {v.version_app}{v.commit_git ? ` · ${v.commit_git.slice(0, 7)}` : ""}
                  <span className="text-white/55"> · {enumLabel("origen", v.origen)}</span>
                </span>
                <span className="text-[11px] tabular-nums text-white/50">{date(v.created_at)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Section>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden pt-3 text-white">
      <div className="flex shrink-0 items-center justify-between gap-3 pb-3 md:pr-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
          {data ? (
            <>
              <Badge tone={!clean || published ? "green" : "orange"}>{!clean || published ? "Publicado" : "Sin publicar"}</Badge>
              <p className={muted}>
                {clean
                  ? published
                    ? `Sitio publicado desde ${date(data.instalacion.publicado_at)}.`
                    : "El sitio todavía no está publicado. Los visitantes no pueden ver la tienda ni hacer pedidos."
                  : "El sitio está publicado. Desde acá podés importar el menú, crear pedidos de prueba y ver la versión instalada."}
              </p>
            </>
          ) : (
            <p className={muted}>No pudimos cargar la instalación.</p>
          )}
        </div>
        <IconButton label="Actualizar" disabled={busy} onClick={() => void run(load)}>
          {busy ? <Spinner /> : <CariIcon name="refresh" size={16} />}
        </IconButton>
      </div>

      {(error || message) && (
        <div className="cari-scroll-ghost mb-3 max-h-48 shrink-0 overflow-y-auto pr-2 md:pr-3">
          {error && (
            <Notice tone="error" role="alert">
              <p>{error}</p>
              {details.length > 0 && (
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  {details.map((d, i) => <li key={i}>{d}</li>)}
                </ul>
              )}
            </Notice>
          )}
          {message && <Notice tone="success" role="status">{message}</Notice>}
        </div>
      )}

      {data && (
        <div className={panelScroll}>
          {clean ? (
            <div className="grid items-start gap-3 lg:grid-cols-2">
              <div className="min-w-0 space-y-3">
                {configSection}
                {logoSection}
                {paymentsSection}
                {importSection}
              </div>
              <div className="min-w-0 space-y-3">
                {publishSection}
                <InstalacionSaludCard supabase={supabase} />
                {testSection}
                {versionSection}
              </div>
            </div>
          ) : (
            <div className="grid items-start gap-3 lg:grid-cols-2">
              <div className="min-w-0 space-y-3">
                {logoSection}
                {importSection}
                {testSection}
              </div>
              <div className="min-w-0 space-y-3">
                <InstalacionSaludCard supabase={supabase} />
                {versionSection}
              </div>
            </div>
          )}
        </div>
      )}
      <ConfirmDialog request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}
