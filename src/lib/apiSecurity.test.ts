import { describe, expect, it } from "vitest";
import { authorizeCron } from "./cronAuth";
import { sniffProofMime } from "./fileMagic";
import { isValidPedidoCodigo } from "./portalPrivacy";

describe("authorizeCron", () => {
  it("rejects when secret missing", () => {
    const r = authorizeCron(undefined, "Bearer x");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(503);
  });

  it("rejects bad bearer", () => {
    const r = authorizeCron("s3cret", "Bearer wrong");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(401);
  });

  it("accepts matching bearer", () => {
    expect(authorizeCron("s3cret", "Bearer s3cret").ok).toBe(true);
  });
});

describe("comprobante magic + codigo", () => {
  it("rejects spoofed mime without magic bytes", () => {
    expect(sniffProofMime(new TextEncoder().encode("not-an-image"))).toBeNull();
  });

  it("validates pedido codigo", () => {
    expect(isValidPedidoCodigo("CARI-A3F2")).toBe(true);
    expect(isValidPedidoCodigo("CARI-A3F2K9")).toBe(true);
    expect(isValidPedidoCodigo("cari-a3f2")).toBe(false);
    expect(isValidPedidoCodigo("HACK")).toBe(false);
  });
});
