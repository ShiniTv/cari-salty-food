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

## ⏳ Roadmap pendiente

### P1 — Seguridad y ops

- [x] **Rate limit durable** (`src/lib/ratelimit.ts`) — Upstash/Vercel KV vía REST API (`KV_REST_API_URL`/`KV_REST_API_TOKEN` o `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN`), con fallback in-memory si no hay KV o si falla (nunca fail-closed). Se usa en `/api/pedidos`.
- [x] **E2E de GM** (`tests/gm.spec.ts`) — login, CRUD de precio, deny de no-GM (RLS), subida de media. Requiere `GM_TEST_EMAIL`/`GM_TEST_PASSWORD` (+ `GM_TEST_VIEWER_*` opcional); sin ellas hace skip para no romper CI.
- [x] **Revisión CSP** — documentado en `AGENTS.md` §4: `script-src 'unsafe-inline'` es requerido por los scripts inline de Astro (island hydration + theme); nonces requieren una integración custom que no existe. `unsafe-eval` no lo usa GSAP 3.15 (verificado en bundle) y solo aparece en libs de server (Supabase/node); quitarlo del cliente es viable pero validar animaciones en prod antes.

### P2 — Perf / SEO / Deploy

- [ ] **LHCI en CI** — gatear el build con `lighthouserc.json` (a11y ≥0.9, CLS ≤0.05).
- [ ] **Conectar dominio `carisaltyfood.com`** en Vercel + DNS. Los canónicos/OG ya apuntan ahí (`astro.config.mjs` `site`).
- [ ] **Sitemap dinámico** desde las rutas Astro (hoy `public/sitemap-index.xml` es estático).
- [ ] Hero en **AVIF/WebP** con anchos responsive (hoy PNG 2048).

### P3 — Merchandising / trust

- [ ] Social proof real (reseñas/UGC) editable desde el panel (`site_content` / `promotions`).
- [ ] Featured con fotos por producto (vía Media CMS + `media_id`).

## Definition of Done (≈10/10)

- [ ] Lighthouse mobile Home/Menú ≥0.9 en CI
- [ ] 0 vulnerabilidades high en prod deps (mantener)
- [x] GM e2e verde en CI (auth/RLS/upload) — `tests/gm.spec.ts` (skip si faltan credenciales)
- [x] Rate limit durable — `src/lib/ratelimit.ts`
- [ ] Dominio custom conectado + SSL
- [ ] Sitemap dinámico + AVIF
- [ ] Scorecard global ≥9.5
