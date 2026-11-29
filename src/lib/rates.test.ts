import { describe, expect, it } from "vitest";
import {
  isRateCurrent,
  parseBcvRate,
  parseBinanceP2pMedian,
  parseDolarApiRate,
  parseVesNumber,
  todayCaracas,
} from "./rates";
import { formatVes, toVes, resolveBsTotal } from "./money";
import { buildWhatsAppMessage } from "./whatsapp";

const SAMPLE_HTML = [
  "<html><body>",
  '<div class="row recuadrotsmc">',
  '  <div class="col-sm-6 col-xs-6"><span> RUB</span></div>',
  '  <div class="col-sm-6 col-xs-6 centrado textp"><strong class="strong-tb"> 9,25070948</strong></div>',
  "</div>",
  '<div id="dolar" class="col-sm-12 col-xs-12 ">',
  '  <div class="field-content">',
  '    <div class="row recuadrotsmc">',
  '      <div class="col-sm-6 col-xs-6"><span> USD</span></div>',
  '      <div class="col-sm-6 col-xs-6 centrado textp"> <strong class="strong-tb">757,54060000</strong> </div>',
  "    </div>",
  "  </div>",
  "</div>",
  '<div class="pull-right dinpro center">',
  'Fecha Valor: <span class="date-display-single" property="dc:date" datatype="xsd:dateTime" content="2026-08-10T00:00:00-04:00">Lunes, 10 Agosto  2026</span>',
  "</div>",
  "</body></html>",
].join("\n");

describe("parseVesNumber", () => {
  it("parses BCV comma-decimal format", () => {
    expect(parseVesNumber("757,54060000")).toBe(757.5406);
  });

  it("parses thousands separators", () => {
    expect(parseVesNumber("1.234,56")).toBe(1234.56);
  });

  it("parses plain dot-decimal", () => {
    expect(parseVesNumber("36.52")).toBe(36.52);
  });

  it("returns NaN for garbage", () => {
    expect(Number.isNaN(parseVesNumber("abc"))).toBe(true);
  });
});

describe("parseBcvRate", () => {
  it("extracts USD rate and date from BCV homepage", () => {
    const rate = parseBcvRate(SAMPLE_HTML);
    expect(rate).not.toBeNull();
    expect(rate!.tasa).toBeCloseTo(757.5406, 4);
    expect(rate!.fecha).toBe("2026-08-10");
  });

  it("falls back to today when date is missing", () => {
    const noDate = SAMPLE_HTML.replace(
      /<span[^>]*class="date-display-single"[^>]*content="[^"]*"[^>]*>[^<]*<\/span>/,
      "",
    );
    const rate = parseBcvRate(noDate);
    expect(rate).not.toBeNull();
    expect(rate!.fecha).toBe(todayCaracas());
  });

  it("returns null when the dolar block is missing", () => {
    const stripped = SAMPLE_HTML.replace(/id="dolar"/, 'id="euro"');
    expect(parseBcvRate(stripped)).toBeNull();
  });
});

describe("isRateCurrent", () => {
  it("treats today and future BCV Fecha Valor dates as current", () => {
    expect(isRateCurrent("2026-11-28", "2026-11-28")).toBe(true);
    expect(isRateCurrent("2026-11-30", "2026-11-28")).toBe(true);
    expect(isRateCurrent("2026-11-27", "2026-11-28")).toBe(false);
  });
});

describe("USDT rate parsers", () => {
  it("computes median from non-promoted Binance P2P ads", () => {
    const sample = {
      data: [
        { privilegeDesc: "Promoted", adv: { price: "1200.00" } },
        { adv: { price: "945.50" } },
        { adv: { price: "950.00" } },
        { adv: { price: "952.00" } },
        { adv: { price: "999.00" } },
      ],
    };
    expect(parseBinanceP2pMedian(sample)).toBe(951);
    expect(parseBinanceP2pMedian({ data: [] })).toBeNull();
  });

  it("parses DolarApi paralelo promedio", () => {
    expect(parseDolarApiRate({ promedio: 948.25 })).toBe(948.25);
    expect(parseDolarApiRate({ promedio: 0 })).toBeNull();
  });
});

describe("money helpers", () => {
  it("formats VES with es-VE grouping", () => {
    expect(formatVes(757.54)).toBe("757,54");
    expect(formatVes(1234567.5)).toBe("1.234.567,50");
  });

  it("converts USD to VES rounding to 2 decimals", () => {
    expect(toVes(10, 757.5406)).toBe(7575.41);
    expect(toVes(2.5, 36.52)).toBe(91.3);
  });

  it("quotes today's BCV rate and falls back to the stored Bs total", () => {
    expect(resolveBsTotal(5.5, 757.54)).toBe(4166.47);
    expect(resolveBsTotal(5.5, null, 4000)).toBe(4000);
    expect(resolveBsTotal(5.5, 0, 4000)).toBe(4000);
    expect(resolveBsTotal(5.5)).toBeNull();
  });
});

describe("whatsapp with Bs total", () => {
  const lines = [
    { id: "cari", title: "Cari", price: 10, qty: 2 },
    { id: "tequenos", title: "Tequeños", price: 5, qty: 1 },
  ];

  it("includes Bs equivalent and BCV rate when usdVes is provided", () => {
    const msg = buildWhatsAppMessage(lines, { usdVes: 757.5406 });
    expect(msg).toContain("Total estimado: 25,00$ (≈ 18.938,52 Bs)");
    expect(msg).toContain("Tasa BCV: 757,54 Bs/USD");
  });

  it("keeps plain USD total when usdVes is absent", () => {
    const msg = buildWhatsAppMessage(lines);
    expect(msg).toContain("Total estimado: 25,00$");
    expect(msg).not.toContain("Tasa BCV");
  });
});
