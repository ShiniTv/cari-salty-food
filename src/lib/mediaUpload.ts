const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "video/mp4",
  "video/webm",
]);

export const MAX_MEDIA_BYTES = 50 * 1024 * 1024;

export function validateMediaFile(file: { type: string; size: number }): { ok: true } | { ok: false; error: string } {
  if (!ALLOWED_MIME.has(file.type)) {
    return { ok: false, error: "Formato no permitido. Usá JPG, PNG, WebP, AVIF, MP4 o WebM." };
  }
  if (file.size > MAX_MEDIA_BYTES) {
    return { ok: false, error: "Archivo demasiado grande (máx 50MB)." };
  }
  return { ok: true };
}
