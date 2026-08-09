import type { ImageMetadata } from "astro";

const modules = import.meta.glob<ImageMetadata>("/src/assets/media/*.{jpg,png,webp,avif}", {
  eager: true,
  import: "default",
});

/**
 * Maps public-style keys (`/media/<file>`) to the bundled asset in `src/assets/media`.
 * Fallback image strings from `site_content` / components keep working while
 * astro:assets generates optimized variants.
 */
export const LOCAL_MEDIA: Record<string, ImageMetadata> = {};
for (const [path, mod] of Object.entries(modules)) {
  const name = path.split("/").pop();
  if (name) LOCAL_MEDIA[`/media/${name}`] = mod;
}

export function isRemoteImage(src: string): boolean {
  return src.startsWith("http://") || src.startsWith("https://");
}
