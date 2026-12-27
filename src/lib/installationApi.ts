import { authorizeStaff } from "./staffAuth";
import { createServiceClient } from "./supabase/client";
import { respuestaErrorOperacion, type DbError } from "./operaciones";

export function installationJson(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export async function installationAdmin(request: Request) {
  const auth = await authorizeStaff(request, ["gm"]);
  if (!auth.ok) {
    return { ok: false as const, response: installationJson({ ok: false, error: auth.error }, auth.status) };
  }
  const db = createServiceClient();
  if (!db) {
    return {
      ok: false as const,
      response: installationJson({ ok: false, error: "Backend no configurado" }, 503),
    };
  }
  return { ok: true as const, db, userId: auth.userId };
}

export async function readInstallationBody(request: Request, maxBytes = 64_000): Promise<
  { ok: true; data: unknown } | { ok: false; response: Response }
> {
  const length = Number(request.headers.get("content-length") || 0);
  if (length > maxBytes) {
    return { ok: false, response: installationJson({ ok: false, error: "Los datos son demasiado grandes" }, 413) };
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).length > maxBytes) {
    return { ok: false, response: installationJson({ ok: false, error: "Los datos son demasiado grandes" }, 413) };
  }
  try {
    return { ok: true, data: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, response: installationJson({ ok: false, error: "Datos inválidos" }, 400) };
  }
}

export function installationDbError(error: DbError, message: string): Response {
  return respuestaErrorOperacion(error, message, 500);
}
