const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
  "video/mp4": "mp4",
  "video/webm": "webm",
};

export const MAX_MEDIA_BYTES = 50 * 1024 * 1024;

export function mediaExtForMime(mime: string): string | null {
  return MIME_TO_EXT[mime] ?? null;
}

export function validateMediaFile(file: { type: string; size: number }): { ok: true; ext: string } | { ok: false; error: string } {
  const ext = mediaExtForMime(file.type);
  if (!ext) {
    return { ok: false, error: "Formato no permitido. Usá JPG, PNG, WebP, AVIF, MP4 o WebM." };
  }
  if (file.size > MAX_MEDIA_BYTES) {
    return { ok: false, error: "Archivo demasiado grande (máx 50MB)." };
  }
  return { ok: true, ext };
}
