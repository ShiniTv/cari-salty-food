import { describe, expect, it } from "vitest";
import { validateMediaFile, MAX_MEDIA_BYTES } from "./mediaUpload";

describe("validateMediaFile", () => {
  it("accepts jpeg under limit", () => {
    expect(validateMediaFile({ type: "image/jpeg", size: 1024 })).toEqual({ ok: true, ext: "jpg" });
  });

  it("rejects bad mime", () => {
    const r = validateMediaFile({ type: "application/pdf", size: 100 });
    expect(r.ok).toBe(false);
  });

  it("rejects oversized", () => {
    const r = validateMediaFile({ type: "image/png", size: MAX_MEDIA_BYTES + 1 });
    expect(r.ok).toBe(false);
  });
});
