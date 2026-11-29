import { describe, expect, it } from "vitest";
import { buildTicketHtml, escapeHtml } from "./printTicket";

describe("printTicket", () => {
  it("escapes HTML special characters in customer data", () => {
    expect(escapeHtml(`<script>alert("x")</script>`)).toBe(
      "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;",
    );
  });

  it("renders a full thermal ticket with USD, Bs, USDT and payment status", () => {
    const html = buildTicketHtml(
      {
        codigo: "CARI-4821",
        createdAt: "2026-11-29T16:30:00.000Z",
        tipo: "delivery",
        estado: "pagado",
        cliente: "Ana & Luis",
        direccion: "Av. Bolívar <Piso 2>",
        lines: [{ title: "Pepito Mixto", qty: 2, price: 8.5, notes: "Sin cebolla" }],
        totalUsd: 17,
        totalBs: 8500,
        usdtAmount: 16.2,
        metodoLabel: "Binance Pay",
        pagoReferencia: "998877",
      },
      "ticket",
    );

    expect(html).toContain("CARI-4821");
    expect(html).toContain("Ana &amp; Luis");
    expect(html).toContain("Av. Bolívar &lt;Piso 2&gt;");
    expect(html).toContain("2x Pepito Mixto");
    expect(html).toContain("$17.00");
    expect(html).toContain("16.20 USDT");
    expect(html).toContain("*** PAGADO ***");
    expect(html).toContain("Binance Pay");
  });

  it("renders a kitchen comanda without prices", () => {
    const html = buildTicketHtml(
      {
        codigo: "CARI-4822",
        createdAt: "2026-11-29T16:30:00.000Z",
        tipo: "local",
        mesa: "Mesa 4",
        lines: [{ title: "Hamburguesa Clásica", qty: 3, price: 6, notes: "Bien cocida" }],
        totalUsd: 18,
      },
      "comanda",
    );

    expect(html).toContain("COMANDA COCINA");
    expect(html).toContain("Mesa 4");
    expect(html).toContain("3x");
    expect(html).toContain("Bien cocida");
    expect(html).not.toContain("TOTAL USD");
  });
});
