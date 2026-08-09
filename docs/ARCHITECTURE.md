# Arquitectura — Cari Salty Food

Diseño del sistema: modelo de renderizado, flujo de datos, carrito, pedidos, media y caching.

## 1. Visión general

```
┌──────────────┐    HTML/JS/CSS     ┌─────────────────────┐
│   Navegador  │ ◄────────────────► │  Vercel (Astro SSR) │
│  (React 🏝)   │   /api/pedidos    │                     │
└──────┬───────┘ ─────────────────► │  imageService       │
       │                            └──────────┬──────────┘
       │  localStorage (carrito)               │ service role / anon
       ▼                                       ▼
  WhatsApp (canal de aviso)         ┌──────────────────────┐
  Pedido portal /pedido/[codigo]    │  Supabase            │
                                    │  Postgres + RLS      │
                                    │  Auth + Storage      │
                                    └──────────────────────┘
```

- **`output: "server"`** con adapter `@astrojs/vercel`: el servidor corre como función Vercel (near-edge).
- El **carrito** vive en `localStorage` (clave `cari-cart-v1`); no hay sesión server-side para el cliente.
- El **pedido** se persiste en Supabase vía `POST /api/pedidos`; el enlace de seguimiento es `/pedido/[codigo]`.

## 2. Modelo de renderizado

- **SSR** para todas las páginas; componentes interactivos como **islands React con `client:load`**.
  Regla crítica: si un island puede devolver `null` en SSR (ej. `CartTicket` con carrito vacío),
  `client:visible` nunca lo hidrata porque su footprint es 0×0 → usar siempre `client:load`.
- **Prefetch** `{ defaultStrategy: "viewport", prefetchAll: true }` en `astro.config.mjs`.
- **Animación bajo demanda:** `src/lib/animations/motion.ts` importa GSAP/ScrollTrigger/Lenis dinámicamente
  y hace *early return* si no hay `[data-animate]`. `/menu` no carga GSAP (verificado en tests).

## 3. Fuentes de datos (catálogo y contenido)

`src/lib/catalog.ts` expone `getCatalog()`, `getSiteContent()`, `getActivePromotions()`, `getAllItemsForPricing()`.

- Si `PUBLIC_SUPABASE_URL` + `PUBLIC_SUPABASE_ANON_KEY` están configurados → consulta Supabase.
- Si **no** están configurados (o la query falla) → **fallback local** (`src/data/menu.ts`, `src/data/site.ts`).
- El sitio nunca renderiza vacío por falta de credenciales.

Lectura pública via RLS; escritura solo con **service role** (server) o rol `gm` (panel).

## 4. Carrito (lifecycle)

```
AddToCartButton ──add──► cartStore (localStorage + listeners)
                          │  dispatch cari:cart-updated {count,total}
                          │  dispatch cari:cart-added {title}
                          ▼
              Header (updateCartButton)   → botón superior
              CartTicket (count>0)        → barra inferior + sheet
              Layout (toast)              → toast "agregado"
```

- Store: `src/lib/cart.tsx` (`useSyncExternalStore` + `localStorage` `cari-cart-v1`).
- **Regla UX:** ningún botón "Ver pedido" existe hasta que `count > 0`. Al agregar aparecen
  el botón superior (pill en desktop, icono+badge en mobile) y la barra inferior flotante; ambos abren la sheet.
- `CartTicket` monta la sheet `role="dialog"` (foco, Escape, `aria-*`, lock de Lenis).
- Las miniaturas del pedido resuelven `/media/*` vía `LOCAL_MEDIA` (nunca `<img src="/media/…">` crudo).

## 5. Pedidos (flujo híbrido)

1. Cliente confirma en la sheet → `POST /api/pedidos`.
2. Servidor: rate limit → `zod` → recálculo de precios contra catálogo → insert con código `CARI-XXXX`.
3. Respuesta → la sheet muestra el código y el portal; se dispara `cari:analytics`.
4. Portal `/pedido/[codigo]`: estado, datos de pago (site_content `pago.*`) y subida de comprobante
   (bucket privado `payment-proofs`).
5. Bandeja GM: actualiza estado del pedido y sube avisos. WhatsApp se usa como **canal de aviso**
   (`buildWhatsAppUrl`), el sistema es la fuente de verdad.

Estados y contrato de la API: `docs/ORDERS.md`.

## 6. Media pipeline

- Imágenes locales en `src/assets/media/` → bundled por `astro:assets`.
- `src/lib/img.ts` mapea claves lógicas `/media/<archivo>` → asset bundled (`LOCAL_MEDIA`).
- `OptImg.astro` genera variantes con `getImage` (640/828/1080/1200/1920) + `srcset`.
- En Vercel, `imageService: true` sirve los bytes optimizados por `/_vercel/image`.
- `remotePatterns` permite optimizar imágenes externas (`**.supabase.co`).
- `vercel.json` agrega `Cache-Control` inmutable para `/_astro/*` y SWR para `/media/*`.

## 7. Caching e ISR (revalidación)

`astro.config.mjs` → adapter `vercel({ isr: { expiration: 3600, exclude: [...] } })`.

- **Páginas de contenido (`/`, `/menu`, `/nosotros`, `/contacto`) están EXCLUIDAS de ISR.**
  Se renderizan frescas en cada request para que los cambios del panel GM (items, promos, textos, media)
  se vean **al instante**.
- Solo `/404` y `/design-system` quedan cacheadas (ISR, TTL 1h).
- `/pedido`, `/gm`, `/admin`, `/api/*` también dinámicas (estado siempre fresco).

Verificar con headers `x-vercel-cache` (`HIT` = cacheado, `MISS` = dinámico).

## 8. Seguridad (resumen)

- RLS: lectura pública + escritura GM por rol (`public.is_gm()`), migración `0002`.
- `POST /api/pedidos`: rate limit por IP (in-memory, 15/min), `content-length` ≤ 32KB, validación `zod`,
  recálculo de precios en servidor, sin policy anon insert (solo service role).
- Headers + CSP en `vercel.json`; `/gm/*` con `noindex` + `no-store`.
- Uploads validados por MIME/size (`src/lib/mediaUpload.ts`); comprobantes en bucket privado.

Detalle: `docs/ORDERS.md` y `docs/DEPLOYMENT.md`.
