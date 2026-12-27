import { describe, expect, it } from "vitest";
import { mismoTelefono, normalizeTelefono, pareceTelefono, telefonoWhatsApp } from "./clientes";

describe("ficha de cliente", () => {
  it("junta el mismo teléfono aunque cambien los espacios", () => {
    expect(normalizeTelefono("0424 111 2233")).toBe("04241112233");
    expect(normalizeTelefono("04241112233")).toBe("04241112233");
  });

  it("junta el prefijo 58 con el número local", () => {
    expect(normalizeTelefono("584241112233")).toBe("04241112233");
    expect(normalizeTelefono("+58 424 111 2233")).toBe("04241112233");
    expect(normalizeTelefono("4241112233")).toBe("04241112233");
    expect(mismoTelefono("584261234567", "0426 123 4567")).toBe(true);
    expect(telefonoWhatsApp("04241112233")).toBe("584241112233");
  });

  it("rechaza un teléfono corto o vacío", () => {
    expect(normalizeTelefono("123")).toBeNull();
    expect(normalizeTelefono("")).toBeNull();
    expect(normalizeTelefono(null)).toBeNull();
  });

  it("reconoce el mismo número aunque el pedido lo haya guardado con espacios", () => {
    expect(mismoTelefono("0426 123 4567", "04261234567")).toBe(true);
    expect(mismoTelefono("04261234567", "04243312500")).toBe(false);
  });

  it("distingue un teléfono de un nombre o un código", () => {
    expect(pareceTelefono("0412-0000000")).toBe(true);
    expect(pareceTelefono("Alexis")).toBe(false);
    expect(pareceTelefono("CARI-NL79")).toBe(false);
    expect(pareceTelefono("123")).toBe(false);
  });
});
