import { describe, expect, it } from "vitest";
import { generatePedidoCodigo } from "./orders";
import { maskPhoneLike, unifyNotFound } from "./portalPrivacy";

describe("portal privacy helpers", () => {
  it("masks phone to last 4 digits", () => {
    expect(maskPhoneLike("0426-0478368")).toBe("***8368");
    expect(maskPhoneLike("12")).toBe("***");
    expect(maskPhoneLike(null)).toBeNull();
  });

  it("codigo regex accepts CARI format", () => {
    expect(generatePedidoCodigo()).toMatch(/^CARI-[A-Z0-9]{4}$/);
    expect(unifyNotFound("bad")).toEqual({ status: 404, error: "Pedido no encontrado" });
    expect(unifyNotFound("CARI-AAAA")).toEqual({ status: 404, error: "Pedido no encontrado" });
  });
});
