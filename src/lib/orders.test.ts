import { describe, expect, it } from "vitest";
import { formatPrice } from "../data/menu";
import { buildWhatsAppMessage, buildWhatsAppUrl } from "./whatsapp";
import { checkRateLimitDurable, checkRateLimitMemory, isKvConfigured } from "./ratelimit";
import {
  checkRateLimit,
  generatePedidoCodigo,
  getClientIp,
  pedidoRequestSchema,
  recalculatePedido,
} from "./orders";

describe("formatPrice", () => {
  it("formats with comma decimal and dollar", () => {
    expect(formatPrice(7)).toBe("7,00$");
    expect(formatPrice(11.3)).toBe("11,30$");
  });
});

describe("whatsapp builders", () => {
  const lines = [
    { id: "cari", title: "Cari", price: 10, qty: 2 },
    { id: "tequenos", title: "Tequeños", price: 5, qty: 1 },
  ];

  it("builds message with totals", () => {
    const msg = buildWhatsAppMessage(lines, { nombre: "Alex", tipo: "delivery" });
    expect(msg).toContain("2x Cari");
    expect(msg).toContain("Total estimado: 25,00$");
    expect(msg).toContain("Nombre: Alex");
  });

  it("includes codigo and portal link", () => {
    const msg = buildWhatsAppMessage(lines, {
      codigo: "CARI-A3F2",
      portalUrl: "https://example.com/pedido/CARI-A3F2",
    });
    expect(msg).toContain("Pedido CARI-A3F2");
    expect(msg).toContain("Código: CARI-A3F2");
    expect(msg).toContain("Seguimiento: https://example.com/pedido/CARI-A3F2");
  });

  it("builds wa.me url encoded", () => {
    const url = buildWhatsAppUrl(lines);
    expect(url.startsWith("https://wa.me/584260478368?text=")).toBe(true);
    expect(url).toContain("Cari");
  });
});

describe("generatePedidoCodigo", () => {
  it("returns CARI-XXXXXX format", () => {
    expect(generatePedidoCodigo()).toMatch(/^CARI-[A-Z0-9]{6}$/);
  });
});

describe("recalculatePedido", () => {
  const catalog = [
    { id: "cari", titulo: "Cari", precio: 10, disponible: true },
    { id: "crispy", titulo: "Crispy", precio: 8, disponible: false },
  ];

  it("recalculates from server catalog ignoring client prices", () => {
    const result = recalculatePedido([{ id: "cari", qty: 2, price: 1 }], catalog);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.total).toBe(20);
      expect(result.items[0].price).toBe(10);
    }
  });

  it("rejects unavailable items", () => {
    const result = recalculatePedido([{ id: "crispy", qty: 1 }], catalog);
    expect(result.ok).toBe(false);
  });

  it("rejects unknown items", () => {
    const result = recalculatePedido([{ id: "hack", qty: 1 }], catalog);
    expect(result.ok).toBe(false);
  });

  it("rejects a quantity above the controlled stock", () => {
    const result = recalculatePedido([{ id: "cari", qty: 3 }], [
      { id: "cari", titulo: "Cari", precio: 10, disponible: true, stock: 2 },
    ]);
    expect(result.ok).toBe(false);
  });

  it("prices a combo from the server and ignores the client total", () => {
    const result = recalculatePedido([{ id: "combo:1", qty: 2, price: 1 }], [
      {
        id: "combo:1",
        titulo: "Combo Cari",
        precio: 12,
        disponible: true,
        kind: "combo",
        componentes: [{ id: "cari", qty: 1, stock: 5, disponible: true }],
      },
    ]);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.total).toBe(24);
  });

  it("carries item image from server catalog", () => {
    const cat = [
      { id: "cari", titulo: "Cari", precio: 10, disponible: true, imagen_url: "https://cdn.example/a.jpg" },
    ];
    const result = recalculatePedido([{ id: "cari", qty: 1, image: "https://evil.example/x.jpg" }], cat);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.items[0].image).toBe("https://cdn.example/a.jpg");
    }
  });

  it("ignores client-supplied image when catalog has none", () => {
    const result = recalculatePedido([{ id: "cari", qty: 1, image: "https://cdn.example/x.jpg" }], catalog);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.items[0].image).toBeNull();
    }
  });

  it("applies site-wide promo discount and shipping", () => {
    const result = recalculatePedido([{ id: "cari", qty: 2, price: 1 }], catalog, {
      descuentoPct: 10,
      costoEnvio: 1.5,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.subtotal).toBe(20);
      expect(result.descuento).toBe(2);
      expect(result.descuento_pct).toBe(10);
      expect(result.costo_envio).toBe(1.5);
      expect(result.total).toBe(19.5);
    }
  });
});

