import { SITE } from "../data/site";
import type { SiteContentMap } from "./catalog";
import { currentInstallationBrand, isCleanInstallation } from "./installation";

export const DEFAULT_ACCENT_HEX = "#f26522";

export const BRAND_COLOR_PRESETS = [
  { name: "Naranja Grill", hex: "#f26522" },
  { name: "Rojo Pizza", hex: "#e11d48" },
  { name: "Dorado Smash", hex: "#d97706" },
  { name: "Verde Fresh", hex: "#16a34a" },
  { name: "Morado Açaí", hex: "#9333ea" },
  { name: "Azul Mar", hex: "#0284c7" },
] as const;

export type TicketWidth = "80mm" | "58mm";

export type BrandConfig = {
  nombre: string;
  razonSocial: string;
  rif: string;
  subtitulo: string;
  slogan: string;
  tagline: string;
  logoUrl: string | null;
  colorPrimario: string;
  prefijoPedido: string;
  whatsappDisplay: string;
  whatsappE164: string;
  whatsappUrl: string;
  instagramHandle: string;
  instagramUrl: string;
  ciudad: string;
  estado: string;
  direccion: string;
  /** Tax rate included in menu prices: 0 = Exento (E), 16 = IVA 16% Venezuela. */
  ivaPct: number;
  /** Optional IGTF rate (0 or 3) for Special Taxpayers on foreign-currency payments. */
  igtfPct: number;
  anchoTicket: TicketWidth;
  pieTicket: string;
};

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

export function normalizeHexColor(raw: string | null | undefined, fallback = DEFAULT_ACCENT_HEX): string {
  const s = (raw ?? "").trim();
  return HEX_RE.test(s) ? s.toLowerCase() : fallback;
}

export function normalizeOrderPrefix(raw: string | null | undefined, fallback = isCleanInstallation() ? "PED" : "CARI"): string {
  const cleaned = (raw ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);
  return cleaned.length >= 2 ? cleaned : fallback;
}

export function formatWhatsAppE164(raw: string | null | undefined, fallback = isCleanInstallation() ? "" : SITE.whatsappE164): string {
  const digits = (raw ?? "").replace(/\D/g, "");
  if (digits.length < 7) return fallback;
  if (digits.startsWith("0") && digits.length === 11) {
    // Venezuela local mobile (e.g. 04260478368 -> 584260478368)
    return `58${digits.slice(1)}`;
  }
  return digits;
}

export function normalizeInstagramHandle(raw: string | null | undefined, fallback = isCleanInstallation() ? "" : SITE.instagramHandle): string {
  const cleaned = (raw ?? "").trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/\/.*$/, "").replace(/^@+/, "");
  if (!cleaned) return fallback;
  return `@${cleaned}`;
}

