import { describe, expect, it } from "vitest";
import { resolveItemImage } from "./catalog";

describe("resolveItemImage", () => {
  it("prefers the attached media library photo over a local placeholder", () => {
    expect(
      resolveItemImage({
        imagen_url: "/media/bebida-refresco.png",
        media_assets: { public_url: "https://cdn.example/menu-media/refresco-350.webp" },
      }),
    ).toBe("https://cdn.example/menu-media/refresco-350.webp");
  });

  it("accepts a one-element media embed from Supabase", () => {
    expect(
      resolveItemImage({
        imagen_url: "/media/bebida-refresco.png",
        media_assets: [{ public_url: "https://cdn.example/menu-media/refresco-1lt.webp" }],
      }),
    ).toBe("https://cdn.example/menu-media/refresco-1lt.webp");
  });

  it("falls back to imagen_url when nothing is attached", () => {
    expect(resolveItemImage({ imagen_url: "/media/food-1.jpg", media_assets: null })).toBe(
      "/media/food-1.jpg",
    );
  });
});
