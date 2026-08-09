# QA Scorecard — Cari Salty Food

Fecha: **2026-08-09** · Verificado: unit 20/20 · e2e 8/8 · smoke 16/16 · botones 10/10 ·
cart-flow 9/9 · menú 3/3 · prod 6/6 · build OK · audit 0 high · CI verde · deploy Vercel live

## Metodología

Score por área (0–10) según verificación automatizada + inspección, no estimaciones.
"Verificado" = cubierto por tests/checks que corren en este repo. "Pendiente" = no cubierto aún.

## Score por área

| Área | Score | Verificado | Pendiente |
|---|---|---|---|
| Frontend / UX | **9.0** | Botones de pedido correctos (ocultos→visibles, desktop+mobile), sheet a11y (foco, Escape, aria), cart con thumbnails, tokens, cero pills en producto | Falta auditoría axe completa del GM; pulido visual residual |
| Backend | **8.5** | `/api/pedidos` valida con `zod`, recálcula precios en server, código único, degradación `stored:false` | Rate limit in-memory (no distribuido); sin fuzzing |
| Admin / CMS GM | **8.0** | CRUD menú/promos/media/textos con RLS `is_gm()`, validación MIME/size | Sin e2e de GM (login, deny no-GM, upload); bundle pesado sin auditar |
| Security | **8.0** | RLS por rol, service role solo server, headers + CSP, bucket de comprobantes privado, 0 deps high, uploads validados | Rate limit no durable; CSP permite `unsafe-eval`/`unsafe-inline` (GSAP/Vercel); sin revisión de `database.types.ts` |
| Testing | **8.5** | 20 unit + 8 e2e + 5 scripts de verificación (16+10+9+3+6) | Sin GM e2e; LHCI no gatea CI; `verify-prod` usa URL fija |
| SEO / Perf / Deploy | **8.5** | Fuentes self-hosted, imágenes responsivas + `/_vercel/image`, JS on-demand, ISR con contenido fresh, CI+deploy automático | Dominio `carisaltyfood.com` sin conectar; sitemap estático; sin AVIF; LHCI no en CI |

**Global: 8.4 / 10**

## Qué cerró desde el último scorecard (7.7 → 8.4)

- [x] Cart sticky + a11y (focus al abrir/cerrar, `aria-*`, focus rings)
- [x] Botones "Ver pedido" correctos en desktop y mobile (raíz: `client:load` + clase `cari-cart-active`)
- [x] Thumbnails del carrito (404 de `/media/*` resuelto vía `LOCAL_MEDIA`)
- [x] Deps: `npm audit --omit=dev` → **0 high** (se removió `@astrojs/node` conflictivo)
- [x] Deploy producción en Vercel + CI en verde + auto-deploy por git
- [x] Revalidación de contenido: páginas de contenido fresh (cambios GM al instante)
- [x] Media pipeline: fuentes self-hosted, `srcset`, JS bajo demanda, cache headers

## Qué falta para el 10

Ver [`docs/GAP-PLAN-10.md`](GAP-PLAN-10.md) — resumen:

- LHCI ≥0.9 gate en CI
- Rate limit durable (KV/Upstash)
- E2E de GM (auth/RLS/upload)
- Conectar dominio `carisaltyfood.com`
- Sitemap dinámico + AVIF/WebP en hero
- Contenido real de trust (reseñas/UGC) desde el panel
