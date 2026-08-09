# Cari Salty Food

Sitio premium de delivery y pick-up para **Cari Salty Food** (San Fernando de Apure, Venezuela) con **panel GM** privado para administrar menú, precios, promos, media y pedidos.

- **Frontend:** Astro 7 (SSR en Vercel) + React islands + Tailwind CSS 4 + design tokens.
- **Datos:** Supabase (Postgres + RLS + Auth + Storage).
- **Pedidos:** flujo híbrido — el sistema es la fuente de verdad; WhatsApp queda como canal de aviso.
- **Deploy:** Vercel (auto-deploy por git) + GitHub Actions (CI).

---

## Stack

| Capa | Tecnología |
|---|---|
| Framework | [Astro](https://astro.build) 7, `output: "server"` (Vercel) |
| UI islands | React 19 (`@astrojs/react`, `client:load`) |
| Estilos | Tailwind CSS 4 + tokens en `src/styles/tokens.css` |
| Datos | Supabase (`@supabase/supabase-js`) con fallbacks locales |
| API | Rutas Astro `src/pages/api/pedidos*` |
| Imágenes | `astro:assets` + `imageService` de Vercel (`/_vercel/image`) |
| Animación | GSAP + ScrollTrigger + Lenis (import dinámico) |
| Fuentes | Self-hosted `@fontsource` (Archivo Black / DM Sans / Pacifico) |
| Tests | Vitest (unit/security) + Playwright (e2e) + `scripts/verify-*.mjs` |
| CI/CD | GitHub Actions + Vercel |

## Features

- **Home:** hero, marquee de marca, promos activas, categorías en bento, destacados, prueba social y CTA.
- **Menú** (`/menu`): catálogo estilo flyer por categorías, buscador, índice sticky y precios en USD.
- **Carrito:** sin botones "Ver pedido" hasta que el cliente agregue algo; al agregar aparecen la **barra inferior** y el **botón superior** (pill en desktop, icono+badge en mobile); ambos abren la hoja de pedido.
- **Checkout:** modalidad delivery/pickup, datos, notas, recálculo de precios server-side y código `CARI-XXXX` con enlace de seguimiento.
- **Portal de pedido** (`/pedido/[codigo]`): estado, datos de pago y subida de comprobante.
- **Panel GM** (`/gm`): CRUD de menú, categorías, promos, media y textos + bandeja de pedidos. Solo accesible con rol `gm`.
- **Seguridad:** RLS por rol (`is_gm()`), rate limiting, validación con `zod`, recálculo de precios en servidor, CSP + headers en `vercel.json`.
- **Performance:** fuentes self-hosted, imágenes responsivas, JS bajo demanda y páginas de contenido siempre frescas (ver `docs/ARCHITECTURE.md`).

## Estructura del repo

```
src/
  pages/            rutas (index, menu, nosotros, contacto, pedido/[codigo],
                    gm, admin, design-system, api/pedidos*)
  components/
    ui/             Header, Footer, OptImg, Panel, PriceTag, Button…
    sections/       Hero, Categories, Featured, MenuCatalog, SocialProof…
    cart/           Cart.tsx (AddToCartButton, CartTicket)
    gm/             GmApp, ItemEditModal, CommandPalette, ConfirmDialog…
    admin/          AdminApp (redirect al GM)
    pedido/         PedidoPortal
  lib/              cart, catalog, orders, whatsapp, mediaUpload, img,
                    animations/motion, supabase/client
  data/             site.ts (marca) · menu.ts (catálogo fallback)
  layouts/          Layout.astro (toast, cart ticket, SEO, fonts)
  styles/           tokens.css · global.css
  assets/media/     imágenes locales (bundled por astro:assets)
supabase/
  migrations/       4 migraciones: schema · seed · GM/security · pedidos ops
  functions/        create-pedido (legacy, reemplazada por /api/pedidos)
scripts/            smoke-perf, verify-{buttons,cart-flow,menu-add,prod}
tests/              smoke.spec.ts (e2e)
```

## Arranque rápido

Requisitos: **Node ≥ 22.12**.

```bash
npm install
cp .env.example .env          # completar con tus credenciales de Supabase
npm run dev                   # http://localhost:4321
```

> Dev server en background: `npm run dev -- --background` (ver `AGENTS.md`).

Para levantar el **panel GM** y el menú con datos reales, seguí `docs/SETUP.md` (bootstrap de Supabase + promoción de usuario a `gm`).

## Documentación

| Documento | Contenido |
|---|---|
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Diseño del sistema, flujo de datos, carrito, pedidos, media e ISR |
| [`docs/SETUP.md`](docs/SETUP.md) | Instalación, Supabase, variables de entorno, panel GM |
| [`docs/ORDERS.md`](docs/ORDERS.md) | Ciclo del pedido, contrato de `/api/pedidos`, WhatsApp y pago |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Vercel, secrets, CI/CD, ISR y cache, dominios |
| [`docs/TESTING.md`](docs/TESTING.md) | Matriz de tests y scripts de verificación |
| [`docs/QA-SCORECARD.md`](docs/QA-SCORECARD.md) | Scorecard de calidad actual |
| [`docs/GAP-PLAN-10.md`](docs/GAP-PLAN-10.md) | Roadmap para llegar a ~10/10 |

## Testing

```bash
npm run test:unit             # vitest (unit + security)
npm run test:e2e              # playwright (smoke)
npm run build                 # build de producción
npm run test:smoke            # smoke de rendimiento (requiere dev server)
npm run test:verify           # verificación de flujos del carrito (requiere dev server)
npm run test:verify:prod      # verificación contra producción
```

Detalles y cobertura en [`docs/TESTING.md`](docs/TESTING.md).

## Estado

- [x] Deploy producción: https://cari-five.vercel.app (dominio custom pendiente)
- [x] CI en verde: unit 20/20 · e2e 8/8 · build · audit 0 high
- [x] Páginas de contenido siempre frescas (cambios del panel GM inmediatos)
- [x] Carrito verificado 10/10 (desktop + mobile) · producción 6/6
