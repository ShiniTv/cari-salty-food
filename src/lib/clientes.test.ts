import { describe, expect, it } from "vitest";
import { normalizeTelefono } from "./clientes";

describe("ficha de cliente", () => {
  it("junta el mismo teléfono aunque cambien los espacios", () => {
    expect(normalizeTelefono("0424 111 2233")).toBe("04241112233");
    expect(normalizeTelefono("04241112233")).toBe("04241112233");
  });

  it("rechaza un teléfono corto o vacío", () => {
    expect(normalizeTelefono("123")).toBeNull();
    expect(normalizeTelefono("")).toBeNull();
    expect(normalizeTelefono(null)).toBeNull();
  });
});
