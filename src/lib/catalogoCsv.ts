import { z } from "zod";

export const CATALOGO_CSV_HEADERS = [
  "titulo",
  "categoria",
  "precio",
  "descripcion",
  "imagen_url",
  "stock",
  "disponible",
  "destacado",
  "nuevo",
  "orden",
] as const;

export const CATALOGO_CSV_MAX_CHARS = 1_000_000;

export const catalogoFilaSchema = z
  .object({
    titulo: z.string().trim().min(1, "Falta el título").max(300),
    categoria: z.string().trim().min(1, "Falta la categoría").max(80),
    precio: z.number().finite().min(0).max(1_000_000),
    descripcion: z.string().trim().max(5000).nullable(),
    imagen_url: z
      .string()
      .max(4000)
      .refine((v) => {
        try {
          const url = new URL(v);
          return url.protocol === "https:" && !url.username && !url.password;
        } catch {
          return false;
        }
      }, "La imagen debe ser una URL https")
      .nullable(),
    stock: z.number().int().min(0).max(1_000_000).nullable(),
    disponible: z.boolean(),
    destacado: z.boolean(),
    nuevo: z.boolean(),
    orden: z.number().int().min(0).max(1_000_000).nullable(),
  })
  .strict();

export type CatalogoFila = z.infer<typeof catalogoFilaSchema>;
export type CatalogoCsvResult =
  | { ok: true; filas: CatalogoFila[] }
  | { ok: false; errores: string[] };

type CsvRecord = { cells: string[]; line: number };

function parseRecords(input: string, delimiter: string): CsvRecord[] {
  const records: CsvRecord[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let closed = false;
  let line = 1;
  let startLine = 1;

  const finishRecord = () => {
    cells.push(cell);
    if (cells.some((c) => c.trim() !== "")) records.push({ cells, line: startLine });
    cells = [];
    cell = "";
    closed = false;
  };

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else {
        cell += ch;
        if (ch === "\n" || (ch === "\r" && input[i + 1] !== "\n")) line++;
      }
      continue;
    }
    if (ch === delimiter) {
      cells.push(cell);
      cell = "";
      closed = false;
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && input[i + 1] === "\n") i++;
      finishRecord();
      line++;
      startLine = line;
    } else if (ch === '"') {
      if (cell !== "" || closed) throw new Error(`Línea ${line}: comillas inválidas`);
      quoted = true;
    } else {
      if (closed) throw new Error(`Línea ${line}: hay texto después de las comillas`);
      cell += ch;
    }
    if (records.length > 501) throw new Error("El archivo admite hasta 500 productos");
  }
  if (quoted) throw new Error(`Línea ${startLine}: falta cerrar las comillas`);
  finishRecord();
  return records;
}

function normalizeHeader(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function parseBoolean(value: string, fallback: boolean): boolean | string {
  const v = value.trim().toLowerCase();
  if (!v) return fallback;
  if (["1", "si", "sí", "true", "verdadero", "yes"].includes(v)) return true;
  if (["0", "no", "false", "falso"].includes(v)) return false;
  return value;
}

function parseInteger(value: string): number | null | string {
  if (!value) return null;
  return /^\d+$/.test(value) ? Number(value) : value;
}

/** Lee y valida todo el archivo. Los identificadores del archivo se ignoran. */
export function parseCatalogoCsv(input: string): CatalogoCsvResult {
  if (input.length > CATALOGO_CSV_MAX_CHARS) {
    return { ok: false, errores: ["El archivo es demasiado grande"] };
  }
  const text = input.replace(/^\uFEFF/, "");
  const firstLine = text.split(/\r\n|\r|\n/, 1)[0] ?? "";
  const delimiter =
    (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";

  let records: CsvRecord[];
  try {
    records = parseRecords(text, delimiter);
  } catch (error) {
    return { ok: false, errores: [error instanceof Error ? error.message : "CSV inválido"] };
  }
  if (records.length < 2) {
    return { ok: false, errores: ["El archivo debe incluir los encabezados y al menos un producto"] };
  }
  if (records.length - 1 > 500) {
    return { ok: false, errores: ["El archivo admite hasta 500 productos"] };
  }

  const headers = records[0].cells.map(normalizeHeader);
  const allowed = new Set<string>([...CATALOGO_CSV_HEADERS, "id"]);
  const errors: string[] = [];
  for (const required of ["titulo", "categoria", "precio"]) {
    if (!headers.includes(required)) errors.push(`Falta la columna ${required}`);
  }
  const seen = new Set<string>();
  for (const h of headers) {
    if (!allowed.has(h)) errors.push(`Columna desconocida: ${h || "(vacía)"}`);
    if (seen.has(h)) errors.push(`Columna repetida: ${h}`);
    seen.add(h);
  }
  if (errors.length) return { ok: false, errores: errors };

  const filas: CatalogoFila[] = [];
  for (const record of records.slice(1)) {
    if (record.cells.length !== headers.length) {
      errors.push(`Línea ${record.line}: se esperaban ${headers.length} columnas y hay ${record.cells.length}`);
    } else {
      const get = (name: string) => {
        const index = headers.indexOf(name);
        return index < 0 ? "" : record.cells[index].trim();
      };
      const priceRaw = get("precio");
      const pricePattern = delimiter === ";" ? /^\d+(?:[.,]\d{1,2})?$/ : /^\d+(?:\.\d{1,2})?$/;
      const parsed = catalogoFilaSchema.safeParse({
        titulo: get("titulo"),
        categoria: get("categoria"),
        precio: pricePattern.test(priceRaw) ? Number(priceRaw.replace(",", ".")) : priceRaw,
        descripcion: get("descripcion") || null,
        imagen_url: get("imagen_url") || null,
        stock: parseInteger(get("stock")),
        disponible: parseBoolean(get("disponible"), true),
        destacado: parseBoolean(get("destacado"), false),
        nuevo: parseBoolean(get("nuevo"), false),
        orden: parseInteger(get("orden")),
      });
      if (parsed.success) {
        filas.push(parsed.data);
      } else {
        for (const issue of parsed.error.issues) {
          const field = issue.path.join(".");
          const hints: Record<string, string> = {
            precio: "indicá un precio entre 0 y 1000000 con hasta dos decimales",
            stock: "indicá un número entero entre 0 y 1000000",
            orden: "indicá un número entero entre 0 y 1000000",
            disponible: "usá si o no",
            destacado: "usá si o no",
            nuevo: "usá si o no",
          };
          const detail = hints[field] ?? (issue.code === "custom" || issue.message.startsWith("Falta")
            ? issue.message
            : "revisá el contenido y la longitud");
          errors.push(`Línea ${record.line}, ${field}: valor inválido (${detail})`);
        }
      }
    }
    if (errors.length >= 50) break;
  }
  return errors.length ? { ok: false, errores: errors.slice(0, 50) } : { ok: true, filas };
}
