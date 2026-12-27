import type { APIContext } from "astro";
import { createServiceClient } from "./supabase/client";
import { authorizeStaff, bearerToken } from "./staffAuth";
import { deploymentRequestsClean, type InstallationContext } from "./installation";
import { logError } from "./observability";

export const PREVIEW_COOKIE = "vista_previa_negocio";

export type InstallationState = {
  clean: boolean;
  published: boolean;
  unavailable: boolean;
  dbClean: boolean;
};

const KNOWN_CLEAN = Symbol.for("app.installation.knownClean");
type Host = typeof globalThis & { [KNOWN_CLEAN]?: boolean };

function missingTable(error: { code?: string; message?: string }): boolean {
  return error.code === "42P01" || error.code === "PGRST205";
}

export async function getInstallationState(): Promise<InstallationState> {
  const requested = deploymentRequestsClean();
  const host = globalThis as Host;
  const fallbackClean = requested || Boolean(host[KNOWN_CLEAN]);

  try {
    const db = createServiceClient();
    if (!db) {
      return { clean: fallbackClean, published: !fallbackClean, unavailable: fallbackClean, dbClean: false };
    }
    const { data, error } = await db
      .from("instalacion")
      .select("modo, publicado_at")
      .eq("id", true)
      .maybeSingle();

    if (error) {
      if (missingTable(error) && !fallbackClean) {
        // Compatibilidad durante el despliegue del negocio original.
        return { clean: false, published: true, unavailable: false, dbClean: false };
      }
      throw new Error(error.message);
    }
    if (!data) {
      if (fallbackClean) return { clean: true, published: false, unavailable: true, dbClean: false };
      return { clean: false, published: true, unavailable: false, dbClean: false };
    }

    const dbClean = data.modo === "clean";
    if (dbClean) host[KNOWN_CLEAN] = true;
    const clean = requested || dbClean;
    if (!clean) return { clean: false, published: true, unavailable: false, dbClean: false };

    // Un despliegue limpio conectado por error a una base original permanece cerrado.
    return {
      clean: true,
      published: dbClean && Boolean(data.publicado_at),
      unavailable: !dbClean,
      dbClean,
    };
  } catch (error) {
    logError("instalacion.estado", error instanceof Error ? error : new Error(String(error)));
    if (fallbackClean) {
      return { clean: true, published: false, unavailable: true, dbClean: Boolean(host[KNOWN_CLEAN]) };
    }
    return { clean: false, published: true, unavailable: false, dbClean: false };
  }
}

function cookieFromRequest(request: Request, name: string): string | null {
  const raw = request.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

function requestWithToken(token: string): Request {
  return new Request("http://localhost/", { headers: { Authorization: `Bearer ${token}` } });
}

/** Verifica en el servidor que quien solicita la vista previa sea un GM con MFA. */
export async function getPreviewAdmin(request: Request): Promise<string | null> {
  const bearer = bearerToken(request);
  const token = bearer || cookieFromRequest(request, PREVIEW_COOKIE);
  if (!token) return null;
  const auth = await authorizeStaff(requestWithToken(token), ["gm"]);
  return auth.ok ? auth.userId : null;
}

export async function getStaffFromRequest(request: Request): Promise<boolean> {
  const token = bearerToken(request);
  if (!token) return false;
  const auth = await authorizeStaff(requestWithToken(token), ["gm", "recepcion", "cocina", "mesero", "repartidor"]);
  return auth.ok;
}

function matches(path: string, base: string): boolean {
  return path === base || path.startsWith(base + "/");
}

export function isStaffPath(path: string): boolean {
  return ["/gm", "/admin", "/staff", "/pos", "/cocina", "/salon", "/reparto"].some((p) => matches(path, p));
}

export function allowedBeforePublication(path: string, method: string): boolean {
  if (isStaffPath(path)) return true;
  if (
    path.startsWith("/api/gm/") ||
    path.startsWith("/api/pos/") ||
    path.startsWith("/api/reparto/") ||
    path.startsWith("/api/cron/") ||
    path === "/api/health" ||
    path === "/api/tasa" ||
    path === "/api/instalacion/preview" ||
    path === "/robots.txt" ||
    path === "/sitemap.xml" ||
    path === "/app.webmanifest" ||
    path === "/en-preparacion"
  ) {
    return true;
  }
  if (
    (method === "GET" || method === "HEAD") &&
    (path.startsWith("/_astro/") || path.startsWith("/_image") || path.startsWith("/@") || path.startsWith("/src/") || path.startsWith("/node_modules/"))
  ) {
    return true;
  }
  return false;
}

const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Robots-Tag": "noindex, nofollow",
  Vary: "Cookie, Authorization",
};

