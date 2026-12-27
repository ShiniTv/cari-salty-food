import type { ImageMetadata } from "astro";
import { NEUTRAL_IMAGE } from "./installation";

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

/** Resolve a `/media/...` key to the bundled asset key (extension fallbacks). */
export function resolveMediaKey(src?: string | null): string | undefined {
  if (!src) return undefined;
  if (isRemoteImage(src)) return src;
  if (LOCAL_MEDIA[src]) return src;
  const m = src.match(/^(.*?)(\.[a-z0-9]+)?$/i);
  if (m) {
    const base = m[1];
    for (const ext of EXT_FALLBACKS) {
      const key = `${base}${ext}`;
      if (LOCAL_MEDIA[key]) return key;
    }
  }
  return src;
}

/** Resolve a `/media/...` key (or remote/blob/data URL) to a browser-ready src. */
export function resolveMediaSrc(src?: string | null): string | undefined {
  if (!src) return undefined;
  if (isRemoteImage(src) || src.startsWith("blob:") || src.startsWith("data:")) return src;
  if (src === NEUTRAL_IMAGE) return NEUTRAL_IMAGE;

  const key = resolveMediaKey(src);
  if (key && LOCAL_MEDIA[key]?.src) return LOCAL_MEDIA[key].src;
  return undefined;
}

export function isRemoteImage(src: string): boolean {
  return src.startsWith("http://") || src.startsWith("https://");
}
