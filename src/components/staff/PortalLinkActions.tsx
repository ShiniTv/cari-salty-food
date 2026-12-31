import { useState } from "react";
import { createBrowserClient } from "../../lib/supabase/client";
import { getStaffPortalUrl, whatsappPhone } from "../../lib/portalLinksClient";
import { Spinner } from "../gm/ui";
import { CariIcon } from "../ui/CariIcon";

const focus =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]";
const base = `inline-flex min-h-10 flex-auto items-center justify-center gap-1.5 rounded-none border px-2.5 text-[12px] font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${focus}`;
const button = `${base} border-white/12 bg-white/[0.03] text-white/75 hover:border-white/30 hover:text-white`;
const ready = `${base} border-[var(--color-orange)]/60 bg-[var(--color-orange)]/15 text-white hover:bg-[var(--color-orange)]/25`;
const COPIED = "Enlace seguro copiado";

export function PortalLinkActions({
  codigo,
  telefono,
}: {
  codigo: string;
  telefono?: string | null;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [action, setAction] = useState<"copy" | "whatsapp">("copy");
  const [reveal, setReveal] = useState(false);

  async function copy() {
    setBusy(true);
    setAction("copy");
    setMessage("");
    try {
      const secure = url ?? (await getStaffPortalUrl(createBrowserClient(), codigo));
      setUrl(secure);
      try {
        await navigator.clipboard.writeText(secure);
        setMessage(COPIED);
      } catch {
        setReveal(true);
        setMessage("Copiá el enlace del campo de texto");
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "No se pudo obtener el enlace seguro");
    } finally {
      setBusy(false);
    }
  }

  async function prepareWhatsApp() {
    setBusy(true);
    setAction("whatsapp");
    setMessage("");
    try {
      setUrl(await getStaffPortalUrl(createBrowserClient(), codigo));
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "No se pudo obtener el enlace seguro");
    } finally {
      setBusy(false);
    }
  }

  const phone = whatsappPhone(telefono);
  const copying = busy && action === "copy";
  const preparing = busy && action === "whatsapp";
  const copied = message === COPIED;

  return (
    <div className="mt-3 space-y-1.5" onClick={(e) => e.stopPropagation()}>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Enlace de seguimiento">
        <button
          type="button"
          className={button}
          disabled={busy}
          aria-label={copying ? "Obteniendo enlace…" : "Copiar enlace seguro"}
          title="Copiar enlace seguro"
          onClick={() => void copy()}
        >
          {copying ? <Spinner /> : <CariIcon name={copied ? "check" : "copy"} size={14} className="shrink-0" />}
          {copying ? "Obteniendo…" : "Copiar enlace"}
        </button>
        {phone &&
          (url ? (
            <a
              className={ready}
              href={`https://wa.me/${phone}?text=${encodeURIComponent(`Seguimiento de tu pedido ${codigo}: ${url}`)}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Enviar enlace por WhatsApp"
              title="Enviar enlace por WhatsApp"
            >
              <CariIcon name="chat" size={14} className="shrink-0" />
              Enviar por WhatsApp
            </a>
          ) : (
            <button
              type="button"
              className={button}
              disabled={busy}
              aria-label={preparing ? "Obteniendo enlace…" : "Preparar enlace para WhatsApp"}
              title="Preparar enlace para WhatsApp"
              onClick={() => void prepareWhatsApp()}
            >
              {preparing ? <Spinner /> : <CariIcon name="chat" size={14} className="shrink-0" />}
              {preparing ? "Obteniendo…" : "Enlace por WhatsApp"}
            </button>
          ))}
      </div>
      {(message || url) && (
        <div className="flex items-center justify-between gap-2">
          <p role="status" className={`min-w-0 text-[12px] leading-snug ${copied ? "text-emerald-300" : "text-white/65"}`}>
            {message || (phone ? "Listo. Tocá «Enviar por WhatsApp»." : "Enlace seguro listo")}
          </p>
          {url && (
            <button
              type="button"
              aria-expanded={reveal}
              onClick={() => setReveal((v) => !v)}
              className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 text-[12px] text-white/60 transition hover:text-white sm:min-h-7 ${focus}`}
            >
              <CariIcon name={reveal ? "eyeOff" : "eye"} size={14} />
              {reveal ? "Ocultar" : "Ver enlace"}
            </button>
          )}
        </div>
      )}
      {url && reveal && (
        <input
          type="text"
          readOnly
          value={url}
          aria-label={`Enlace seguro del pedido ${codigo}`}
          onFocus={(e) => e.currentTarget.select()}
          className={`h-10 w-full rounded-none border border-white/15 bg-black/40 px-2.5 text-base text-white/80 sm:h-8 sm:text-[12px] ${focus}`}
        />
      )}
    </div>
  );
}
