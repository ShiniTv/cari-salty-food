import { describe, expect, it } from "vitest";
import {
  buildBrandCssOverride,
  DEFAULT_ACCENT_HEX,
  formatWhatsAppE164,
  normalizeHexColor,
  normalizeInstagramHandle,
  normalizeOrderPrefix,
  resolveBrand,
} from "./brand";

describe("brand white-label helpers", () => {
  it("falls back to SITE defaults when site_content is empty", () => {
    const b = resolveBrand({});
    expect(b.nombre).toBe("Cari Salty Food");
    expect(b.colorPrimario).toBe(DEFAULT_ACCENT_HEX);
    expect(b.prefijoPedido).toBe("CARI");
    expect(b.logoUrl).toBeNull();
  });

  it("applies white-label overrides from site_content", () => {
    const b = resolveBrand({
      "brand.nombre": "La Burger de Pedro",
      "brand.subtitulo": "smash & grill",
      "brand.color_primario": "#E11D48",
      "brand.prefijo_pedido": "pedro!",
      "brand.whatsapp": "0414-1234567",
      "brand.instagram": "https://instagram.com/laburgerpedro/",
      "brand.logo_url": "https://cdn.example.com/logo.png",
    });
    expect(b.nombre).toBe("La Burger de Pedro");
    expect(b.subtitulo).toBe("smash & grill");
    expect(b.colorPrimario).toBe("#e11d48");
    expect(b.prefijoPedido).toBe("PEDRO");
    expect(b.whatsappE164).toBe("584141234567");
    expect(b.instagramHandle).toBe("@laburgerpedro");
    expect(b.instagramUrl).toBe("https://www.instagram.com/laburgerpedro/");
    expect(b.logoUrl).toBe("https://cdn.example.com/logo.png");
  });

  it("sanitizes invalid hex colors and prefixes safely", () => {
    expect(normalizeHexColor("red; } body{display:none}")).toBe(DEFAULT_ACCENT_HEX);
    expect(normalizeOrderPrefix("a")).toBe("CARI");
    expect(normalizeInstagramHandle("mi_local")).toBe("@mi_local");
    expect(formatWhatsAppE164("0412-5551234")).toBe("584125551234");
  });

  it("returns null CSS for default orange and valid CSS vars for custom color", () => {
    expect(buildBrandCssOverride(DEFAULT_ACCENT_HEX)).toBeNull();
    const css = buildBrandCssOverride("#16a34a");
    expect(css).toContain("--color-orange:#16a34a");
    expect(css).toContain("--color-link:#16a34a");
    expect(css).toContain("rgba(22,163,74,0.16)");
    expect(css).toContain("--shadow-cta:0 2px 8px rgba(22,163,74,0.22)");
    expect(css).toContain("--shadow-glow:0 0 0 1px rgba(22,163,74,0.3)");
  });
});
