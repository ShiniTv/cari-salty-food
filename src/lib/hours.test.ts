import { describe, expect, it } from "vitest";
import {
  formatHoursForCustomer,
  formatOpeningHours,
  getOpenStatus,
  parseOpeningHours,
  parseOpeningHoursParts,
} from "./hours";
import { sniffProofMime } from "./fileMagic";

describe("parseOpeningHours", () => {
  it("parses Mo-Su window", () => {
    const p = parseOpeningHours("Mo-Su 17:00-23:00");
    expect(p).not.toBeNull();
    expect(p!.days.size).toBe(7);
    expect(p!.openMin).toBe(17 * 60);
    expect(p!.closeMin).toBe(23 * 60);
  });

  it("returns null on garbage", () => {
    expect(parseOpeningHours("all day")).toBeNull();
  });

  it("round-trips editable parts", () => {
    const parts = parseOpeningHoursParts("Tu-Su 9:30-22:00");
    expect(parts).toEqual({ startDay: "Tu", endDay: "Su", openTime: "09:30", closeTime: "22:00" });
    expect(formatOpeningHours(parts!)).toBe("Tu-Su 09:30-22:00");
    expect(parseOpeningHoursParts("invalido")).toBeNull();
  });

  it("formats hours for customers", () => {
    expect(formatHoursForCustomer("Mo-Su 17:00-23:00")).toBe("todos los días, 17:00–23:00");
    expect(formatHoursForCustomer("Tu-Sa 09:30-22:00")).toBe("mar a sáb, 09:30–22:00");
    expect(formatHoursForCustomer("consulta")).toBe("consulta");
  });
});

describe("getOpenStatus", () => {
  it("honors manual close", () => {
    const s = getOpenStatus("Mo-Su 17:00-23:00", true);
    expect(s.open).toBe(false);
    expect(s.reason).toBe("closed_manual");
  });

  it("fails open on bad hours config", () => {
    const s = getOpenStatus("broken", false);
    expect(s.open).toBe(true);
    expect(s.reason).toBe("bad_config");
  });
});

describe("sniffProofMime", () => {
  it("detects jpeg", () => {
    expect(sniffProofMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
  });
  it("detects png", () => {
    expect(sniffProofMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]))).toBe("image/png");
  });
  it("detects pdf", () => {
    expect(sniffProofMime(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]))).toBe("application/pdf");
  });
  it("rejects unknown", () => {
    expect(sniffProofMime(new Uint8Array([0x00, 0x01, 0x02]))).toBeNull();
  });
});