describe("pedidoRequestSchema security", () => {
  it("accepts valid payload", () => {
    const parsed = pedidoRequestSchema.safeParse({
      items_json: [{ id: "cari", qty: 1 }],
      nombre_cliente: "Test",
      telefono: "04261234567",
      tipo: "pickup",
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects missing telefono", () => {
    const parsed = pedidoRequestSchema.safeParse({
      items_json: [{ id: "cari", qty: 1 }],
      nombre_cliente: "Test",
      tipo: "pickup",
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects empty cart", () => {
    const parsed = pedidoRequestSchema.safeParse({ items_json: [] });
    expect(parsed.success).toBe(false);
  });

  it("rejects oversized qty", () => {
    const parsed = pedidoRequestSchema.safeParse({
      items_json: [{ id: "cari", qty: 999 }],
      nombre_cliente: "Test",
      telefono: "04261234567",
      tipo: "pickup",
    });
    expect(parsed.success).toBe(false);
  });

  it("requires mesa_token for local orders", () => {
    expect(
      pedidoRequestSchema.safeParse({
        items_json: [{ id: "cari", qty: 1 }],
        nombre_cliente: "Test",
        telefono: "04261234567",
        tipo: "local",
      }).success,
    ).toBe(false);
    expect(
      pedidoRequestSchema.safeParse({
        items_json: [{ id: "cari", qty: 1 }],
        nombre_cliente: "Test",
        telefono: "04261234567",
        tipo: "local",
        mesa_token: "abc123tokenXYZ999",
      }).success,
    ).toBe(true);
  });
});

describe("rate limit", () => {
  it("allows under limit and blocks after", () => {
    const key = `test-${Math.random()}`;
    for (let i = 0; i < 5; i++) expect(checkRateLimit(key, 5, 60_000)).toBe(true);
    expect(checkRateLimit(key, 5, 60_000)).toBe(false);
  });

  it("legacy sync checkRateLimit keeps in-memory semantics", () => {
    const key = `legacy-${Math.random()}`;
    expect(checkRateLimit(key, 2, 60_000)).toBe(true);
    expect(checkRateLimit(key, 2, 60_000)).toBe(true);
    expect(checkRateLimit(key, 2, 60_000)).toBe(false);
  });
});

describe("rate limit durable", () => {
  it("uses in-memory fallback when KV is not configured", async () => {
    expect(isKvConfigured()).toBe(false);
    const key = `durable-${Math.random()}`;
    for (let i = 0; i < 3; i++) expect(await checkRateLimitDurable(key, 3, 60_000)).toBe(true);
    expect(await checkRateLimitDurable(key, 3, 60_000)).toBe(false);
  });

  it("memory helper mirrors checkRateLimit", () => {
    const key = `mem-${Math.random()}`;
    expect(checkRateLimitMemory(key, 2, 60_000)).toBe(true);
    expect(checkRateLimitMemory(key, 2, 60_000)).toBe(true);
    expect(checkRateLimitMemory(key, 2, 60_000)).toBe(false);
  });

  it("windows expire", async () => {
    const key = `window-${Math.random()}`;
    expect(await checkRateLimitDurable(key, 1, -1)).toBe(true);
    expect(await checkRateLimitDurable(key, 1, -1)).toBe(true);
  });
});

describe("getClientIp", () => {
  it("prefers x-vercel-forwarded-for", () => {
    const req = new Request("https://example.com", {
      headers: {
        "x-forwarded-for": "1.1.1.1, 2.2.2.2",
        "x-vercel-forwarded-for": "9.9.9.9",
      },
    });
    expect(getClientIp(req)).toBe("9.9.9.9");
  });

  it("uses last hop of x-forwarded-for when no platform header", () => {
    const req = new Request("https://example.com", {
      headers: { "x-forwarded-for": "1.1.1.1, 8.8.8.8" },
    });
    expect(getClientIp(req)).toBe("8.8.8.8");
  });
});
