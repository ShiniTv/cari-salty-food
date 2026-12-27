import { ESTADO_LABELS, type PedidoEstado } from "./orders";
import { labelMetodoPago, TIPO_LABELS } from "./pos";
import { formatVes, toVes } from "./money";
import { defaultOutputBrand, type BrandConfig } from "./brand";

export type PrintableTicketLine = {
  title: string;
  qty: number;
  price?: number;
  notes?: string;
  modificadoresLabels?: string[];
};

/** Ticket notes already include modifiers after server pricing; only add labels that are missing. */
export function printableLineNotes(line: Pick<PrintableTicketLine, "notes" | "modificadoresLabels">): string | undefined {
  const notes = line.notes?.trim() || "";
  const missing = (line.modificadoresLabels ?? []).map((label) => label.trim()).filter((label) => label && !notes.includes(label));
  const parts = [...missing, notes].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

export type PrintableTicketData = {
  /** Live white-label brand & fiscal configuration (RIF, razón social, IVA, 58mm/80mm). */
  brand?: Partial<BrandConfig>;
  /** @deprecated prefer `brand.nombre` */
  businessName?: string;
  codigo: string;
  createdAt: string;
  tipo?: string | null;
  retiroTercero?: boolean | null;
  repartoModo?: string | null;
  mesa?: string | null;
  estado?: string | null;
  cliente?: string | null;
  clienteDocumento?: string | null;
  telefono?: string | null;
  direccion?: string | null;
  referencia?: string | null;
  notas?: string | null;
  lines: PrintableTicketLine[];
  subtotalUsd?: number | null;
  descuentoUsd?: number | null;
  cuponCodigo?: string | null;
  envioUsd?: number | null;
  totalUsd: number;
  totalBs?: number | null;
  tasaBcv?: number | null;
  usdtAmount?: number | null;
  metodoLabel?: string | null;
  metodoPago?: string | null;
  pagoReferencia?: string | null;
};

export type TicketPrintMode = "ticket" | "comanda";

export type FiscalBreakdown = {
  exentoUsd: number;
  baseImponibleUsd: number;
  ivaUsd: number;
  ivaPct: number;
  igtfUsd: number;
  igtfPct: number;
  totalConIgtfUsd: number;
};

const FOREIGN_CURRENCY_METHODS = new Set(["efectivo_usd", "efectivo", "zelle", "binance"]);

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Computes Venezuelan fiscal breakdown assuming menu prices are PVP (tax-inclusive):
 * - When `ivaPct === 0`: full amount is Exento (E).
 * - When `ivaPct > 0` (e.g. 16%): Base Imponible = total / (1 + iva/100), IVA = total - base.
 * - When `igtfPct > 0` (e.g. 3%) and payment is in foreign currency: adds IGTF on top.
 */
export function computeFiscalBreakdown(
  totalUsd: number,
  ivaPct: number,
  igtfPct: number,
  metodoPago?: string | null,
): FiscalBreakdown {
  const safeTotal = Math.max(0, round2(totalUsd));
  const safeIva = ivaPct > 0 ? ivaPct : 0;
  let exentoUsd = 0;
  let baseImponibleUsd = 0;
  let ivaUsd = 0;

  if (safeIva > 0) {
    baseImponibleUsd = round2(safeTotal / (1 + safeIva / 100));
    ivaUsd = round2(safeTotal - baseImponibleUsd);
  } else {
    exentoUsd = safeTotal;
  }

  const appliesIgtf =
    igtfPct > 0 && Boolean(metodoPago && FOREIGN_CURRENCY_METHODS.has(metodoPago));
  const igtfUsd = appliesIgtf ? round2(safeTotal * (igtfPct / 100)) : 0;
  const totalConIgtfUsd = round2(safeTotal + igtfUsd);

  return {
    exentoUsd,
    baseImponibleUsd,
    ivaUsd,
    ivaPct: safeIva,
    igtfUsd,
    igtfPct: appliesIgtf ? igtfPct : 0,
    totalConIgtfUsd,
  };
}

export function escapeHtml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatDateTimeVe(iso: string): { fecha: string; hora: string } {
  try {
    const d = new Date(iso);
    const fecha = new Intl.DateTimeFormat("es-VE", {
      timeZone: "America/Caracas",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(d);
    const hora = new Intl.DateTimeFormat("es-VE", {
      timeZone: "America/Caracas",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(d);
    return { fecha, hora };
  } catch {
    return { fecha: iso, hora: "" };
  }
}

const PAID_ESTADOS = new Set(["pagado", "entregado"]);

/**
 * Generates self-contained 58mm or 80mm Venezuelan-style thermal receipt HTML:
 * - `ticket`: Nota de Entrega / Recibo (when paid) or Pre-cuenta (when pending),
 *   marked `DOCUMENTO NO FISCAL`, with RIF, razón social, domicilio fiscal, aligned
 *   item table, Exento/IVA/IGTF breakdown, dual-currency Bs + Ref. USD + BCV rate + USDT.
 * - `comanda`: Kitchen slip with large bold quantities & item notes, no prices.
 */
export function buildTicketHtml(data: PrintableTicketData, mode: TicketPrintMode = "ticket"): string {
  const brand = { ...defaultOutputBrand(), ...(data.brand ?? {}) };
  const tradeName = data.businessName || brand.nombre;
  const razonSocial = brand.razonSocial || tradeName;
  const is58 = brand.anchoTicket === "58mm";
  const pageSize = is58 ? "58mm" : "80mm";
  const bodyWidth = is58 ? "48mm" : "72mm";
  const baseFontPx = is58 ? "9.5px" : "11px";

  const codigo = escapeHtml(data.codigo);
  const { fecha, hora } = formatDateTimeVe(data.createdAt);
  const tipoLabel = data.retiroTercero
    ? "Retiro por delivery del cliente"
    : data.repartoModo === "externo"
      ? "Motorizado externo"
      : data.tipo
        ? TIPO_LABELS[data.tipo as keyof typeof TIPO_LABELS] ?? data.tipo
        : null;
  const mesaLine = data.mesa ? `Mesa ${data.mesa}` : null;
  const modalidad = [tipoLabel, mesaLine].filter(Boolean).join(" · ");
  const estadoLabel = data.estado
    ? ESTADO_LABELS[data.estado as PedidoEstado] ?? data.estado
    : null;
  const isPaid = Boolean(data.estado && PAID_ESTADOS.has(data.estado));
  const docTitle =
    mode === "comanda"
      ? "COMANDA DE COCINA"
      : isPaid
        ? "NOTA DE ENTREGA / RECIBO"
        : "PRE-CUENTA";

  const metodo = data.metodoLabel || (data.metodoPago ? labelMetodoPago(data.metodoPago) : null);

  // Resolve BCV rate & Bs total
  const effectiveTasa =
    data.tasaBcv && data.tasaBcv > 0
      ? data.tasaBcv
      : data.totalBs && data.totalUsd > 0
        ? Math.round((data.totalBs / data.totalUsd) * 100) / 100
        : null;

  const fiscal = computeFiscalBreakdown(
    data.totalUsd,
    brand.ivaPct,
    brand.igtfPct,
    data.metodoPago,
  );

  const totalBsFinal =
    effectiveTasa != null
      ? toVes(fiscal.totalConIgtfUsd, effectiveTasa)
      : data.totalBs != null && data.totalBs > 0
        ? data.totalBs
        : null;

  const fmtBs = (usdVal: number): string | null =>
    effectiveTasa != null ? `Bs ${formatVes(toVes(usdVal, effectiveTasa))}` : null;

  const taxFlag = brand.ivaPct > 0 ? "(G)" : "(E)";

  const itemsHtml = data.lines
    .map((line) => {
      const title = escapeHtml(line.title);
      const noteText = printableLineNotes(line);
      const notes = noteText ? `<div class="note">  * ${escapeHtml(noteText)}</div>` : "";
      if (mode === "comanda") {
        return `<div class="k-item"><span class="k-qty">${line.qty}x</span> <span class="k-title">${title}</span>${notes}</div>`;
      }
      const lineUsd = line.price != null ? round2(line.price * line.qty) : null;
      const linePriceStr =
        lineUsd != null
          ? effectiveTasa != null
            ? `${formatVes(toVes(lineUsd, effectiveTasa))}`
            : `$${lineUsd.toFixed(2)}`
          : "";
      return `<div class="row item-row"><span class="item-l">${line.qty}x ${title} <span class="flag">${taxFlag}</span></span><span class="item-r">${linePriceStr}</span></div>${notes}`;
    })
    .join("");

  const totalsHtml =
    mode === "comanda"
      ? ""
      : `
      <div class="sep"></div>
      ${
        data.subtotalUsd != null && (data.descuentoUsd || data.envioUsd)
          ? `<div class="row sm"><span>SUB-TOTAL</span><span>${fmtBs(data.subtotalUsd) ?? `$${data.subtotalUsd.toFixed(2)}`}</span></div>`
          : ""
      }
      ${
        data.descuentoUsd && data.descuentoUsd > 0
          ? `<div class="row sm"><span>DESCUENTO${data.cuponCodigo ? ` (${escapeHtml(data.cuponCodigo)})` : ""}</span><span>-${fmtBs(data.descuentoUsd) ?? `$${data.descuentoUsd.toFixed(2)}`}</span></div>`
          : ""
      }
      ${
        data.envioUsd && data.envioUsd > 0
          ? `<div class="row sm"><span>DELIVERY</span><span>${fmtBs(data.envioUsd) ?? `$${data.envioUsd.toFixed(2)}`}</span></div>`
          : ""
      }
      <div class="sep-thin"></div>
      ${
        fiscal.ivaPct > 0
          ? `
            <div class="row sm"><span>BI G${fiscal.ivaPct}%</span><span>${fmtBs(fiscal.baseImponibleUsd) ?? `$${fiscal.baseImponibleUsd.toFixed(2)}`}</span></div>
            <div class="row sm"><span>IVA ${fiscal.ivaPct}%</span><span>${fmtBs(fiscal.ivaUsd) ?? `$${fiscal.ivaUsd.toFixed(2)}`}</span></div>
          `
          : `<div class="row sm"><span>EXENTO (E)</span><span>${fmtBs(fiscal.exentoUsd) ?? `$${fiscal.exentoUsd.toFixed(2)}`}</span></div>`
      }
      ${
        fiscal.igtfUsd > 0
          ? `<div class="row sm"><span>IGTF (${fiscal.igtfPct}% DIVISAS)</span><span>${fmtBs(fiscal.igtfUsd) ?? `$${fiscal.igtfUsd.toFixed(2)}`}</span></div>`
          : ""
      }
      <div class="sep"></div>
      ${
        totalBsFinal != null
          ? `<div class="row total"><span>TOTAL Bs</span><span>Bs ${formatVes(totalBsFinal)}</span></div>
             <div class="row sub-total"><span>REF. USD</span><span>$${fiscal.totalConIgtfUsd.toFixed(2)}</span></div>`
          : `<div class="row total"><span>TOTAL USD</span><span>$${fiscal.totalConIgtfUsd.toFixed(2)}</span></div>`
      }
      ${
        data.usdtAmount != null && data.usdtAmount > 0
          ? `<div class="row sm"><span>REF. USDT</span><span>${data.usdtAmount.toFixed(2)} USDT</span></div>`
          : ""
      }
      ${
        effectiveTasa != null
          ? `<div class="row xs"><span>TASA BCV APLICADA</span><span>Bs ${formatVes(effectiveTasa)} / USD</span></div>`
          : ""
      }
      <div class="sep"></div>
      <div class="status">${isPaid ? "*** PAGADO ***" : "PENDIENTE DE COBRO"}</div>
      ${metodo ? `<div class="meta"><strong>FORMA DE PAGO:</strong> ${escapeHtml(metodo)}</div>` : ""}
      ${data.pagoReferencia ? `<div class="meta"><strong>REFERENCIA:</strong> ${escapeHtml(data.pagoReferencia)}</div>` : ""}
      ${estadoLabel ? `<div class="meta"><strong>ESTADO:</strong> ${escapeHtml(estadoLabel)}</div>` : ""}
    `;

  const showTradeSubtitle =
    razonSocial.trim().toLowerCase() !== tradeName.trim().toLowerCase();

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(docTitle)} ${codigo}</title>
<style>
  @page { size: ${pageSize} auto; margin: 0; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: ${is58 ? "3mm 2mm" : "4mm 3mm"};
    width: ${bodyWidth};
    max-width: 100%;
    font-family: ui-monospace, "Cascadia Mono", "Courier New", monospace;
    font-size: ${baseFontPx};
    line-height: 1.32;
    color: #000;
    background: #fff;
  }
  .center { text-align: center; }
  .brand { font-size: ${is58 ? "12px" : "14px"}; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; }
  .subbrand { font-size: ${is58 ? "10px" : "11px"}; font-weight: 700; text-transform: uppercase; margin-top: 1px; }
  .rif { font-size: ${is58 ? "10px" : "11px"}; font-weight: 700; margin-top: 2px; }
  .addr { font-size: ${is58 ? "8.5px" : "9.5px"}; margin-top: 1px; }
  .doc-title { font-size: ${is58 ? "11px" : "12px"}; font-weight: 800; letter-spacing: 0.05em; margin-top: 4px; }
  .non-fiscal { font-size: ${is58 ? "8.5px" : "9.5px"}; font-weight: 700; letter-spacing: 0.08em; margin-top: 1px; }
  .code { font-size: ${is58 ? "15px" : "17px"}; font-weight: 800; margin: 2px 0; }
  .sep { border-top: 1px dashed #000; margin: 5px 0; }
  .sep-thin { border-top: 1px dotted #000; margin: 3px 0; }
  .meta { font-size: ${is58 ? "9px" : "10px"}; margin: 1.5px 0; word-break: break-word; }
  .row { display: flex; justify-content: space-between; gap: 6px; margin: 2px 0; }
  .th { font-size: ${is58 ? "8.5px" : "9.5px"}; font-weight: 800; text-transform: uppercase; }
  .item-row { align-items: flex-start; }
  .item-l { flex: 1; word-break: break-word; }
  .item-r { white-space: nowrap; font-variant-numeric: tabular-nums; }
  .flag { font-size: 8.5px; font-weight: 700; }
  .sm { font-size: ${is58 ? "9px" : "10px"}; }
  .xs { font-size: ${is58 ? "8.5px" : "9px"}; margin-top: 3px; }
  .total { font-size: ${is58 ? "13px" : "14.5px"}; font-weight: 800; margin-top: 2px; }
  .sub-total { font-size: ${is58 ? "11px" : "12px"}; font-weight: 700; }
  .note { font-size: ${is58 ? "8.5px" : "9.5px"}; font-style: italic; margin: 0 0 3px 6px; }
  .k-item { font-size: ${is58 ? "12px" : "13.5px"}; font-weight: 700; margin: 4px 0; }
  .k-qty { font-size: ${is58 ? "14px" : "15.5px"}; }
  .status { text-align: center; font-weight: 800; font-size: ${is58 ? "11px" : "12px"}; margin: 3px 0; }
  .footer { text-align: center; font-size: ${is58 ? "8.5px" : "9.5px"}; margin-top: 7px; }
</style>
</head>
<body>
  <div class="center">
    <div class="brand">${escapeHtml(razonSocial)}</div>
    ${showTradeSubtitle ? `<div class="subbrand">${escapeHtml(tradeName)}</div>` : ""}
    ${brand.rif ? `<div class="rif">RIF: ${escapeHtml(brand.rif)}</div>` : ""}
    ${
      mode === "ticket"
        ? `<div class="addr">${escapeHtml(brand.direccion)}</div>
           <div class="addr">${escapeHtml([brand.ciudad, brand.estado].filter(Boolean).join(", "))} · Tel: ${escapeHtml(brand.whatsappDisplay)}</div>`
        : ""
    }
    <div class="sep"></div>
    <div class="doc-title">${escapeHtml(docTitle)}</div>
    ${mode === "ticket" ? `<div class="non-fiscal">DOCUMENTO NO FISCAL</div>` : ""}
    <div class="code">${codigo}</div>
  </div>
  <div class="row sm"><span>FECHA: ${escapeHtml(fecha)}</span><span>${escapeHtml(hora)}</span></div>
  ${modalidad ? `<div class="meta"><strong>MODALIDAD:</strong> ${escapeHtml(modalidad)}</div>` : ""}
  ${
    data.cliente || data.telefono || data.direccion || data.notas
      ? `<div class="sep-thin"></div>`
      : ""
  }
  ${data.cliente ? `<div class="meta"><strong>CLIENTE:</strong> ${escapeHtml(data.cliente)}</div>` : ""}
  ${data.clienteDocumento ? `<div class="meta"><strong>CI / RIF:</strong> ${escapeHtml(data.clienteDocumento)}</div>` : ""}
  ${data.telefono ? `<div class="meta"><strong>TEL:</strong> ${escapeHtml(data.telefono)}</div>` : ""}
  ${data.direccion ? `<div class="meta"><strong>DIR:</strong> ${escapeHtml(data.direccion)}</div>` : ""}
  ${data.referencia ? `<div class="meta"><strong>REF:</strong> ${escapeHtml(data.referencia)}</div>` : ""}
  ${data.notas ? `<div class="meta"><strong>NOTAS:</strong> ${escapeHtml(data.notas)}</div>` : ""}
  <div class="sep"></div>
  ${
    mode === "ticket"
      ? `<div class="row th"><span>CANT / DESCRIPCIÓN</span><span>${effectiveTasa != null ? "MONTO Bs" : "MONTO $"}</span></div><div class="sep-thin"></div>`
      : ""
  }
  ${itemsHtml}
  ${totalsHtml}
  <div class="footer">${escapeHtml(mode === "comanda" ? "— Preparar con cuidado —" : brand.pieTicket)}</div>
</body>
</html>`;
}

/** Prints a thermal receipt or kitchen slip via a hidden iframe (never blocked by popup blockers). */
export function printPedidoTicket(data: PrintableTicketData, mode: TicketPrintMode = "ticket"): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;

  const html = buildTicketHtml(data, mode);
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.setAttribute("aria-hidden", "true");

  const cleanup = () => {
    window.setTimeout(() => {
      iframe.remove();
    }, 500);
  };

  iframe.onload = () => {
    const win = iframe.contentWindow;
    if (!win) {
      cleanup();
      return;
    }
    win.onafterprint = cleanup;
    win.focus();
    win.print();
    window.setTimeout(cleanup, 15_000);
  };

  iframe.srcdoc = html;
  document.body.appendChild(iframe);
}
