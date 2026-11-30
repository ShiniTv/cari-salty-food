/**
 * Serializes a JSON-LD object safely for inline `<script type="application/ld+json">`.
 * Escapes `<`, `>`, `&` and line separators so DB-backed strings can never break out
 * of the script tag and inject HTML/JS.
 */
export function safeJsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
