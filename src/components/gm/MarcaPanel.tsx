import { useEffect, useState, type SyntheticEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import {
  BRAND_COLOR_PRESETS,
  DEFAULT_ACCENT_HEX,
  buildBrandCssOverride,
  normalizeHexColor,
  normalizeOrderPrefix,
  resolveBrand,
} from "../../lib/brand";
import { Card, Spinner, inputClass, labelClass } from "./ui";
import { GmMarcaSkeleton } from "../ui/Skeletons";

type Props = {
  supabase: SupabaseClient<Database>;
  mediaImages?: { id: string; public_url: string; alt: string | null }[];
  success: (msg: string) => void;
  error: (msg: string) => void;
};

type BrandDraft = {
  nombre: string;
  razon_social: string;
  rif: string;
  subtitulo: string;
  slogan: string;
  tagline: string;
  logo_url: string;
  color_primario: string;
  prefijo_pedido: string;
  whatsapp: string;
  instagram: string;
  ciudad: string;
  estado: string;
  direccion: string;
  iva_pct: string;
  igtf_pct: string;
  ancho_ticket: "80mm" | "58mm";
  pie_ticket: string;
};

export function MarcaPanel({
  supabase,
  mediaImages = [],
  success,
  error,
  onDirtyChange,
}: Props & { onDirtyChange?: (dirty: boolean) => void }) {
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<BrandDraft | null>(null);
  const [draft, setDraft] = useState<BrandDraft>(() => {
    const b = resolveBrand();
    return {
      nombre: b.nombre,
      razon_social: b.razonSocial,
      rif: b.rif,
      subtitulo: b.subtitulo,
      slogan: b.slogan,
      tagline: b.tagline,
      logo_url: b.logoUrl || "",
      color_primario: b.colorPrimario,
      prefijo_pedido: b.prefijoPedido,
      whatsapp: b.whatsappDisplay,
      instagram: b.instagramHandle,
      ciudad: b.ciudad,
      estado: b.estado,
      direccion: b.direccion,
      iva_pct: String(b.ivaPct),
      igtf_pct: String(b.igtfPct),
      ancho_ticket: b.anchoTicket,
      pie_ticket: b.pieTicket,
    };
  });

  useEffect(() => {
    let alive = true;
    supabase
      .from("site_content")
      .select("section_key, field_key, value_text")
      .eq("section_key", "brand")
      .then(({ data, error: err }) => {
        if (!alive) return;
        if (err) {
          setLoadFailed(true);
          error("No pudimos leer la configuración de marca. Reintentá antes de guardar.");
          setLoading(false);
          return;
        }
        setLoadFailed(false);
        const map: Record<string, string> = {};
        for (const r of data ?? []) {
          if (r.value_text != null) map[`${r.section_key}.${r.field_key}`] = r.value_text;
        }
        const b = resolveBrand(map);
        const next = {
          nombre: b.nombre,
          razon_social: b.razonSocial,
          rif: b.rif,
          subtitulo: b.subtitulo,
          slogan: b.slogan,
          tagline: b.tagline,
          logo_url: b.logoUrl || "",
          color_primario: b.colorPrimario,
          prefijo_pedido: b.prefijoPedido,
          whatsapp: b.whatsappDisplay,
          instagram: b.instagramHandle,
          ciudad: b.ciudad,
          estado: b.estado,
          direccion: b.direccion,
          iva_pct: String(b.ivaPct),
          igtf_pct: String(b.igtfPct),
          ancho_ticket: b.anchoTicket,
          pie_ticket: b.pieTicket,
        };
        setDraft(next);
        setSaved(next);
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [supabase, error]);

  const dirty = Boolean(saved && JSON.stringify(saved) !== JSON.stringify(draft));

  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    if (!dirty) return;
    const onLeave = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [dirty]);

  const set = <K extends keyof BrandDraft>(k: K, v: BrandDraft[K]) =>
    setDraft((d) => ({ ...d, [k]: v }));

  async function save(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    try {
      const color = normalizeHexColor(draft.color_primario, DEFAULT_ACCENT_HEX);
      const prefijo = normalizeOrderPrefix(draft.prefijo_pedido, "CARI");
      const entries: [string, string][] = [
        ["nombre", draft.nombre.trim()],
        ["razon_social", draft.razon_social.trim()],
        ["rif", draft.rif.trim().toUpperCase()],
        ["subtitulo", draft.subtitulo.trim()],
        ["slogan", draft.slogan.trim()],
        ["tagline", draft.tagline.trim()],
        ["logo_url", draft.logo_url.trim()],
        ["color_primario", color],
        ["prefijo_pedido", prefijo],
        ["whatsapp", draft.whatsapp.trim()],
        ["instagram", draft.instagram.trim()],
        ["ciudad", draft.ciudad.trim()],
        ["estado", draft.estado.trim()],
        ["direccion", draft.direccion.trim()],
        ["iva_pct", String(Math.max(0, Math.min(30, Number(draft.iva_pct) || 0)))],
        ["igtf_pct", String(Math.max(0, Math.min(10, Number(draft.igtf_pct) || 0)))],
        ["ancho_ticket", draft.ancho_ticket === "58mm" ? "58mm" : "80mm"],
        ["pie_ticket", draft.pie_ticket.trim()],
      ];

      const now = new Date().toISOString();
      const rows = entries.map(([field_key, value_text]) => ({
        section_key: "brand",
        field_key,
        value_text,
        updated_at: now,
      }));

      const { error: err } = await supabase
        .from("site_content")
        .upsert(rows, { onConflict: "section_key,field_key" });

      if (err) {
        error(`No se pudo guardar la marca: ${err.message}`);
        return;
      }

      // Apply accent color immediately in current window too
      const existingTag = document.getElementById("cari-live-brand-css");
      const css = buildBrandCssOverride(color);
      if (css) {
        const tag = existingTag ?? document.createElement("style");
        tag.id = "cari-live-brand-css";
        tag.textContent = css;
        if (!existingTag) document.head.appendChild(tag);
      } else if (existingTag) {
        existingTag.remove();
      }

      const next = { ...draft, color_primario: color, prefijo_pedido: prefijo };
      setDraft(next);
      setSaved(next);
      success("Identidad de marca guardada en vivo");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <GmMarcaSkeleton />;
  }

  if (loadFailed) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-[14px] text-red-200" role="alert">
          No se pudo cargar la identidad de marca actual. Reintentá para evitar sobrescribirla.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="min-h-10 bg-[var(--color-orange)] px-4 text-[13px] font-bold text-black transition hover:bg-[var(--color-orange-soft)]"
        >
          Recargar
        </button>
      </div>
    );
  }

  const previewHex = normalizeHexColor(draft.color_primario, DEFAULT_ACCENT_HEX);
  const previewPrefix = normalizeOrderPrefix(draft.prefijo_pedido, "CARI");

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
    <div className="cari-scroll-ghost min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1 pb-6">
      <div className="grid gap-4 lg:grid-cols-[1.35fr_0.9fr]">
        <Card className="min-w-0 p-4 sm:p-5">
          <form id="marca-form" onSubmit={save} className="space-y-4">
            <section>
            <div className="mb-4 border-b border-white/10 pb-3">
            <h2 className="font-display text-[15px] uppercase tracking-tight text-white">Identidad</h2>
            <p className="mt-1 text-[12px] text-white/55">
              Nombre, color principal, logo y prefijo de pedidos.
            </p>
          </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className={labelClass}>Nombre del negocio</span>
                <input
                  required
                  maxLength={60}
                  value={draft.nombre}
                  onChange={(e) => set("nombre", e.target.value)}
                  className={`${inputClass} mt-1`}
                />
              </label>
              <label className="block">
                <span className={labelClass}>Subtítulo (footer)</span>
                <input
                  maxLength={60}
                  value={draft.subtitulo}
                  onChange={(e) => set("subtitulo", e.target.value)}
                  placeholder="Ej: burgers & grill"
                  className={`${inputClass} mt-1`}
                />
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className={labelClass}>Slogan</span>
                <input
                  maxLength={120}
                  value={draft.slogan}
                  onChange={(e) => set("slogan", e.target.value)}
                  className={`${inputClass} mt-1`}
                />
              </label>
              <label className="block">
                <span className={labelClass}>Prefijo de pedidos (2–6 letras)</span>
                <input
                  required
                  maxLength={6}
                  value={draft.prefijo_pedido}
                  onChange={(e) => set("prefijo_pedido", e.target.value.toUpperCase())}
                  placeholder="CARI"
                  className={`${inputClass} mt-1 font-mono uppercase`}
                />
              </label>
            </div>

            <label className="block">
              <span className={labelClass}>Tagline SEO / Google</span>
              <input
                maxLength={160}
                value={draft.tagline}
                onChange={(e) => set("tagline", e.target.value)}
                className={`${inputClass} mt-1`}
              />
            </label>

            {/* Accent color */}
            <div className="space-y-2 border-t border-white/10 pt-3">
              <span className={labelClass}>Color principal de marca</span>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="color"
                  aria-label="Selector de color principal"
                  value={previewHex}
                  onChange={(e) => set("color_primario", e.target.value)}
                  className="h-10 w-12 cursor-pointer border border-white/15 bg-transparent p-0.5"
                />
                <input
                  type="text"
                  maxLength={7}
                  value={draft.color_primario}
                  onChange={(e) => set("color_primario", e.target.value)}
                  className={`${inputClass} w-28 font-mono sm:text-[13px]`}
                />
                <div className="flex flex-wrap gap-1.5">
                  {BRAND_COLOR_PRESETS.map((p) => (
                    <button
                      key={p.hex}
                      type="button"
                      title={p.name}
                      onClick={() => set("color_primario", p.hex)}
                      className={`h-8 w-8 border transition ${
                        previewHex === p.hex ? "scale-110 border-white" : "border-white/20 hover:border-white/60"
                      }`}
                      style={{ backgroundColor: p.hex }}
                      aria-label={`Color ${p.name}`}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Logo */}
            <div className="space-y-2 border-t border-white/10 pt-3">
              <label className="block">
                <span className={labelClass}>Logo (URL opcional — vacío usa tipografía)</span>
                <input
                  type="text"
                  value={draft.logo_url}
                  onChange={(e) => set("logo_url", e.target.value)}
                  placeholder="https://... o elegí de Imágenes abajo"
                  className={`${inputClass} mt-1`}
                />
              </label>
              {mediaImages.length > 0 && (
                <div className="cari-scroll-ghost flex items-center gap-1.5 overflow-x-auto pb-1">
                  <button
                    type="button"
                    onClick={() => set("logo_url", "")}
                    className="shrink-0 border border-white/15 bg-white/[0.03] px-2.5 py-1 text-[11px] text-white/60 hover:text-white"
                  >
                    Sin imagen
                  </button>
                  {mediaImages.slice(0, 12).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => set("logo_url", m.public_url)}
                      className={`h-9 w-9 shrink-0 overflow-hidden border ${
                        draft.logo_url === m.public_url ? "border-[var(--color-orange)]" : "border-white/15"
                      }`}
                      title={m.alt || "Usar como logo"}
                    >
                      <img src={m.public_url} alt="" loading="lazy" className="h-full w-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            </section>

            <section>
            <div className="mb-3 border-b border-white/10 pb-2">
              <h2 className="font-display text-[15px] uppercase tracking-tight text-white">Contacto</h2>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className={labelClass}>WhatsApp del local</span>
                <input
                  maxLength={30}
                  value={draft.whatsapp}
                  onChange={(e) => set("whatsapp", e.target.value)}
                  placeholder="0426-0478368"
                  className={`${inputClass} mt-1`}
                />
              </label>
              <label className="block">
                <span className={labelClass}>Instagram</span>
                <input
                  maxLength={60}
                  value={draft.instagram}
                  onChange={(e) => set("instagram", e.target.value)}
                  placeholder="@mi.local"
                  className={`${inputClass} mt-1`}
                />
              </label>
              <label className="block">
                <span className={labelClass}>Ciudad</span>
                <input
                  maxLength={80}
                  value={draft.ciudad}
                  onChange={(e) => set("ciudad", e.target.value)}
                  className={`${inputClass} mt-1`}
                />
              </label>
              <label className="block">
                <span className={labelClass}>Estado / Provincia</span>
                <input
                  maxLength={80}
                  value={draft.estado}
                  onChange={(e) => set("estado", e.target.value)}
                  className={`${inputClass} mt-1`}
                />
              </label>
              <label className="block sm:col-span-2">
                <span className={labelClass}>Dirección física / Domicilio fiscal</span>
                <input
                  maxLength={200}
                  value={draft.direccion}
                  onChange={(e) => set("direccion", e.target.value)}
                  className={`${inputClass} mt-1`}
                />
              </label>
            </div>

            </section>

            <section className="space-y-3">
              <div className="border-b border-white/10 pb-2">
                <h2 className="font-display text-[15px] uppercase tracking-tight text-white">Ticket</h2>
                <p className="mt-0.5 text-[11px] text-white/55">
                  Datos fiscales y ticket térmico (Venezuela)
                </p>
                <p className="mt-0.5 text-[11px] text-white/45">
                  Se imprimen en el encabezado de cada Nota de Entrega, Pre-cuenta y reporte Excel/PDF.
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className={labelClass}>Razón social</span>
                  <input
                    maxLength={100}
                    value={draft.razon_social}
                    onChange={(e) => set("razon_social", e.target.value)}
                    placeholder="Ej: Inversiones Cari, C.A."
                    className={`${inputClass} mt-1`}
                  />
                </label>
                <label className="block">
                  <span className={labelClass}>RIF</span>
                  <input
                    maxLength={20}
                    value={draft.rif}
                    onChange={(e) => set("rif", e.target.value.toUpperCase())}
                    placeholder="Ej: J-12345678-9"
                    className={`${inputClass} mt-1 font-mono uppercase`}
                  />
                </label>
                <label className="block">
                  <span className={labelClass}>Régimen IVA en ticket</span>
                  <select
                    value={draft.iva_pct}
                    onChange={(e) => set("iva_pct", e.target.value)}
                    className={`${inputClass} mt-1`}
                  >
                    <option value="0">Exento (E) — 0%</option>
                    <option value="16">IVA 16% (incluido en PVP)</option>
                  </select>
                </label>
                <label className="block">
                  <span className={labelClass}>IGTF divisas (opcional)</span>
                  <select
                    value={draft.igtf_pct}
                    onChange={(e) => set("igtf_pct", e.target.value)}
                    className={`${inputClass} mt-1`}
                  >
                    <option value="0">No aplica (0%)</option>
                    <option value="3">Contribuyente Especial (3%)</option>
                  </select>
                </label>
                <label className="block">
                  <span className={labelClass}>Ancho de impresora térmica</span>
                  <select
                    value={draft.ancho_ticket}
                    onChange={(e) => set("ancho_ticket", e.target.value as "80mm" | "58mm")}
                    className={`${inputClass} mt-1`}
                  >
                    <option value="80mm">80 mm (estándar restaurante)</option>
                    <option value="58mm">58 mm (portátil / Bluetooth)</option>
                  </select>
                </label>
                <label className="block">
                  <span className={labelClass}>Mensaje al pie del ticket</span>
                  <input
                    maxLength={120}
                    value={draft.pie_ticket}
                    onChange={(e) => set("pie_ticket", e.target.value)}
                    placeholder="¡Gracias por su compra!"
                    className={`${inputClass} mt-1`}
                  />
                </label>
              </div>
            </section>
          </form>
        </Card>

        {/* Live preview */}
        <div className="space-y-3">
          <Card className="p-4">
            <p className="text-[10px] font-semibold uppercase tracking-widest text-white/40">
              Vista previa en vivo
            </p>
            <div className="mt-3 border border-white/10 bg-[#0a0a0a] p-4">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                {draft.logo_url.trim() ? (
                  <img
                    src={draft.logo_url.trim()}
                    alt={draft.nombre}
                    className="h-7 w-auto max-w-[140px] object-contain"
                  />
                ) : (
                  <span
                    className="font-display text-[17px] uppercase tracking-tight"
                    style={{ color: previewHex }}
                  >
                    {draft.nombre || "Tu Local"}
                  </span>
                )}
                <span
                  className="px-2.5 py-1 text-[11px] font-bold text-black"
                  style={{ backgroundColor: previewHex }}
                >
                  Ver menú
                </span>
              </div>

              <div className="mt-4 space-y-2">
                <p className="text-[12px] text-white/60">{draft.slogan || "Tu slogan aquí"}</p>
                <div className="flex items-center justify-between border border-white/10 bg-white/[0.02] px-3 py-2 text-[12px]">
                  <span className="text-white/50">Ejemplo de pedido:</span>
                  <span className="font-mono font-bold" style={{ color: previewHex }}>
                    {previewPrefix}-4821
                  </span>
                </div>
                <p className="text-[11px] text-white/40">
                  {draft.direccion} · {draft.ciudad}, {draft.estado}
                </p>
              </div>
            </div>
          </Card>

          <Card className="p-4 text-[12px] text-white/55">
            <p className="font-semibold text-white">Listo para vender a nuevos clientes</p>
            <p className="mt-1 leading-relaxed">
              Al desplegar este sistema para un nuevo local, solo configurás esta pantalla, sus{" "}
              <strong className="text-white/80">Métodos de pago</strong>,{" "}
              <strong className="text-white/80">Zonas de delivery</strong> y su{" "}
              <strong className="text-white/80">Menú</strong>. Cuando el cliente adquiera su dominio propio,
              se conecta en Vercel en 2 minutos.
            </p>
          </Card>
        </div>
      </div>
    </div>
    <div className="sticky bottom-0 flex shrink-0 items-center justify-between gap-3 border-t border-white/10 bg-[var(--color-bg)]/95 px-1 py-2.5 backdrop-blur">
      <p className="text-[12px] text-white/65">{dirty ? "Hay cambios sin guardar" : "Marca al día"}</p>
      <button
        type="submit"
        form="marca-form"
        disabled={saving || !dirty}
        className="inline-flex h-9 items-center justify-center gap-2 bg-[var(--color-orange)] px-4 text-[13px] font-bold text-black transition hover:bg-[var(--color-orange-soft)] disabled:opacity-45"
      >
        {saving && <Spinner />}
        {saving ? "Guardando…" : "Guardar marca"}
      </button>
    </div>
    </div>
  );
}
