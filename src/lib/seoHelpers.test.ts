import { describe, expect, it } from "vitest";
import { safeJsonLd } from "./jsonLd";
import { resolveSiteOrigin } from "./siteUrl";

describe("safeJsonLd", () => {
  it("escapes script-breaking characters and line separators", () => {
    const out = safeJsonLd({
      name: '</script><script>alert("xss")</script> & \u2028\u2029',
    });
    expect(out).not.toContain("</script>");
    expect(out).not.toContain("<");
    expect(out).not.toContain(">");
    expect(out).not.toContain("&");
    expect(out).toContain("\\u003c/script\\u003e");
    expect(out).toContain("\\u2028");
    expect(out).toContain("\\u2029");
    expect(JSON.parse(out).name).toBe('</script><script>alert("xss")</script> & \u2028\u2029');
  });
});

describe("resolveSiteOrigin", () => {
  it("falls back to request url origin when PUBLIC_SITE_URL is unset", () => {
    const origin = resolveSiteOrigin(new URL("https://cari-five.vercel.app/menu"));
    expect(origin).toBe("https://cari-five.vercel.app");
  });
});
