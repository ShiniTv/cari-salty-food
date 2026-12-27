import { useState } from "react";
import { createBrowserClient } from "../../lib/supabase/client";
import { getStaffPortalUrl, whatsappPhone } from "../../lib/portalLinksClient";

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

  async function copy() {
    setBusy(true);
    setMessage("");
    try {
      const secure = url ?? (await getStaffPortalUrl(createBrowserClient(), codigo));
      setUrl(secure);
      try {
        await navigator.clipboard.writeText(secure);
        setMessage("Enlace seguro copiado");
      } catch {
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
  const button =
    "min-h-9 rounded-[var(--radius-chip)] border border-white/15 px-3 text-[12px] text-white/80 transition hover:bg-white/10 hover:text-white disabled:opacity-50";

  return (
    <div className="mt-3 space-y-2" onClick={(e) => e.stopPropagation()}>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={button} disabled={busy} onClick={() => void copy()}>
          {busy ? "Obteniendo enlace…" : "Copiar enlace seguro"}
        </button>
        {phone &&
          (url ? (
            <a
              className={`${button} inline-flex items-center`}
              href={`https://wa.me/${phone}?text=${encodeURIComponent(`Seguimiento de tu pedido ${codigo}: ${url}`)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Enviar enlace por WhatsApp
            </a>
          ) : (
            <button type="button" className={button} disabled={busy} onClick={() => void prepareWhatsApp()}>
              Preparar enlace para WhatsApp
            </button>
          ))}
      </div>
      {url && (
        <input
          type="text"
          readOnly
          value={url}
          aria-label={`Enlace seguro del pedido ${codigo}`}
          onFocus={(e) => e.currentTarget.select()}
          className="w-full border border-white/15 bg-black/40 px-2 py-2 text-[12px] text-white/80"
        />
      )}
      {message && (
        <p role="status" className="text-[12px] text-white/65">
          {message}
        </p>
      )}
    </div>
  );
}
