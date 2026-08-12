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

const EXT_FALLBACKS = [".jpg", ".jpeg", ".png", ".webp", ".avif"] as const;

/** Resolve a `/media/...` key (or remote URL) to a browser-ready src. */
export function resolveMediaSrc(src?: string | null): string | undefined {
  if (!src) return undefined;
  if (isRemoteImage(src)) return src;

  const direct = LOCAL_MEDIA[src];
  if (direct?.src) return direct.src;

  // Menu may point at `.jpg` while only `.webp`/`.avif` exist on disk.
  const m = src.match(/^(.*?)(\.[a-z0-9]+)?$/i);
  if (m) {
    const base = m[1];
    for (const ext of EXT_FALLBACKS) {
      const hit = LOCAL_MEDIA[`${base}${ext}`];
      if (hit?.src) return hit.src;
    }
  }
  return undefined;
}

export function isRemoteImage(src: string): boolean {
  return src.startsWith("http://") || src.startsWith("https://");
}
