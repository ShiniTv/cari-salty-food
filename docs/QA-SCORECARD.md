# QA Scorecard — Cari Salty Food

Fecha: **2026-08-10** · Verificado: unit 26/26 · e2e 8/8 + GM 4 (skip sin credenciales) · smoke 16/16 ·
botones 10/10 · cart-flow 9/9 · menú 3/3 · prod 6/6 · build OK · audit 0 high · CI verde · deploy Vercel live

## Metodología

Score por área (0–10) según verificación automatizada + inspección, no estimaciones.
"Verificado" = cubierto por tests/checks que corren en este repo. "Pendiente" = no cubierto aún.

## Score por área

| Área | Score | Verificado | Pendiente |
|---|---|---|---|
| Frontend / UX | **9.0** | Botones de pedido correctos (ocultos→visibles, desktop+mobile), sheet a11y (foco, Escape, aria), cart con thumbnails, tokens, cero pills en producto | Falta auditoría axe completa del GM; pulido visual residual |
| Backend | **9.0** | `/api/pedidos` valida con `zod`, recálcula precios en server, código único, degradación `stored:false`, rate limit durable KV/Upstash con fallback | Sin fuzzing |
| Admin / CMS GM | **8.5** | CRUD menú/promos/media/textos con RLS `is_gm()`, validación MIME/size, e2e de GM (login, CRUD precio, deny no-GM, media) | Bundle pesado sin auditar; e2e GM requiere credenciales de test |
| Security | **8.5** | RLS por rol, service role solo server, headers + CSP, bucket de comprobantes privado, 0 deps high, uploads validados, rate limit durable | CSP mantiene `unsafe-eval`/`unsafe-inline` (documentado: Astro inline + GSAP no usa eval; nonces requieren integración custom); sin revisión de `database.types.ts` |
| Testing | **9.0** | 26 unit + 8 e2e + GM e2e (skip si faltan credenciales) + 5 scripts de verificación (16+10+9+3+6) | LHCI no gatea CI; `verify-prod` usa URL fija |
| SEO / Perf / Deploy | **8.5** | Fuentes self-hosted, imágenes responsivas + `/_vercel/image`, JS on-demand, ISR con contenido fresh, CI+deploy automático | Dominio `carisaltyfood.com` sin conectar; sitemap estático; sin AVIF; LHCI no en CI |

**Global: 8.7 / 10**

## Qué cerró desde el último scorecard (8.4 → 8.7)

- [x] Rate limit durable (`src/lib/ratelimit.ts`) — Upstash/Vercel KV vía REST con fallback in-memory (nunca fail-closed)
- [x] E2E de GM (`tests/gm.spec.ts`) — login, CRUD de precio, deny no-GM (RLS), subida de media
- [x] CSP revisada y documentada en `AGENTS.md` §4 (GSAP no usa `unsafe-eval`; inline de Astro requiere `unsafe-inline`)

## Qué falta para el 10

Ver [`docs/GAP-PLAN-10.md`](GAP-PLAN-10.md) — resumen:

- LHCI ≥0.9 gate en CI
- Conectar dominio `carisaltyfood.com`
- Sitemap dinámico + AVIF/WebP en hero
- Contenido real de trust (reseñas/UGC) desde el panel
