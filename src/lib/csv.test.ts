import { describe, expect, it } from "vitest";
import { buildCsv, sanitizeCsvCell } from "./csv";

describe("csv export helpers", () => {
  it("quotes commas, quotes, and newlines per RFC 4180", () => {
    expect(sanitizeCsvCell('Burger "Doble", extra')).toBe('"Burger ""Doble"", extra"');
    expect(sanitizeCsvCell("Línea 1\nLínea 2")).toBe('"Línea 1\nLínea 2"');
  });

  it("neutralizes spreadsheet formula injection while keeping negative numbers", () => {
    expect(sanitizeCsvCell("=SUM(A1:A5)")).toBe("'=SUM(A1:A5)");
    expect(sanitizeCsvCell("+cmd|' /C calc'!A0")).toBe("'+cmd|' /C calc'!A0");
    expect(sanitizeCsvCell("-2.50")).toBe("-2.50");
  });

  it("prepends UTF-8 BOM and joins lines with CRLF", () => {
    const out = buildCsv(["Código", "Total"], [["CARI-1234", 12.5]]);
    expect(out.startsWith("\uFEFF")).toBe(true);
    expect(out).toBe("\uFEFFCódigo,Total\r\nCARI-1234,12.5\r\n");
  });
});
