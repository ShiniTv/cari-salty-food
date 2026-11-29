import { ESTADO_LABELS, type PedidoEstado } from "./orders";
import { labelMetodoPago, TIPO_LABELS } from "./pos";
import { formatVes } from "./money";

export type PrintableTicketLine = {
  title: string;
  qty: number;
  price?: number;
  notes?: string;
};

export type PrintableTicketData = {
  businessName?: string;
  codigo: string;
  createdAt: string;
  tipo?: string | null;
  mesa?: string | null;
  estado?: string | null;
  cliente?: string | null;
  telefono?: string | null;
  direccion?: string | null;
  referencia?: string | null;
  notas?: string | null;
  lines: PrintableTicketLine[];
  subtotalUsd?: number | null;
  descuentoUsd?: number | null;
  envioUsd?: number | null;
  totalUsd: number;
  totalBs?: number | null;
  usdtAmount?: number | null;
  metodoLabel?: string | null;
  metodoPago?: string | null;
  pagoReferencia?: string | null;
};

export type TicketPrintMode = "ticket" | "comanda";

export function escapeHtml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatDateVe(iso: string): string {
  try {
    return new Intl.DateTimeFormat("es-VE", {
      timeZone: "America/Caracas",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

const PAID_ESTADOS = new Set(["pagado", "entregado"]);

/**
 * Generates self-contained 58mm/80mm thermal receipt HTML.
 * - `ticket`: full customer/cashier receipt with prices (USD / Bs / USDT) & payment status.
 * - `comanda`: kitchen slip with large quantities & item notes, no prices.
 */
export function buildTicketHtml(data: PrintableTicketData, mode: TicketPrintMode = "ticket"): string {
  const brand = escapeHtml(data.businessName || "CARI SALTY FOOD");
  const codigo = escapeHtml(data.codigo);
  const fecha = escapeHtml(formatDateVe(data.createdAt));
  const tipoLabel = data.tipo
    ? TIPO_LABELS[data.tipo as keyof typeof TIPO_LABELS] ?? data.tipo
    : null;
  const mesaLine = data.mesa ? `Mesa: ${data.mesa}` : null;
  const estadoLabel = data.estado
    ? ESTADO_LABELS[data.estado as PedidoEstado] ?? data.estado
    : null;
  const isPaid = Boolean(data.estado && PAID_ESTADOS.has(data.estado));
  const metodo = data.metodoLabel || (data.metodoPago ? labelMetodoPago(data.metodoPago) : null);

  const itemsHtml = data.lines
    .map((line) => {
      const title = escapeHtml(line.title);
      const notes = line.notes ? `<div class="note">  * ${escapeHtml(line.notes)}</div>` : "";
      if (mode === "comanda") {
        return `<div class="k-item"><span class="k-qty">${line.qty}x</span> <span class="k-title">${title}</span>${notes}</div>`;
      }
      const lineTotal =
        line.price != null ? `$${(line.price * line.qty).toFixed(2)}` : "";
      return `<div class="row"><span class="item-l">${line.qty}x ${title}</span><span class="item-r">${lineTotal}</span></div>${notes}`;
    })
    .join("");

  const totalsHtml =
    mode === "comanda"
      ? ""
      : `
      <div class="sep"></div>
      ${
        data.subtotalUsd != null && (data.descuentoUsd || data.envioUsd)
          ? `<div class="row sm"><span>Subtotal</span><span>$${data.subtotalUsd.toFixed(2)}</span></div>`
          : ""
      }
      ${
        data.descuentoUsd && data.descuentoUsd > 0
          ? `<div class="row sm"><span>Descuento</span><span>-$${data.descuentoUsd.toFixed(2)}</span></div>`
          : ""
      }
      ${
        data.envioUsd && data.envioUsd > 0
          ? `<div class="row sm"><span>Delivery</span><span>$${data.envioUsd.toFixed(2)}</span></div>`
          : ""
      }
      <div class="row total"><span>TOTAL USD</span><span>$${data.totalUsd.toFixed(2)}</span></div>
      ${
        data.totalBs != null && data.totalBs > 0
          ? `<div class="row sm"><span>TOTAL Bs</span><span>Bs ${formatVes(data.totalBs)}</span></div>`
          : ""
      }
      ${
        data.usdtAmount != null && data.usdtAmount > 0
          ? `<div class="row sm"><span>TOTAL USDT</span><span>${data.usdtAmount.toFixed(2)} USDT</span></div>`
          : ""
      }
      <div class="sep"></div>
      <div class="status">${isPaid ? "*** PAGADO ***" : "PENDIENTE DE COBRO"}</div>
      ${metodo ? `<div class="meta">Método: ${escapeHtml(metodo)}</div>` : ""}
      ${data.pagoReferencia ? `<div class="meta">Ref: ${escapeHtml(data.pagoReferencia)}</div>` : ""}
      ${estadoLabel ? `<div class="meta">Estado: ${escapeHtml(estadoLabel)}</div>` : ""}
    `;

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<title>${mode === "comanda" ? "Comanda" : "Ticket"} ${codigo}</title>
<style>
  @page { size: 80mm auto; margin: 0; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 4mm 3mm;
    width: 72mm;
    max-width: 100%;
    font-family: ui-monospace, "Cascadia Mono", "Courier New", monospace;
    font-size: 11px;
    line-height: 1.35;
    color: #000;
    background: #fff;
  }
  .center { text-align: center; }
  .brand { font-size: 14px; font-weight: 800; letter-spacing: 0.06em; }
  .code { font-size: 18px; font-weight: 800; margin: 3px 0 2px; }
  .tag { font-size: 11px; font-weight: 700; text-transform: uppercase; }
  .sep { border-top: 1px dashed #000; margin: 6px 0; }
  .meta { font-size: 10.5px; margin: 1.5px 0; word-break: break-word; }
  .row { display: flex; justify-content: space-between; gap: 6px; margin: 2px 0; }
  .item-l { flex: 1; word-break: break-word; }
  .item-r { white-space: nowrap; font-variant-numeric: tabular-nums; }
  .sm { font-size: 10.5px; }
  .total { font-size: 14px; font-weight: 800; margin-top: 3px; }
  .note { font-size: 10px; font-style: italic; margin: 0 0 3px 6px; }
  .k-item { font-size: 13px; font-weight: 700; margin: 4px 0; }
  .k-qty { font-size: 15px; }
  .status { text-align: center; font-weight: 800; font-size: 12px; margin: 4px 0; }
  .footer { text-align: center; font-size: 10px; margin-top: 8px; }
</style>
</head>
<body>
  <div class="center">
    <div class="brand">${brand}</div>
    <div class="tag">${mode === "comanda" ? "COMANDA COCINA" : "TICKET DE PEDIDO"}</div>
    <div class="code">${codigo}</div>
    <div class="meta">${fecha}</div>
    ${tipoLabel || mesaLine ? `<div class="tag">${escapeHtml([tipoLabel, mesaLine].filter(Boolean).join(" · "))}</div>` : ""}
  </div>
  <div class="sep"></div>
  ${data.cliente ? `<div class="meta"><strong>Cliente:</strong> ${escapeHtml(data.cliente)}</div>` : ""}
  ${data.telefono ? `<div class="meta"><strong>Tel:</strong> ${escapeHtml(data.telefono)}</div>` : ""}
  ${data.direccion ? `<div class="meta"><strong>Dir:</strong> ${escapeHtml(data.direccion)}</div>` : ""}
  ${data.referencia ? `<div class="meta"><strong>Ref:</strong> ${escapeHtml(data.referencia)}</div>` : ""}
  ${data.notas ? `<div class="meta"><strong>Notas:</strong> ${escapeHtml(data.notas)}</div>` : ""}
  <div class="sep"></div>
  ${itemsHtml}
  ${totalsHtml}
  <div class="footer">${mode === "comanda" ? "— Preparar con cuidado —" : "¡Gracias por tu pedido!"}</div>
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
