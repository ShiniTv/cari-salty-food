import type { APIRoute } from "astro";
import { createHash } from "node:crypto";
import { z } from "zod";
import {
  installationAdmin,
  installationDbError,
  installationJson as json,
  readInstallationBody,
} from "../../../lib/installationApi";
import { CATALOGO_CSV_HEADERS, CATALOGO_CSV_MAX_CHARS, parseCatalogoCsv } from "../../../lib/catalogoCsv";
import { buildCsv } from "../../../lib/csv";
import { logError } from "../../../lib/observability";
import type { Json } from "../../../lib/supabase/database.types";

const schema = z.discriminatedUnion("accion", [
  z.object({ accion: z.literal("validar"), csv: z.string().min(1).max(CATALOGO_CSV_MAX_CHARS) }).strict(),
  z
    .object({
      accion: z.literal("importar"),
      csv: z.string().min(1).max(CATALOGO_CSV_MAX_CHARS),
      clave: z.string().regex(/^[A-Za-z0-9_-]{8,128}$/),
    })
    .strict(),
]);

export const GET: APIRoute = async ({ request }) => {
  const admin = await installationAdmin(request);
  if (!admin.ok) return admin.response;
  return new Response(buildCsv(CATALOGO_CSV_HEADERS, []), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="plantilla-catalogo.csv"',
      "Cache-Control": "no-store",
    },
  });
};

export const POST: APIRoute = async ({ request }) => {
  try {
    const admin = await installationAdmin(request);
    if (!admin.ok) return admin.response;
    const body = await readInstallationBody(request, 3_000_000);
    if (!body.ok) return body.response;
    const parsed = schema.safeParse(body.data);
    if (!parsed.success) return json({ ok: false, error: "Archivo CSV inválido o demasiado grande" }, 400);

    const catalog = parseCatalogoCsv(parsed.data.csv);
    if (!catalog.ok) {
      return json(
        { ok: false, error: "Corregí los errores del archivo antes de importar", errores: catalog.errores },
        422,
      );
    }
    if (parsed.data.accion === "validar") {
      return json({ ok: true, filas: catalog.filas });
    }

    const hash = createHash("sha256").update(JSON.stringify(catalog.filas)).digest("hex");
    const { data, error } = await admin.db.rpc("catalogo_importar", {
      p_actor: admin.userId,
      p_filas: catalog.filas as unknown as Json,
      p_clave: parsed.data.clave,
      p_hash: hash,
    });
    if (error) return installationDbError(error, "No pudimos importar el catálogo");
    return json(data);
  } catch (error) {
    logError("api.gm.catalogo-importar", error);
    return json({ ok: false, error: "No pudimos importar el catálogo" }, 500);
  }
};
