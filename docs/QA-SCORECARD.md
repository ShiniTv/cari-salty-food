# QA Scorecard — Cari Salty Food

Fecha: **2026-08-12** · Verificado: unit 37/37 · e2e 8/8 + GM 4 (skip sin credenciales) · smoke 16/16 ·
botones 10/10 · cart-flow 9/9 · menú 3/3 · prod 6/6 · build OK · audit 0 high · CI verde · deploy Vercel live

## Metodología

Score por área (0–10) según verificación automatizada + inspección, no estimaciones.
"Verificado" = cubierto por tests/checks que corren en este repo. "Pendiente" = no cubierto aún.

## Score por área

| Área | Score | Verificado | Pendiente |
|---|---|---|---|
| Frontend / UX | **9.2** | Botones de pedido correctos (ocultos→visibles, desktop+mobile), sheet a11y (foco, Escape, aria), cart con thumbnails, `<picture>` AVIF/WebP en hero y variantes, tokens, cero pills en producto, sección de reseñas en home | Falta auditoría axe completa del GM; pulido visual residual |
| Backend | **9.0** | `/api/pedidos` valida con `zod`, recálcula precios en server, código único, degradación `stored:false`, rate limit durable KV/Upstash con fallback | Sin fuzzing |
| Admin / CMS GM | **9.0** | CRUD menú/promos/media/textos/reseñas con RLS `is_gm()`, validación MIME/size, `media_id` end-to-end para fotos de producto, e2e de GM (login, CRUD precio, deny no-GM, media) | Bundle pesado sin auditar; e2e GM requiere credenciales de test |
| Security | **8.5** | RLS por rol, service role solo server, headers + CSP, bucket de comprobantes privado, 0 deps high, uploads validados, rate limit durable, RLS de reseñas (lectura pública solo activas) | CSP mantiene `unsafe-eval`/`unsafe-inline` (documentado: Astro inline + GSAP no usa eval); sin revisión de `database.types.ts` |
| Testing | **9.0** | 37 unit + 8 e2e + GM e2e (skip si faltan credenciales) + 5 scripts de verificación (16+10+9+3+6) | LHCI config agregado, gate por confirmar en CI; `verify-prod` usa URL fija |
| SEO / Perf / Deploy | **9.0** | Sitemap dinámico (`@astrojs/sitemap` con filtro), hero AVIF/WebP con `<picture>`, fuentes self-hosted, imágenes responsivas + `/_vercel/image`, JS on-demand, ISR con contenido fresh, CI+deploy automático | Dominio `carisaltyfood.com` sin conectar |

**Global: 9.0 / 10**

## Qué cerró desde el último scorecard (8.7 → 9.0)

- [x] Sitemap dinámico — `@astrojs/sitemap` reemplaza `public/sitemap-index.xml` estático (filtra `/gm`, `/admin`, `/pedido`, `/design-system`)
- [x] Hero en AVIF/WebP — variantes de `hero-bg` + `OptImg` emite `<picture>` (avif/webp + fallback) para cualquier asset con variantes
- [x] LHCI en CI — `lighthouserc.json` (a11y ≥0.9, CLS ≤0.05) + job en `.github/workflows/ci.yml`
- [x] Social proof real — tabla `resenas` con RLS, tab "reseñas" en el panel GM y sección de calificación en la home
- [x] Featured con fotos por producto — `items.media_id` persistido end-to-end desde el panel

## Qué falta para el 10

Ver [`docs/GAP-PLAN-10.md`](GAP-PLAN-10.md) — resumen:

- Confirmar LHCI ≥0.9 verde en CI (primera corrida de GitHub Actions)
- Conectar dominio `carisaltyfood.com`
- Auditoría axe del GM + revisión de `database.types.ts`