export function withPrivateHeaders(response: Response): Response {
  try {
    for (const [k, v] of Object.entries(PRIVATE_HEADERS)) response.headers.set(k, v);
    return response;
  } catch {
    const copy = new Response(response.body, response);
    for (const [k, v] of Object.entries(PRIVATE_HEADERS)) copy.headers.set(k, v);
    return copy;
  }
}

export function unpublishedResponse(unavailable = false): Response {
  return new Response(
    JSON.stringify({
      ok: false,
      error: unavailable
        ? "No pudimos verificar el estado del negocio. Intentá de nuevo."
        : "El negocio todavía no está publicado.",
      code: unavailable ? "instalacion_no_disponible" : "negocio_no_publicado",
    }),
    {
      status: 503,
      headers: { "Content-Type": "application/json", ...PRIVATE_HEADERS },
    },
  );
}

function closedPage(unavailable: boolean): Response {
  const title = unavailable ? "Servicio no disponible temporalmente" : "Estamos preparando nuestro sitio";
  const text = unavailable
    ? "Intentá de nuevo en unos minutos."
    : "Volvé pronto para ver el menú y hacer tu pedido.";
  const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${title}</title>
<link rel="icon" type="image/svg+xml" href="/neutral-icon.svg">
<style>
:root{--bg:#0a0a0a;--fg:#f5f5f5;--muted:#a1a1a6;--border:#333;--radius:.5rem}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--fg);font-family:system-ui,sans-serif}
main{max-width:32rem;padding:2rem;text-align:center}h1{font-size:1.8rem}p{color:var(--muted);line-height:1.6}
a{display:inline-block;margin-top:1rem;padding:.75rem 1rem;border:1px solid var(--border);border-radius:var(--radius);color:var(--fg);text-decoration:none}
</style></head><body><main><h1>${title}</h1><p>${text}</p>
<a href="/gm?tab=instalacion">Acceso del personal</a></main></body></html>`;
  return new Response(html, {
    status: 503,
    headers: { "Content-Type": "text/html; charset=utf-8", ...PRIVATE_HEADERS },
  });
}

type GateContext = Pick<APIContext, "url" | "request">;

export async function runInstallationGate(
  context: GateContext,
  installation: InstallationContext,
  next: () => Promise<Response>,
): Promise<Response> {
  const path = context.url.pathname;
  const state = await getInstallationState();
  installation.clean = state.clean;
  if (!state.clean) return next();

  if (state.published) return next();

  const method = context.request.method.toUpperCase();
  const admin = state.unavailable ? null : await getPreviewAdmin(context.request);
  if (admin) {
    installation.preview = true;
    return withPrivateHeaders(await next());
  }

  if (path === "/api/catalog" && (method === "GET" || method === "HEAD")) {
    // El endpoint devuelve solo la marca cuando no hay una sesión de personal.
    return withPrivateHeaders(await next());
  }

  if (allowedBeforePublication(path, method)) {
    return withPrivateHeaders(await next());
  }

  if (path.startsWith("/api/")) return unpublishedResponse(state.unavailable);
  return closedPage(state.unavailable);
}

/** Comprobación adicional dentro de los endpoints que crean pedidos. */
export async function checkOrderPublication(
  request: Request,
  staff?: { userId: string; role: string },
): Promise<{ blocked: Response | null; previewAdmin: string | null }> {
  const state = await getInstallationState();
  if (!state.clean || state.published) return { blocked: null, previewAdmin: null };
  if (state.unavailable) return { blocked: unpublishedResponse(true), previewAdmin: null };

  const admin = staff ? (staff.role === "gm" ? staff.userId : null) : await getPreviewAdmin(request);
  if (admin) return { blocked: null, previewAdmin: admin };
  return { blocked: unpublishedResponse(false), previewAdmin: null };
}
