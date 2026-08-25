/**
 * Magic-byte sniffing for payment proof uploads.
 * Do not trust client-provided MIME types alone.
 */

export type AllowedProofMime = "image/jpeg" | "image/png" | "image/webp" | "application/pdf";

const JPEG = [0xff, 0xd8, 0xff];
const PNG = [0x89, 0x50, 0x4e, 0x47];
const PDF = [0x25, 0x50, 0x44, 0x46]; // %PDF

function startsWith(buf: Uint8Array, sig: number[]): boolean {
  if (buf.length < sig.length) return false;
  return sig.every((b, i) => buf[i] === b);
}

/** RIFF....WEBP */
function isWebp(buf: Uint8Array): boolean {
  if (buf.length < 12) return false;
  const riff = buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46;
  const webp = buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50;
  return riff && webp;
}

/**
 * Returns the detected MIME if the buffer matches an allowed proof format, else null.
 */
export function sniffProofMime(buf: Uint8Array): AllowedProofMime | null {
  if (startsWith(buf, JPEG)) return "image/jpeg";
  if (startsWith(buf, PNG)) return "image/png";
  if (isWebp(buf)) return "image/webp";
  if (startsWith(buf, PDF)) return "application/pdf";
  return null;
}

export function extForMime(mime: AllowedProofMime): string {
  switch (mime) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "application/pdf":
      return "pdf";
  }
}
