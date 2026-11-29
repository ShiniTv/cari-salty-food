import { useCallback, useEffect, useRef, useState, type PointerEvent, type WheelEvent } from "react";
import { formatPrice } from "../../data/menu";
import { formatVes } from "../../lib/money";
import { labelMetodoPago } from "../../lib/pos";
import { CariIcon } from "../ui/CariIcon";

export type ProofModalData = {
  url: string;
  path?: string | null;
  codigo: string;
  cliente?: string | null;
  totalUsd?: number | null;
  totalBs?: number | null;
  usdtAmount?: number | null;
  referencia?: string | null;
  metodoPago?: string | null;
  cuentaNombre?: string | null;
};

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const ZOOM_STEP = 0.5;

function clampZoom(z: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(z * 100) / 100));
}

function isPdfProof(path: string | null | undefined, url: string): boolean {
  const cleanPath = (path || "").split("?")[0].toLowerCase();
  if (cleanPath.endsWith(".pdf")) return true;
  const cleanUrl = url.split("?")[0].toLowerCase();
  return cleanUrl.endsWith(".pdf");
}

/**
 * In-app payment proof viewer for GM and POS. Keeps the order amount, reference, and
 * payment method visible right above the receipt while allowing zoom, pan, and rotation.
 */
export function ProofModal({
  proof,
  onClose,
}: {
  proof: ProofModalData | null;
  onClose: () => void;
}) {
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [imgError, setImgError] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  const resetView = useCallback(() => {
    setZoom(1);
    setRotation(0);
    setOffset({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    if (!proof) return;
    resetView();
    setImgError(false);
  }, [proof, resetView]);

  const applyZoom = useCallback((next: number) => {
    const clamped = clampZoom(next);
    setZoom(clamped);
    if (clamped <= 1) setOffset({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    if (!proof) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        applyZoom(zoom + ZOOM_STEP);
      } else if (e.key === "-") {
        e.preventDefault();
        applyZoom(zoom - ZOOM_STEP);
      } else if (e.key === "0") {
        e.preventDefault();
        resetView();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [proof, onClose, applyZoom, zoom, resetView]);

  if (!proof) return null;

  const pdf = isPdfProof(proof.path, proof.url);
  const metodoLabel = labelMetodoPago(proof.metodoPago);

  function onWheel(e: WheelEvent<HTMLDivElement>) {
    if (pdf) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.35 : -0.35;
    applyZoom(zoom + delta);
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (pdf || zoom <= 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (!dragging || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setOffset({ x: dragStartRef.current.ox + dx, y: dragStartRef.current.oy + dy });
  }

  function onPointerUp(e: PointerEvent<HTMLDivElement>) {
    if (!dragging) return;
    setDragging(false);
    dragStartRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  }

  function toggleQuickZoom() {
    if (pdf) return;
    if (zoom > 1.1) {
      applyZoom(1);
    } else {
      applyZoom(2.25);
    }
  }

  const toolBtn =
    "inline-flex h-9 min-w-9 items-center justify-center border border-white/15 bg-black/50 px-2.5 text-[12px] font-medium text-white/80 transition hover:border-white/35 hover:text-white disabled:opacity-35";

  return (
    <div
      className="fixed inset-0 z-[90] flex flex-col bg-black/88 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Comprobante de pago del pedido ${proof.codigo}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* Top context & controls bar */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#0d0d0d]/95 px-3 pt-[max(0.625rem,env(safe-area-inset-top))] pb-2.5 sm:px-4">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-display text-[15px] uppercase tracking-wide text-white">
            {proof.codigo}
          </span>
          {proof.cliente && (
            <span className="truncate text-[13px] text-white/60">{proof.cliente}</span>
          )}
          {proof.totalUsd != null && (
            <span className="border border-[var(--color-orange)]/40 bg-[var(--color-orange)]/12 px-2 py-0.5 text-[12px] font-semibold tabular-nums text-[var(--color-orange)]">
              {formatPrice(proof.totalUsd)}
              {proof.totalBs != null ? ` · Bs ${formatVes(proof.totalBs)}` : ""}
            </span>
          )}
          {proof.usdtAmount != null && proof.usdtAmount > 0 && (
            <span className="border border-emerald-400/40 bg-emerald-500/12 px-2 py-0.5 text-[12px] font-semibold tabular-nums text-emerald-300">
              {proof.usdtAmount.toFixed(2)} USDT
            </span>
          )}
          {(proof.cuentaNombre || metodoLabel) && (
            <span className="border border-white/12 bg-white/[0.04] px-2 py-0.5 text-[11px] text-white/75">
              {proof.cuentaNombre || metodoLabel}
            </span>
          )}
          {proof.referencia && (
            <span className="font-mono text-[12px] text-emerald-300">Ref: {proof.referencia}</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!pdf && (
            <>
              <button
                type="button"
                onClick={() => applyZoom(zoom - ZOOM_STEP)}
                disabled={zoom <= MIN_ZOOM}
                className={toolBtn}
                aria-label="Alejar comprobante"
                title="Alejar (-)"
              >
                −
              </button>
              <button
                type="button"
                onClick={resetView}
                className={`${toolBtn} min-w-[3.5rem] tabular-nums`}
                aria-label="Restablecer zoom"
                title="Restablecer (0)"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() => applyZoom(zoom + ZOOM_STEP)}
                disabled={zoom >= MAX_ZOOM}
                className={toolBtn}
                aria-label="Acercar comprobante"
                title="Acercar (+)"
              >
                +
              </button>
              <button
                type="button"
                onClick={() => setRotation((r) => (r + 90) % 360)}
                className={toolBtn}
                aria-label="Rotar 90 grados"
                title="Rotar 90°"
              >
                <CariIcon name="refresh" size={14} />
              </button>
            </>
          )}
          <a
            href={proof.url}
            target="_blank"
            rel="noopener noreferrer"
            className={toolBtn}
            title="Abrir en nueva pestaña"
          >
            Abrir aparte
          </a>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center border border-white/15 bg-white/[0.06] text-white transition hover:border-[var(--color-orange)] hover:text-[var(--color-orange)]"
            aria-label="Cerrar comprobante"
            title="Cerrar (Esc)"
          >
            <CariIcon name="x" size={16} />
          </button>
        </div>
      </header>

      {/* Canvas */}
      <div
        className={`relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3 sm:p-6 ${
          !pdf ? "touch-none" : ""
        } ${
          !pdf && zoom > 1 ? (dragging ? "cursor-grabbing" : "cursor-grab") : ""
        }`}
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={toggleQuickZoom}
        onClick={(e) => {
          if (e.target === e.currentTarget && zoom <= 1) onClose();
        }}
      >
        {pdf ? (
          <iframe
            src={proof.url}
            title={`Comprobante PDF de ${proof.codigo}`}
            className="h-full w-full max-w-4xl border border-white/15 bg-white"
          />
        ) : imgError ? (
          <div className="max-w-sm border border-white/15 bg-[#121212] p-5 text-center">
            <p className="text-[14px] font-medium text-white">No pudimos previsualizar este archivo</p>
            <p className="mt-1 text-[12px] text-white/50">
              Puede ser un formato que el navegador no renderiza directo.
            </p>
            <a
              href={proof.url}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 inline-flex h-10 items-center justify-center bg-[var(--color-orange)] px-4 text-[13px] font-semibold text-black"
            >
              Abrir comprobante aparte
            </a>
          </div>
        ) : (
          <img
            src={proof.url}
            alt={`Comprobante de pago del pedido ${proof.codigo}`}
            draggable={false}
            onError={() => setImgError(true)}
            className="max-h-full max-w-full select-none object-contain transition-transform duration-150 ease-out"
            style={{
              transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${zoom}) rotate(${rotation}deg)`,
              transitionProperty: dragging ? "none" : "transform",
            }}
          />
        )}
      </div>

      {/* Subtle footer hint */}
      {!pdf && (
        <footer className="shrink-0 border-t border-white/[0.06] bg-[#0d0d0d]/90 px-4 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] text-center text-[11px] text-white/40">
          <span className="sm:hidden">Doble toque o +/− para zoom · Arrastrá para mover</span>
          <span className="hidden sm:inline">
            Doble clic o rueda del mouse para zoom · Arrastrá para mover cuando está ampliado · Esc para cerrar
          </span>
        </footer>
      )}
    </div>
  );
}
