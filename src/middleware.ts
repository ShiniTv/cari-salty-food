import { AsyncLocalStorage } from "node:async_hooks";
import { defineMiddleware } from "astro:middleware";
import {
  flushAlerts,
  logError,
  normalizeRoute,
  recordLatency,
} from "./lib/observability";
import { registerRateLimitContext, type RateLimitContext } from "./lib/ratelimit";
import { verificarEscrituraSuscripcion } from "./lib/suscripcionServer";
import { verificarModuloApi } from "./lib/modulosServer";
import { runInstallationGate } from "./lib/installationServer";
import { registerInstallationContext, type InstallationContext } from "./lib/installation";

const rateContext = new AsyncLocalStorage<RateLimitContext>();
registerRateLimitContext(() => rateContext.getStore());
const installationContext = new AsyncLocalStorage<InstallationContext>();
registerInstallationContext(() => installationContext.getStore());

function setHeaders(response: Response, headers: Record<string, string>): Response {
  try {
    for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
    return response;
  } catch {
    const copy = new Response(response.body, response);
    for (const [key, value] of Object.entries(headers)) copy.headers.set(key, value);
    return copy;
  }
}

export const onRequest = defineMiddleware(async (context, next) => {
  const path = context.url.pathname;
  const start = performance.now();
  const route = context.routePattern && context.routePattern !== "/404"
    ? normalizeRoute(context.routePattern)
    : normalizeRoute(path);
  const limiter: RateLimitContext = { unavailable: false };

  let response: Response;
  try {
    response = await rateContext.run(limiter, () => {
      const installation: InstallationContext = { clean: false };
      const handle = async () =>
        (await verificarEscrituraSuscripcion(context.request, path)) ?? (await verificarModuloApi(path)) ?? next();
      return installationContext.run(installation, () =>
        path.startsWith("/_astro/") ? handle() : runInstallationGate(context, installation, handle),
      );
    });
  } catch (err) {
    logError("http.unhandled", err, { route, method: context.request.method });
    response = new Response(
      path.startsWith("/api/")
        ? JSON.stringify({ ok: false, error: "Error interno" })
        : "Error interno",
      {
        status: 500,
        headers: {
          "Content-Type": path.startsWith("/api/") ? "application/json" : "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
        },
      },
    );
  }

  if (limiter.unavailable) {
    response = new Response(
      JSON.stringify({
        ok: false,
        error: "Servicio no disponible temporalmente. Probá de nuevo en unos minutos.",
      }),
      {
        status: 503,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          "Retry-After": "30",
        },
      },
    );
  }

  const duration = performance.now() - start;
  try {
    recordLatency(route, duration, response.status, context.request.method);
  } catch {
    // Monitoring must not break the response.
  }

  const headers: Record<string, string> = {};
  if (path.startsWith("/api/")) headers["Server-Timing"] = `app;dur=${duration.toFixed(1)}`;
  if (
    path.startsWith("/pedido/") ||
    path.startsWith("/api/pedidos/") ||
    path === "/api/pos/pedidos/enlace"
  ) {
    headers["Referrer-Policy"] = "no-referrer";
    headers["Cache-Control"] = "no-store";
    headers["X-Robots-Tag"] = "noindex, nofollow";
  }
  if (Object.keys(headers).length) response = setHeaders(response, headers);

  if (path.startsWith("/api/cron/")) await flushAlerts();
  return response;
});