export function resolveBrand(content: SiteContentMap = {}): BrandConfig {
  const get = (k: string, fb: string) => {
    const v = content[`brand.${k}`]?.trim();
    return v ? v : fb;
  };

  const clean = isCleanInstallation();
  const nombre = get("nombre", clean ? "Nuevo negocio" : SITE.name);
  const razonSocial = get("razon_social", nombre);
  const rif = (content["brand.rif"] ?? "").trim().toUpperCase();
  const subtitulo = get("subtitulo", clean ? "" : "bakery & salty");
  const slogan = get("slogan", clean ? "Comida preparada para vos" : SITE.slogan);
  const tagline = get("tagline", clean ? "Pedí en línea" : SITE.tagline);
  const logoRaw = content["brand.logo_url"]?.trim() || "";
  const logoUrl = /^https?:\/\/|^\/(?!\/)/.test(logoRaw) ? logoRaw : null;
  const colorPrimario = normalizeHexColor(content["brand.color_primario"], DEFAULT_ACCENT_HEX);
  const prefijoPedido = normalizeOrderPrefix(content["brand.prefijo_pedido"], clean ? "PED" : "CARI");

  const whatsappDisplay = get("whatsapp", clean ? "" : SITE.whatsappDisplay);
  const whatsappE164 = formatWhatsAppE164(whatsappDisplay, clean ? "" : SITE.whatsappE164);
  const whatsappUrl = clean && !whatsappE164 ? "" : `https://wa.me/${whatsappE164}`;

  const instagramHandle = normalizeInstagramHandle(content["brand.instagram"], clean ? "" : SITE.instagramHandle);
  const instagramUrl =
    clean && !instagramHandle ? "" : `https://www.instagram.com/${instagramHandle.replace(/^@/, "")}/`;

  const ciudad = get("ciudad", clean ? "" : SITE.city);
  const estado = get("estado", clean ? "" : SITE.state);
  const direccion = get("direccion", clean ? "" : SITE.address);

  const ivaRaw = Number(content["brand.iva_pct"]);
  const ivaPct = Number.isFinite(ivaRaw) && ivaRaw > 0 && ivaRaw <= 30 ? Math.round(ivaRaw * 100) / 100 : 0;
  const igtfRaw = Number(content["brand.igtf_pct"]);
  const igtfPct = Number.isFinite(igtfRaw) && igtfRaw > 0 && igtfRaw <= 10 ? Math.round(igtfRaw * 100) / 100 : 0;
  const anchoTicket: TicketWidth = content["brand.ancho_ticket"] === "58mm" ? "58mm" : "80mm";
  const pieTicket = get(
    "pie_ticket",
    clean && !instagramHandle ? "¡Gracias por su compra!" : `¡Gracias por su compra! · ${instagramHandle}`,
  );

  return {
    nombre,
    razonSocial,
    rif,
    subtitulo,
    slogan,
    tagline,
    logoUrl,
    colorPrimario,
    prefijoPedido,
    whatsappDisplay,
    whatsappE164,
    whatsappUrl,
    instagramHandle,
    instagramUrl,
    ciudad,
    estado,
    direccion,
    ivaPct,
    igtfPct,
    anchoTicket,
    pieTicket,
  };
}

/** Marca actual para tickets y reportes que no reciben una marca explícita. */
export function defaultOutputBrand(): BrandConfig {
  return (isCleanInstallation() ? currentInstallationBrand() : null) ?? resolveBrand();
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    "#" +
    [r, g, b]
      .map((v) => clampByte(v).toString(16).padStart(2, "0"))
      .join("")
  );
}

function mixHex(hex: string, target: [number, number, number], ratio: number): string {
  const [r, g, b] = hexToRgb(hex);
  return rgbToHex(
    r + (target[0] - r) * ratio,
    g + (target[1] - g) * ratio,
    b + (target[2] - b) * ratio,
  );
}

/**
 * Generates a safe inline `:root` CSS override for the primary brand accent.
 * Returns `null` when using the default Cari orange so no extra style tag is emitted.
 */
export function buildBrandCssOverride(hexInput: string | null | undefined): string | null {
  const hex = normalizeHexColor(hexInput, DEFAULT_ACCENT_HEX);
  if (hex === DEFAULT_ACCENT_HEX) return null;

  const [r, g, b] = hexToRgb(hex);
  const soft = mixHex(hex, [255, 255, 255], 0.2);
  const hot = mixHex(hex, [255, 255, 255], 0.08);
  const deep = mixHex(hex, [0, 0, 0], 0.28);

  return `:root{--color-orange:${hex};--color-orange-hot:${hot};--color-orange-soft:${soft};--color-orange-deep:${deep};--color-link:${hex};--aura-orange:rgba(${r},${g},${b},0.16);--aura-orange-strong:rgba(${r},${g},${b},0.32);--shadow-cta:0 2px 8px rgba(${r},${g},${b},0.22);--shadow-glow:0 0 0 1px rgba(${r},${g},${b},0.3), 0 8px 34px -8px rgba(${r},${g},${b},0.55);}`;
}
