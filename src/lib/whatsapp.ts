import { SITE } from "../data/site";
import type { MenuItem } from "../data/menu";
import { formatPrice } from "../data/menu";
import { formatVes, toVes } from "./money";
import type { SelectedModifier } from "./modificadores";
import { currentInstallationBrand, isCleanInstallation } from "./installation";
import { resolveBrand } from "./brand";

function cleanBrand() {
  return currentInstallationBrand() ?? resolveBrand();
}

export interface CartLine {
  id: string;
  title: string;
  price: number;
  qty: number;
  notes?: string;
  image?: string;
  /** Structured modifier selections sent to the server for authoritative repricing. */
  modificadores?: SelectedModifier[];
  /** Display-only summary of selected modifiers (e.g. ["Extra queso (+$1.50)"]). */
  modificadoresLabels?: string[];
}

export function buildWhatsAppMessage(
  lines: CartLine[],
  opts?: {
    nombre?: string;
    telefono?: string;
    notas?: string;
    tipo?: "delivery" | "pickup" | "local";
    retiroTercero?: boolean;
    repartoModo?: "local" | "externo" | null;
    codigo?: string;
    portalUrl?: string;
    /** Official USD/VES rate to include the Bs equivalent of the total. */
    usdVes?: number;
  },
): string {
  const clean = isCleanInstallation();
  const name = clean ? cleanBrand().nombre : SITE.name;
  const header = opts?.codigo
    ? `¡Hola ${name}! Pedido ${opts.codigo}`
    : `¡Hola ${name}! Quiero hacer un pedido:`;
  const items = lines
    .map((l) => {
      const note = l.notes ? ` (${l.notes})` : "";
      return `• ${l.qty}x ${l.title}${note} — ${formatPrice(l.price * l.qty)}`;
    })
    .join("\n");
  const total = lines.reduce((sum, l) => sum + l.price * l.qty, 0);
  const totalBs = opts?.usdVes ? toVes(total, opts.usdVes) : null;
  const totalLine = totalBs != null ? `${formatPrice(total)} (≈ ${formatVes(totalBs)} Bs)` : formatPrice(total);
  const meta: string[] = [];
  if (opts?.codigo) meta.push(`Código: ${opts.codigo}`);
  if (opts?.portalUrl) meta.push(`Seguimiento: ${opts.portalUrl}`);
  if (opts?.tipo) {
    meta.push(
      `Tipo: ${
        opts.retiroTercero
          ? "Retiro por delivery del cliente"
          : opts.tipo === "delivery" && opts.repartoModo === "externo"
            ? "Motorizado externo"
            : opts.tipo === "delivery"
              ? "Delivery"
              : opts.tipo === "local"
                ? "En local"
                : "Pick-up"
      }`,
    );
  }
  if (opts?.nombre) meta.push(`Nombre: ${opts.nombre}`);
  if (opts?.telefono) meta.push(`Teléfono: ${opts.telefono}`);
  if (opts?.notas) meta.push(`Notas: ${opts.notas}`);
  if (totalBs != null && opts?.usdVes) meta.push(`Tasa BCV: ${formatVes(opts.usdVes)} Bs/USD`);

  return [header, "", items, "", `Total estimado: ${totalLine}`, ...meta, "", clean ? "" : SITE.crunchy]
    .filter(Boolean)
    .join("\n");
}

export function buildWhatsAppUrl(
  lines: CartLine[],
  opts?: {
    nombre?: string;
    telefono?: string;
    notas?: string;
    tipo?: "delivery" | "pickup" | "local";
    retiroTercero?: boolean;
    repartoModo?: "local" | "externo" | null;
    codigo?: string;
    portalUrl?: string;
    usdVes?: number;
  },
): string {
  const text = encodeURIComponent(buildWhatsAppMessage(lines, opts));
  if (isCleanInstallation()) {
    const url = cleanBrand().whatsappUrl;
    return url ? `${url}?text=${text}` : "";
  }
  return `${SITE.whatsappUrl}?text=${text}`;
}

export function itemToCartLine(item: MenuItem, qty = 1, notes?: string): CartLine {
  return {
    id: item.id,
    title: item.title,
    price: item.price,
    qty,
    notes,
    image: item.image,
  };
}

export function pedidoPortalPath(codigo: string): string {
  return `/pedido/${codigo}`;
}
