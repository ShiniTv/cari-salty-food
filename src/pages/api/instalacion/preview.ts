import type { APIRoute } from "astro";
import { z } from "zod";
import { authorizeStaff, bearerToken } from "../../../lib/staffAuth";
import { decodeJwtClaims } from "../../../lib/mfa";
import { getInstallationState, PREVIEW_COOKIE } from "../../../lib/installationServer";

const schema = z.object({
  destino: z.string().max(300).optional(),
}).strict();

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function sameOrigin(request: Request, url: URL): boolean {
  const origin = request.headers.get("origin");
  return !origin || origin === url.origin;
}

export const POST: APIRoute = async ({ request, url, cookies }) => {
  if (!sameOrigin(request, url)) return json({ ok: false, error: "Origen no permitido" }, 403);
  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return json({ ok: false, error: "Datos inválidos" }, 400);

  const auth = await authorizeStaff(request, ["gm"]);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
  const state = await getInstallationState();
  if (!state.clean || !state.dbClean) {
    return json({ ok: false, error: "La vista previa no está disponible para esta instalación" }, 409);
  }

  const token = bearerToken(request)!;
  const exp = Number(decodeJwtClaims(token)?.exp ?? 0);
  const maxAge = Math.max(1, Math.min(3600, exp - Math.floor(Date.now() / 1000)));
  cookies.set(PREVIEW_COOKIE, token, {
    httpOnly: true,
    secure: url.protocol === "https:",
    sameSite: "strict",
    path: "/",
    maxAge,
  });

  const requested = parsed.data.destino || "/";
  let destino = "/";
  try {
    const target = new URL(requested, url.origin);
    if (target.origin === url.origin && requested.startsWith("/") && !requested.startsWith("//")) {
      destino = target.pathname + target.search;
    }
  } catch {
    /* destino inicial */
  }
  return json({ ok: true, destino });
};

export const DELETE: APIRoute = async ({ request, url, cookies }) => {
  if (!sameOrigin(request, url)) return json({ ok: false, error: "Origen no permitido" }, 403);
  cookies.delete(PREVIEW_COOKIE, { path: "/" });
  return json({ ok: true });
};
