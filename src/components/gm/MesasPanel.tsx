import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../lib/supabase/client";
import { mesaPublicUrl, type MesaRow } from "../../lib/mesas";
import { useModalLock } from "../../lib/useModalLock";
import { Badge, Card, Icon, IconButton, MobileSplitView, Spinner, Toggle } from "./ui";
import { MenuSelect } from "./MenuSelect";
import { ConfirmDialog, type ConfirmRequest } from "./ConfirmDialog";
import { CariIcon } from "../ui/CariIcon";
import { SkeletonBlock } from "../ui/Skeletons";

const compactField =
  "h-11 w-full border border-white/15 bg-black/40 px-2.5 text-base text-white placeholder:text-white/45 focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:h-9 sm:text-[13px]";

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
  const [qrFor, setQrFor] = useState<MesaRow | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);
  const qrDialogRef = useRef<HTMLDivElement | null>(null);

  useModalLock({
    open: Boolean(qrFor),
    containerRef: qrDialogRef,
    onClose: () => setQrFor(null),
  });

  const getToken = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  }, [supabase]);

  const load = useCallback(async () => {
    try {
      const token = await getToken();
      if (!token) {
        setError("Sesión expirada. Recargá la página.");
        return;
      }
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
    } catch {
      setError("Error de red al cargar las mesas");
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    void load();
  }, [load]);

  async function createMesa(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    const num = Number.parseInt(numero, 10);
    if (!Number.isFinite(num) || num < 1) {
      setError("Indicá un número de mesa válido (1 o mayor).");
      return;
    }
    setBusy(true);
    setError(null);
    setFlash(null);
    try {
      const token = await getToken();
      if (!token) {
        setError("Sesión expirada");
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
      if (!res.ok || !json?.ok) {
        setError(json?.error || "No pudimos crear la mesa");
        return;
      }
      setNumero("");
      setEtiqueta("");
      setFlash(`Mesa ${num} creada`);
      await load();
    } catch {
      setError("Error de red al crear la mesa");
    } finally {
      setBusy(false);
    }
  }

  async function toggleActiva(mesa: MesaRow) {
    setBusy(true);
    setError(null);
    try {
      const token = await getToken();
      if (!token) {
        setError("Sesión expirada");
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
      if (!res.ok || !json?.ok) {
        setError(json?.error || "No pudimos actualizar la mesa");
        return;
      }
      await load();
    } catch {
      setError("Error de red al actualizar la mesa");
    } finally {
      setBusy(false);
    }
  }

  async function showQr(mesa: MesaRow) {
    if (!mesa.qr_token) {
      setError("Esta mesa aún no tiene token QR. Aplicá la migración y recargá.");
      return;
    }
    setQrFor(mesa);
    setQrDataUrl(null);
    try {
      const QRCode = (await import("qrcode")).default;
      const url = mesaPublicUrl(window.location.origin, mesa.qr_token);
      const dataUrl = await QRCode.toDataURL(url, {
        width: 360,
        margin: 2,
        color: { dark: "#111111", light: "#ffffff" },
      });
      setQrDataUrl(dataUrl);
    } catch {
      setError("No pudimos generar el QR");
      setQrFor(null);
    }
  }

  function printQr() {
    if (!qrFor || !qrDataUrl) return;
    const w = window.open("", "_blank", "noopener,noreferrer,width=420,height=560");
    if (!w) return;
    const doc = w.document;
    doc.title = `QR Mesa ${qrFor.numero}`;
    const style = doc.createElement("style");
    style.textContent =
      "body{font-family:system-ui,sans-serif;text-align:center;padding:24px;color:#111}img{width:280px;height:280px}h1{font-size:22px;margin:0 0 8px}p{font-size:13px;color:#555;word-break:break-all}";
    doc.head.appendChild(style);
    const h1 = doc.createElement("h1");
    h1.textContent = `Mesa ${qrFor.numero}${qrFor.etiqueta ? ` · ${qrFor.etiqueta}` : ""}`;
    const img = doc.createElement("img");
    img.src = qrDataUrl;
    img.alt = `QR mesa ${qrFor.numero}`;
    const p = doc.createElement("p");
    p.textContent = mesaPublicUrl(window.location.origin, qrFor.qr_token || "");
    doc.body.replaceChildren(h1, img, p);
    doc.close();
    const triggerPrint = () => {
      w.print();
    };
    if (img.complete) triggerPrint();
    else img.onload = triggerPrint;
  }

  function askRemoveMesa(mesa: MesaRow) {
    setConfirmReq({
      title: "Eliminar mesa",
      message: `¿Eliminar Mesa ${mesa.numero}? Los pedidos anteriores conservan su etiqueta.`,
      confirmLabel: "Eliminar",
      danger: true,
      onConfirm: () => removeMesa(mesa),
    });
  }

  async function removeMesa(mesa: MesaRow) {
    setBusy(true);
    setError(null);
    try {
      const token = await getToken();
      if (!token) {
        setError("Sesión expirada");
        throw new Error("confirm-failed");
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
      if (!res.ok || !json?.ok) {
        setError(json?.error || "No pudimos eliminar la mesa");
        throw new Error("confirm-failed");
      }
      setFlash(`Mesa ${mesa.numero} eliminada`);
      await load();
    } catch (err) {
      if (err instanceof Error && err.message === "confirm-failed") throw err;
      setError("Error de red al eliminar la mesa");
      throw new Error("confirm-failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
    <MobileSplitView
      listLabel="Mesas"
      formLabel="+ Nueva mesa"
      count={mesas.length}
      form={
        <div className="lg:cari-scroll-ghost lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:pr-1">
          <Card className="p-3.5">
            <h2 className="font-display text-[13px] uppercase tracking-tight text-white">Nueva mesa</h2>
            <p className="mt-1 text-[11px] leading-snug text-white/60">
              Las mesas activas aparecen en <code className="text-white/80">/salon</code> y en el selector del POS.
            </p>

            <form onSubmit={(e) => void createMesa(e)} className="mt-3 grid grid-cols-2 gap-2">
              <label className="block">
                <span className="mb-1 block text-[11px] uppercase tracking-wider text-white/65">Número</span>
                <input
                  type="number"
                  min={1}
                  max={999}
                  required
                  value={numero}
                  onChange={(e) => setNumero(e.target.value)}
                  placeholder="6"
                  className={compactField}
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] uppercase tracking-wider text-white/65">Capacidad</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={capacidad}
                  onChange={(e) => setCapacidad(e.target.value)}
                  className={compactField}
                />
              </label>
              <label className="col-span-2 block">
                <span className="mb-1 block text-[11px] uppercase tracking-wider text-white/65">Etiqueta</span>
                <input
                  type="text"
                  maxLength={40}
                  value={etiqueta}
                  onChange={(e) => setEtiqueta(e.target.value)}
                  placeholder="Ventana"
                  className={compactField}
                />
              </label>
              <label className="col-span-2 block">
                <span className="mb-1 block text-[11px] uppercase tracking-wider text-white/65">Zona</span>
                <MenuSelect
                  label="Zona"
                  value={zona}
                  onChange={setZona}
                  options={[...new Set(["salon", ...mesas.map((m) => m.zona || "salon")])].map((z) => ({
                    value: z,
                    label: z,
                  }))}
                />
              </label>

              {error && (
                <p
                  className="col-span-2 border border-red-400/40 bg-red-500/10 px-3 py-2 text-[12px] text-red-200"
                  role="alert"
                >
                  {error}
                </p>
              )}
              {flash && !error && (
                <p
                  className="col-span-2 border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-[12px] text-emerald-200"
                  role="status"
                >
                  {flash}
                </p>
              )}

              <button
                type="submit"
                disabled={busy}
                className="col-span-2 inline-flex min-h-11 items-center justify-center gap-2 bg-[var(--color-orange)] px-4 text-[13px] font-semibold text-black transition hover:bg-[var(--color-orange-soft)] disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:min-h-9"
              >
                {busy ? <Spinner /> : <CariIcon name="plus" size={15} />}
                Agregar mesa
              </button>
            </form>
          </Card>
        </div>
      }
      list={
        <div className="flex min-w-0 flex-col lg:min-h-0 lg:overflow-hidden">
          <div className="mb-1.5 flex shrink-0 items-baseline justify-between gap-3">
            <h2 className="font-display text-[13px] uppercase tracking-tight text-white">
              Mesas
              {loading && <Spinner className="ml-2 align-middle" />}
            </h2>
            <span className="text-[10.5px] uppercase tracking-[0.14em] text-white/55">
              {mesas.length} {mesas.length === 1 ? "mesa" : "mesas"}
            </span>
          </div>

          {loading ? (
            <div className="space-y-2" role="status" aria-label="Cargando mesas">
              {Array.from({ length: 5 }).map((_, i) => (
                <SkeletonBlock key={i} className="h-14 w-full" />
              ))}
            </div>
          ) : mesas.length === 0 ? (
            <div className="border border-dashed border-white/12 bg-[var(--color-panel)] px-4 py-8 text-center">
              <span className="inline-flex h-10 w-10 items-center justify-center bg-white/[0.06] text-[var(--color-orange)]">
                <CariIcon name="grid" size={18} />
              </span>
              <p className="mt-3 text-[13px] font-semibold text-white">Sin mesas</p>
              <p className="mt-1 text-[12px] text-white/60">Creá la primera en "+ Nueva mesa".</p>
            </div>
          ) : (
            <ul className="space-y-1.5 lg:cari-scroll-ghost lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain lg:pr-2">
            {mesas.map((m) => (
              <li
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-3 border border-white/10 bg-[var(--color-panel)] px-3.5 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-display text-[14px] uppercase tracking-tight text-white">
                      Mesa {m.numero}
                    </span>
                    {m.etiqueta && <span className="truncate text-[12px] text-white/60">{m.etiqueta}</span>}
                    <Badge tone={m.activa ? "green" : "neutral"}>{m.activa ? "Activa" : "Inactiva"}</Badge>
                  </div>
                  <p className="mt-0.5 text-[11px] text-white/45">
                    Zona: {m.zona}
                    {m.capacidad ? ` · ${m.capacidad} personas` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void showQr(m)}
                    className="min-h-9 border border-white/12 px-2.5 text-[11px] font-medium text-white/70 transition hover:border-white/30 hover:text-white"
                  >
                    QR
                  </button>
                  <Toggle
                    checked={m.activa}
                    label={`Mesa ${m.numero} activa`}
                    onChange={() => void toggleActiva(m)}
                  />
                  <IconButton
                    size="sm"
                    label={`Eliminar Mesa ${m.numero}`}
                    variant="danger"
                    onClick={() => askRemoveMesa(m)}
                  >
                    <Icon name="trash" className="h-3.5 w-3.5" />
                  </IconButton>
                </div>
              </li>
            ))}
          </ul>
        )}

          {qrFor && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`QR Mesa ${qrFor.numero}`}
              className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4"
              onClick={() => setQrFor(null)}
            >
              <div
                ref={qrDialogRef}
                className="w-full max-w-sm border border-white/15 bg-[var(--color-panel)] p-4"
                onClick={(e) => e.stopPropagation()}
              >
                <p className="font-display text-[15px] uppercase tracking-tight text-white">
                  Mesa {qrFor.numero}
                  {qrFor.etiqueta ? ` · ${qrFor.etiqueta}` : ""}
                </p>
                <p className="mt-1 text-[12px] text-white/55">
                  El cliente escanea para pedir; el mesero logueado abre la cuenta en /salon.
                </p>
                <div className="mt-4 flex justify-center bg-white p-3">
                  {qrDataUrl ? (
                    <img src={qrDataUrl} alt={`QR mesa ${qrFor.numero}`} className="h-56 w-56" />
                  ) : (
                    <Spinner />
                  )}
                </div>
                {qrFor.qr_token && (
                  <p className="mt-3 break-all text-[11px] text-white/45">
                    {mesaPublicUrl(
                      typeof window !== "undefined" ? window.location.origin : "",
                      qrFor.qr_token,
                    )}
                  </p>
                )}
                <div className="mt-4 flex gap-2">
                  <button
                    type="button"
                    disabled={!qrDataUrl}
                    onClick={printQr}
                    className="flex min-h-10 flex-1 items-center justify-center bg-[var(--color-orange)] text-[13px] font-semibold text-black disabled:opacity-40"
                  >
                    Imprimir
                  </button>
                  <button
                    type="button"
                    onClick={() => setQrFor(null)}
                    className="flex min-h-10 flex-1 items-center justify-center border border-white/15 text-[13px] text-white/70"
                  >
                    Cerrar
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      }
    />
    <ConfirmDialog request={confirmReq} onClose={() => setConfirmReq(null)} />
    </>
  );
}
