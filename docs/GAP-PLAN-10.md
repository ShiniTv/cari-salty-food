# Plan de cierre a ~10/10 — Cari Salty Food

Baseline post-rediseño: **7.7/10**. Objetivo: **≥9.5/10** operativo (cercano a 10/10).

## Prioridad P0 — impacto inmediato en score

1. **Cart checkout premium + a11y** ([`src/components/cart/Cart.tsx`](src/components/cart/Cart.tsx))
   - Footer sticky con total + CTA WhatsApp
   - `role="alert"`, `aria-invalid`, focus al primer error
   - Label accesible en barra “Ver pedido (N · total)”
   - Restaurar focus al opener al cerrar
   - **Impacto:** Frontend 8 → 9

2. **Focus rings visibles** (cart inputs + GM fields)
   - Sustituir `outline-none` por `focus-visible:ring-2 ring-orange`
   - **Impacto:** a11y / QA

3. **Normalizar radios GM** ([`src/components/gm/GmApp.tsx`](src/components/gm/GmApp.tsx))
   - Reemplazar `rounded-xl/2xl/lg` hardcode por `--radius-*`
   - Validar MIME/size antes de upload
   - **Impacto:** Admin 8.5 → 9

## Prioridad P1 — seguridad y ops

4. **Remediar deps high** (`@astrojs/vercel` → `path-to-regexp`)
   - Actualizar adapter compatible; CI debe fallar en `npm audit --omit=dev --audit-level=high`
   - **Impacto:** Security 7 → 8.5

5. **Rate limit durable** ([`src/lib/orders.ts`](src/lib/orders.ts))
   - Upstash/Vercel KV o edge; no confiar solo en `x-forwarded-for` spoofeable
   - Si falta `SERVICE_ROLE_KEY` en prod: log + métrica (mantener WA flow)

6. **Tests GM/RLS**
   - E2E: login GM (credenciales de test), CRUD precio, deny non-GM
   - Unit: validación upload helpers
   - **Impacto:** Testing 7 → 9

## Prioridad P2 — perf / SEO / deploy $10k

7. **Media pipeline**
   - AVIF/WebP responsive; poster hero mobile; budget LCP &lt; 2s
   - LHCI en CI (gate performance ≥0.95, CLS ≤0.05)

8. **Sitemap dinámico + deploy Vercel live**
   - Generar desde rutas Astro; preview URL + production domain
   - Headers ya en `vercel.json`

9. **Merchandising / trust**
   - Social proof real (reseñas/UGC) vía `site_content` o promos
   - Featured art-directed (fotos por producto desde Media CMS)

## Orden de sprints sugerido

| Sprint | Entregables | Score meta |
|---|---|---|
| S1 | Cart sticky+a11y, focus rings, GM radii/upload validation | ~8.5 |
| S2 | Deps audit fail-closed, rate limit KV, tests GM | ~9.0 |
| S3 | Media optimize + LHCI + deploy prod | ~9.5 |
| S4 | Trust/UGC + polish residual | ~9.7–10 |

## Equipo

- Frontend/UX: S1 cart + surfaces
- Backend/Security: S2 rate limit + audit
- QA: ampliar e2e/LHCI
- Ops: Vercel + Supabase prod checklist

## Definition of Done (10/10 cercano)

- [ ] Lighthouse mobile Home/Menú ≥95
- [ ] 0 vulnerabilidades high en prod deps
- [ ] Cart a11y audit limpio (axe)
- [ ] GM e2e verde en CI
- [ ] Deploy producción con dominio + SSL
- [ ] Scorecard global ≥9.5
