import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import {
  computePaymentAmount,
  extractCopyFields,
  formatCopyAll,
  METODO_PAGO_TIPO_LABELS,
  type MetodoPagoPublic,
} from "../../lib/metodosPago";
import type { PedidoEstado } from "../../lib/orders";
import { readPaymentDraft, savePaymentDraft } from "../../lib/orderPersistence";
import { CariIcon } from "../ui/CariIcon";

export type LegacyPagoInfo = {
  titular: string;
  pago_movil: string;
  banco: string;
  instrucciones: string;
};

export type UsdtRateInfo = {
  tasa: number;
  fecha: string;
  fuente: string;
};

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback for non-secure / older mobile browsers
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const execCopy = (document as unknown as { execCommand?: (cmd: string) => boolean }).execCommand;
    const ok = typeof execCopy === "function" ? execCopy.call(document, "copy") : false;
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function CopyButton({
  value,
  label,
  copied,
  onCopy,
}: {
  value: string;
  label: string;
  copied: boolean;
  onCopy: (val: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onCopy(value)}
      aria-label={`Copiar ${label}`}
      className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 border px-3 text-[12px] font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:min-h-9 ${
        copied
          ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-200"
          : "border-white/15 bg-white/[0.04] text-white/80 hover:border-[var(--color-orange)]/60 hover:text-white"
      }`}
    >
      <CariIcon name={copied ? "check" : "copy"} size={13} />
      {copied ? "Copiado" : "Copiar"}
    </button>
  );
}

export function PaymentSection({
  codigo,
  estado,
  totalUsd,
  totalBs,
  tasaBcv,
  usdt,
  metodos,
  savedMetodoId,
  legacyPago,
  hasComprobante,
  fileId,
  referencia,
  onReferenciaChange,
  uploading,
  uploadMsg,
  onUpload,
}: {
  codigo: string;
  estado: PedidoEstado;
  totalUsd: number;
  totalBs: number | null;
  tasaBcv: number | null;
  usdt: UsdtRateInfo | null;
  metodos: MetodoPagoPublic[];
  savedMetodoId: string | null;
  legacyPago: LegacyPagoInfo | null;
  hasComprobante: boolean;
  fileId: string;
  referencia: string;
  onReferenciaChange: (val: string) => void;
  uploading: boolean;
  uploadMsg: string;
  onUpload: (e: SyntheticEvent<HTMLFormElement>, metodoPagoId: string | null) => void;
}) {
  const [selectedId, setSelectedId] = useState<string>(() => {
    if (savedMetodoId && metodos.some((m) => m.id === savedMetodoId)) return savedMetodoId;
    return metodos[0]?.id ?? "";
  });
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const hydratedDraftRef = useRef(false);

  useEffect(() => {
    if (metodos.length === 0) return;
    if (!hydratedDraftRef.current) {
      hydratedDraftRef.current = true;
      const draft = readPaymentDraft(codigo);
      if (draft?.metodoPagoId && metodos.some((m) => m.id === draft.metodoPagoId)) {
        setSelectedId(draft.metodoPagoId);
        return;
      }
    }
    if (selectedId && metodos.some((m) => m.id === selectedId)) return;
    if (savedMetodoId && metodos.some((m) => m.id === savedMetodoId)) {
      setSelectedId(savedMetodoId);
    } else {
      setSelectedId(metodos[0].id);
    }
  }, [codigo, metodos, savedMetodoId, selectedId]);

  function selectMetodo(id: string) {
    setSelectedId(id);
    savePaymentDraft(codigo, { metodoPagoId: id });
  }

  const selected = metodos.find((m) => m.id === selectedId) ?? metodos[0] ?? null;

  async function handleCopy(key: string, value: string) {
    const ok = await copyText(value);
    if (!ok) return;
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 2000);
  }

  const computed = selected
    ? computePaymentAmount({
        moneda: selected.moneda,
        totalUsd,
        totalBs,
        tasaBcv,
        tasaUsdt: usdt?.tasa ?? null,
      })
    : null;

  const copyFields = selected ? extractCopyFields(selected) : [];

  return (
    <section
      aria-label="Datos de pago"
      className="border border-white/[0.08] bg-[var(--color-bg-elevated)] px-4 py-5 sm:px-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-lg uppercase text-white">Datos de pago</h2>
        {metodos.length > 1 && (
          <span className="text-[11px] uppercase tracking-[0.14em] text-white/40">
            Elegí cómo pagar
          </span>
        )}
      </div>

      {selected && computed ? (
        <div className="mt-4 space-y-4">
          {/* Payment method selector */}
          {metodos.length > 1 && (
            <div
              role="tablist"
              aria-label="Métodos de pago disponibles"
              className="grid grid-cols-1 gap-2 sm:grid-cols-2"
            >
              {metodos.map((m) => {
                const active = m.id === selected.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => selectMetodo(m.id)}
                    className={`flex min-h-11 items-center justify-between gap-2 border px-3 py-2 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] ${
                      active
                        ? "border-[var(--color-orange)] bg-[var(--color-orange)]/12 text-white"
                        : "border-white/10 bg-black/30 text-white/65 hover:border-white/25 hover:text-white"
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-semibold leading-tight">
                        {m.nombre}
                      </span>
                      <span className="block text-[10px] uppercase tracking-wider text-white/40">
                        {METODO_PAGO_TIPO_LABELS[m.tipo]}
                      </span>
                    </span>
                    <span
                      className={`shrink-0 border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                        m.moneda === "USDT"
                          ? "border-[var(--color-orange)]/50 bg-[var(--color-orange)]/15 text-[var(--color-orange)]"
                          : m.moneda === "VES"
                            ? "border-sky-400/40 bg-sky-500/10 text-sky-200"
                            : "border-emerald-400/40 bg-emerald-500/10 text-emerald-200"
                      }`}
                    >
                      {m.moneda === "VES" ? "Bs" : m.moneda}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Amount card with 1-tap copy */}
          <div className="border border-white/10 bg-black/40 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] uppercase tracking-[0.14em] text-white/40">
                  Monto exacto a transferir
                </p>
                <p className="mt-1 font-display text-[1.4rem] leading-none tabular-nums text-[var(--color-orange)] sm:text-[1.65rem]">
                  {computed.display}
                </p>
                <p className="mt-1.5 text-[12px] tabular-nums text-white/50">{computed.subtitle}</p>
              </div>
              <CopyButton
                value={computed.copyValue}
                label="monto"
                copied={copiedKey === "monto"}
                onCopy={(v) => void handleCopy("monto", v)}
              />
            </div>

            {computed.savingsUsd != null && (
              <p className="mt-2.5 inline-flex items-center gap-1.5 border border-emerald-400/35 bg-emerald-500/10 px-2.5 py-1 text-[12px] font-medium text-emerald-200">
                <CariIcon name="check" size={13} />
                Ahorrás ${computed.savingsUsd.toFixed(2)} pagando en USDT (conversión a tasa USDT)
              </p>
            )}
          </div>

          {/* Field-by-field copy rows */}
          {copyFields.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] uppercase tracking-[0.14em] text-white/65">
                Copiá cada dato para tu banco o wallet
              </p>
              <ul className="divide-y divide-white/[0.08] border border-white/10 bg-black/25">
                {copyFields.map((field) => (
                  <li
                    key={field.key}
                    className="flex items-center justify-between gap-3 px-3 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="block text-[11px] text-white/65">{field.label}</span>
                      <span className="mt-0.5 block break-all font-mono text-[14px] font-medium text-white">
                        {field.display}
                      </span>
                    </div>
                    <CopyButton
                      value={field.copyValue}
                      label={field.label}
                      copied={copiedKey === field.key}
                      onCopy={(v) => void handleCopy(field.key, v)}
                    />
                  </li>
                ))}
              </ul>

              <button
                type="button"
                onClick={() => void handleCopy("all", formatCopyAll(selected, computed.display))}
                className="flex min-h-11 w-full items-center justify-center gap-2 border border-white/15 bg-white/[0.04] px-3 text-[12px] font-medium text-white/85 transition hover:border-white/35 hover:text-white"
              >
                <CariIcon name={copiedKey === "all" ? "check" : "copy"} size={14} />
                {copiedKey === "all" ? "Todos los datos copiados" : "Copiar todos los datos"}
              </button>
            </div>
          )}

          {selected.instrucciones && (
            <p className="border-l-2 border-[var(--color-orange)]/70 bg-white/[0.03] px-3 py-2 text-[13px] leading-relaxed text-white/70">
              {selected.instrucciones}
            </p>
          )}
        </div>
      ) : legacyPago ? (
        <dl className="mt-4 divide-y divide-white/[0.08] border border-white/10 bg-black/25 text-[14px]">
          <div className="flex items-center justify-between gap-3 px-3 py-2.5">
            <div className="min-w-0">
              <dt className="text-[11px] text-white/45">Titular</dt>
              <dd className="mt-0.5 text-white">{legacyPago.titular}</dd>
            </div>
            <CopyButton
              value={legacyPago.titular}
              label="titular"
              copied={copiedKey === "legacy_titular"}
              onCopy={(v) => void handleCopy("legacy_titular", v)}
            />
          </div>
          {legacyPago.pago_movil && (
            <div className="flex items-center justify-between gap-3 px-3 py-2.5">
              <div className="min-w-0">
                <dt className="text-[11px] text-white/45">Pago Móvil</dt>
                <dd className="mt-0.5 break-all font-medium text-[var(--color-orange)]">
                  {legacyPago.pago_movil}
                </dd>
              </div>
              <CopyButton
                value={legacyPago.pago_movil}
                label="Pago Móvil"
                copied={copiedKey === "legacy_pm"}
                onCopy={(v) => void handleCopy("legacy_pm", v)}
              />
            </div>
          )}
          {legacyPago.banco && (
            <div className="flex items-center justify-between gap-3 px-3 py-2.5">
              <div className="min-w-0">
                <dt className="text-[11px] text-white/45">Banco / transferencia</dt>
                <dd className="mt-0.5 break-all text-white/80">{legacyPago.banco}</dd>
              </div>
              <CopyButton
                value={legacyPago.banco}
                label="banco"
                copied={copiedKey === "legacy_banco"}
                onCopy={(v) => void handleCopy("legacy_banco", v)}
              />
            </div>
          )}
          {legacyPago.instrucciones && (
            <p className="px-3 py-2.5 text-[13px] leading-relaxed text-white/55">
              {legacyPago.instrucciones}
            </p>
          )}
        </dl>
      ) : null}

      {estado === "pago_en_revision" && hasComprobante ? (
        <p className="mt-5 border-t border-white/[0.08] pt-5 text-[13px] leading-relaxed text-white/55">
          Ya recibimos tu comprobante. El local lo está revisando — no hace falta volver a subir.
        </p>
      ) : null}

      {estado === "esperando_pago" ? (
        <form
          className="mt-5 space-y-3 border-t border-white/[0.08] pt-5"
          onSubmit={(e) => onUpload(e, selected?.id ?? null)}
        >
          <label className="block">
            <span className="text-[12px] text-white/45">Referencia (opcional)</span>
            <input
              value={referencia}
              onChange={(e) => onReferenciaChange(e.target.value)}
              className="mt-1.5 w-full border border-white/10 bg-black/40 px-3.5 py-3 text-base text-white placeholder:text-white/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:text-[15px]"
              placeholder="Nº de referencia o ID de transacción"
            />
          </label>
          <label className="block">
            <span className="text-[12px] text-white/45">Comprobante (jpg, png, pdf · máx 5MB)</span>
            <input
              id={fileId}
              name="file"
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              className="mt-1.5 block w-full text-[13px] text-white/70 file:mr-3 file:border-0 file:bg-white/10 file:px-3 file:py-2 file:text-[13px] file:text-white"
            />
          </label>
          <button
            type="submit"
            disabled={uploading}
            className="flex min-h-11 w-full items-center justify-center rounded-[var(--radius-cta)] bg-[var(--color-orange)] text-[14px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)] disabled:opacity-60"
          >
            {uploading
              ? "Subiendo…"
              : selected
                ? `Subir comprobante (${selected.nombre})`
                : "Subir comprobante"}
          </button>
          {uploadMsg && (
            <p
              className={`text-[13px] ${
                uploadMsg.toLowerCase().includes("enviado")
                  ? "text-emerald-300/90"
                  : "text-amber-200/90"
              }`}
              role="status"
            >
              {uploadMsg}
            </p>
          )}
        </form>
      ) : null}
    </section>
  );
}
