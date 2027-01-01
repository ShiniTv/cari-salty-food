import { describe, expect, it } from "vitest";
import { buildArqueoTicketHtml, buildTicketHtml, computeFiscalBreakdown, escapeHtml, printableLineNotes } from "./printTicket";

describe("printTicket (formato Venezuela)", () => {
  it("escapes HTML special characters in customer data", () => {
    expect(escapeHtml(`<script>alert("x")</script>`)).toBe(
      "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;",
    );
  });

  it("computes Exento, IVA 16%, and optional IGTF 3% for foreign currency", () => {
    const exempt = computeFiscalBreakdown(20, 0, 0, "pago_movil");
    expect(exempt.exentoUsd).toBe(20);
    expect(exempt.ivaUsd).toBe(0);
    expect(exempt.igtfUsd).toBe(0);

    const iva = computeFiscalBreakdown(11.6, 16, 0, "pago_movil");
    expect(iva.baseImponibleUsd).toBe(10);
    expect(iva.ivaUsd).toBe(1.6);

    const withIgtf = computeFiscalBreakdown(10, 0, 3, "efectivo_usd");
    expect(withIgtf.igtfUsd).toBe(0.3);
    expect(withIgtf.totalConIgtfUsd).toBe(10.3);

    // IGTF does NOT apply to Pago Móvil (Bs)
    const bsNoIgtf = computeFiscalBreakdown(10, 0, 3, "pago_movil");
    expect(bsNoIgtf.igtfUsd).toBe(0);
  });

  it("renders a full Venezuelan Nota de Entrega with RIF, IVA, Bs, USD, BCV rate, and USDT", () => {
    const html = buildTicketHtml(
      {
        brand: {
          nombre: "Cari Salty Food",
          razonSocial: "INVERSIONES CARI, C.A.",
          rif: "J-50123456-7",
          ivaPct: 16,
          igtfPct: 0,
          anchoTicket: "80mm",
          pieTicket: "¡Gracias por preferirnos!",
        },
        codigo: "CARI-4821",
        createdAt: "2026-11-29T16:30:00.000Z",
        tipo: "delivery",
        estado: "pagado",
        cliente: "Ana & Luis",
        direccion: "Av. Bolívar <Piso 2>",
        lines: [{ title: "Pepito Mixto", qty: 2, price: 8.5, notes: "Sin cebolla" }],
        totalUsd: 17,
        totalBs: 8500,
        tasaBcv: 500,
        usdtAmount: 16.2,
        metodoLabel: "Binance Pay",
        pagoReferencia: "998877",
      },
      "ticket",
    );

    expect(html).toContain("INVERSIONES CARI, C.A.");
    expect(html).toContain("RIF: J-50123456-7");
    expect(html).toContain("NOTA DE ENTREGA / RECIBO");
    expect(html).toContain("DOCUMENTO NO FISCAL");
    expect(html).toContain("CARI-4821");
    expect(html).toContain("Ana &amp; Luis");
    expect(html).toContain("Av. Bolívar &lt;Piso 2&gt;");
    expect(html).toContain("2x Pepito Mixto");
    expect(html).toContain("BI G16%");
    expect(html).toContain("IVA 16%");
    expect(html).toContain("TOTAL Bs");
    expect(html).toContain("REF. USD");
    expect(html).toContain("TASA BCV APLICADA");
    expect(html).toContain("16.20 USDT");
    expect(html).toContain("*** PAGADO ***");
    expect(html).toContain("Binance Pay");
    expect(html).toContain("¡Gracias por preferirnos!");
  });

  it("supports 58mm paper width and Pre-cuenta title when unpaid", () => {
    const html = buildTicketHtml(
      {
        brand: { anchoTicket: "58mm" },
        codigo: "CARI-4823",
        createdAt: "2026-11-29T16:30:00.000Z",
        estado: "en_preparacion",
        lines: [{ title: "Burger", qty: 1, price: 6 }],
        totalUsd: 6,
      },
      "ticket",
    );

    expect(html).toContain("size: 58mm auto");
    expect(html).toContain("PRE-CUENTA");
    expect(html).toContain("PENDIENTE DE COBRO");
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

    expect(html).toContain("COMANDA DE COCINA");
    expect(html).toContain("Mesa 4");
    expect(html).toContain("3x");
    expect(html).toContain("Bien cocida");
    expect(html).not.toContain("TOTAL Bs");
    expect(html).not.toContain("TOTAL USD");
  });

  it("prints modifier labels when notes do not already include them", () => {
    expect(printableLineNotes({ notes: "Sin cebolla", modificadoresLabels: ["Extra queso"] })).toBe(
      "Extra queso · Sin cebolla",
    );
    expect(printableLineNotes({ notes: "Extra queso · Sin cebolla", modificadoresLabels: ["Extra queso"] })).toBe(
      "Extra queso · Sin cebolla",
    );
    const html = buildTicketHtml(
      {
        codigo: "CARI-4824",
        createdAt: "2026-11-29T16:30:00.000Z",
        lines: [{ title: "Burger", qty: 1, notes: "Sin cebolla", modificadoresLabels: ["Extra queso"] }],
        totalUsd: 6,
      },
      "comanda",
    );
    expect(html).toContain("Extra queso");
    expect(html).toContain("Sin cebolla");
  });

  it("renders Corte X (parcial) and Cierre Z (definitivo) thermal arqueo tickets", () => {
    const corteX = buildArqueoTicketHtml({
      tipo: "X",
      brand: { nombre: "Mi Local", rif: "J-12345678-9", anchoTicket: "80mm" },
      abiertoAt: "2027-01-01T14:00:00.000Z",
      abiertoPor: "Ana",
      fondoUsd: 20,
      fondoVes: 0,
      ventasUsd: 100,
      totalPedidos: 8,
      totalEsperadoUsd: 120,
      totalContadoUsd: 120,
      diferenciaUsd: 0,
      tasaBcv: 500,
      lines: [
        { label: "Efectivo USD", moneda: "USD", esperado: 70, contado: 70, count: 4 },
        { label: "Pago Móvil", moneda: "USD", esperado: 50, contado: 50, count: 4 },
      ],
    });
    expect(corteX).toContain("CORTE X");
    expect(corteX).toContain("CUADRADO ($0.00)");
    expect(corteX).toContain("Efectivo USD (4)");
    expect(corteX).toContain("DOCUMENTO NO FISCAL");

    const cierreZ = buildArqueoTicketHtml({
      tipo: "Z",
      brand: { nombre: "Mi Local", anchoTicket: "58mm" },
      abiertoAt: "2027-01-01T14:00:00.000Z",
      cerradoAt: "2027-01-01T22:00:00.000Z",
      abiertoPor: "Ana",
      cerradoPor: "Luis",
      fondoUsd: 20,
      fondoVes: 500,
      ventasUsd: 150,
      totalEsperadoUsd: 170,
      totalContadoUsd: 168.5,
      diferenciaUsd: -1.5,
      notas: "Faltante menor",
      lines: [{ label: "Efectivo USD", moneda: "USD", esperado: 100, contado: 98.5 }],
    });
    expect(cierreZ).toContain("CIERRE Z");
    expect(cierreZ).toContain("size: 58mm auto");
    expect(cierreZ).toContain("FALTANTE -$1.50");
    expect(cierreZ).toContain("Faltante menor");
    expect(cierreZ).toContain("Luis");
  });
});
