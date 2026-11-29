/**
 * RFC 4180 CSV builder with UTF-8 BOM so Microsoft Excel on Windows opens Spanish
 * accents cleanly, plus spreadsheet formula-injection neutralization.
 */

const FORMULA_PREFIX = /^[=+\-@\t\r]/;
const PURE_NUMBER = /^-?\d+(?:\.\d+)?$/;

export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  // Prevent Excel/Sheets formula injection while preserving legitimate negative numbers
  if (FORMULA_PREFIX.test(text) && !PURE_NUMBER.test(text.trim())) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

export function buildCsv(headers: readonly string[], rows: readonly (readonly unknown[])[]): string {
  const headLine = headers.map(sanitizeCsvCell).join(",");
  const bodyLines = rows.map((row) => row.map(sanitizeCsvCell).join(","));
  return "\uFEFF" + [headLine, ...bodyLines].join("\r\n") + "\r\n";
}

export function downloadCsv(
  filename: string,
  headers: readonly string[],
  rows: readonly (readonly unknown[])[],
): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const csv = buildCsv(headers, rows);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  window.setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 500);
}
