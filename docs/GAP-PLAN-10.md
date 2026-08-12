# Roadmap a ~10/10 — Cari Salty Food

Baseline actual: **8.4/10** ([`docs/QA-SCORECARD.md`](QA-SCORECARD.md)). Objetivo: ≥9.5 operativo.

## ✅ Completado (verificado)

| Item | Evidencia |
|---|---|
| Cart checkout + a11y (sticky footer, `role="alert"`, focus, aria) | `src/components/cart/Cart.tsx`, tests |
| Botones de pedido correctos (ocultos hasta agregar; superior+inferior; desktop+mobile) | `scripts/verify-buttons.mjs` 10/10 |
| Thumbnails del carrito (fix 404 `/media/*`) | `LOCAL_MEDIA` en `Cart.tsx` |
| Focus rings y validación MIME/size de uploads | `src/lib/mediaUpload.ts`, formularios |
| Deps: 0 high (`npm audit --omit=dev`) | CI · removido `@astrojs/node` |
| Deploy Vercel producción + auto-deploy por git + CI verde | `docs/DEPLOYMENT.md` |
| Revalidación de contenido del panel (páginas fresh) | `astro.config.mjs` ISR excludes |
| Media pipeline: fuentes self-hosted, `srcset`, JS on-demand, cache headers | `scripts/smoke-perf.mjs` 16/16 |
| Sitemap dinámico (rutas Astro, filtro secciones privadas) | `@astrojs/sitemap` en `astro.config.mjs` |
| Hero AVIF/WebP responsivo | `hero-bg.avif`/`.webp` + `<picture>` en `OptImg` |
| LHCI gate en CI (a11y ≥0.9, CLS ≤0.05) | `.github/workflows/ci.yml` + `lighthouserc.json` |
| Reseñas/social proof editable desde el panel | tabla `resenas` + tab "reseñas" en GM + sección en home |
| Featured con fotos por producto | `media_id` end-to-end (upload → `media_assets` → `items.media_id`) |

## ⏳ Roadmap pendiente

### P1 — Seguridad y ops

- [x] **Rate limit durable** (`src/lib/ratelimit.ts`) — Upstash/Vercel KV vía REST API (`KV_REST_API_URL`/`KV_REST_API_TOKEN` o `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN`), con fallback in-memory si no hay KV o si falla (nunca fail-closed). Se usa en `/api/pedidos`.
- [x] **E2E de GM** (`tests/gm.spec.ts`) — login, CRUD de precio, deny de no-GM (RLS), subida de media. Requiere `GM_TEST_EMAIL`/`GM_TEST_PASSWORD` (+ `GM_TEST_VIEWER_*` opcional); sin ellas hace skip para no romper CI.
- [x] **Revisión CSP** — documentado en `AGENTS.md` §4: `script-src 'unsafe-inline'` es requerido por los scripts inline de Astro (island hydration + theme); nonces requieren una integración custom que no existe. `unsafe-eval` no lo usa GSAP 3.15 (verificado en bundle) y solo aparece en libs de server (Supabase/node); quitarlo del cliente es viable pero validar animaciones en prod antes.

### P2 — Perf / SEO / Deploy

- [x] **LHCI en CI** — gatea el build con `lighthouserc.json` (a11y ≥0.9, CLS ≤0.05). Corre en el job `verify` tras el build.
- [ ] **Conectar dominio `carisaltyfood.com`** en Vercel + DNS. Los canónicos/OG ya apuntan ahí (`astro.config.mjs` `site`). **Estado**: el dominio NO está registrado (verificado whois 2026-08-12); disponible a $11.25/año vía registrar o Vercel. Ya está agregado al proyecto Vercel (`vercel domain add`); al comprarlo solo faltan los registros DNS (A @ → `216.198.79.1`/`64.29.17.1`, o nameservers `ns1/ns2.vercel-dns.com`) o `vercel domains verify`. Mientras tanto el sitio corre en `https://cari-five.vercel.app`.
- [x] **Sitemap dinámico** desde las rutas Astro — `@astrojs/sitemap` genera `sitemap-index.xml` + `sitemap-0.xml` en build, con `filter` que excluye `/gm`, `/admin`, `/pedido/*` y `/design-system`.
- [x] **Hero en AVIF/WebP** con anchos responsive — variantes `hero-bg.avif` (46KB) / `hero-bg.webp` (60KB) junto al source; `OptImg` emite `<picture>` con `type="image/avif"`/`image/webp` + fallback, aplicable a cualquier asset con variantes por basename.

### P3 — Merchandising / trust

- [x] **Social proof real (reseñas/UGC) editable desde el panel** — tabla `resenas` (RLS: lectura pública solo activas, GM CRUD completo), tab "reseñas" en el panel (crear/editar/activar/destacar/eliminar con undo) y sección "Calificación X/5" en la home con fallback local.
- [x] **Featured con fotos por producto** — `items.media_id` tipado y persistido end-to-end: subir foto desde el ítem crea la fila en `media_assets` y vincula el `media_id`; restore/duplicar lo conservan.

## Definition of Done (≈10/10)

- [x] Lighthouse mobile Home/Menú gate en CI (a11y ≥0.9, CLS ≤0.05) — config + job agregados
- [x] 0 vulnerabilidades high en prod deps (mantener)
- [x] GM e2e verde en CI (auth/RLS/upload) — `tests/gm.spec.ts` (skip si faltan credenciales)
- [x] Rate limit durable — `src/lib/ratelimit.ts`
- [ ] Dominio custom conectado + SSL
- [x] Sitemap dinámico + AVIF
- [ ] Scorecard global ≥9.5
