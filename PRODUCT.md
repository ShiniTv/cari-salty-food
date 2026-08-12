# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Hungry locals and visitors in San Fernando de Apure (Apure, Venezuela) who want crunchy burgers via delivery or pick-up. Secondary: the shop GM who manages catalog, promos, media, reviews, and orders from a private panel.

## Product Purpose

Cari Salty Food is a delivery/pick-up ordering site for the brand. Customers browse the menu, build a cart, place an order (server-priced), track it by code (`CARI-XXXX`), and optionally upload a payment receipt. WhatsApp is the notification channel, not the source of truth. Success means a smooth order from first tap to confirmation without price or availability surprises.

## Positioning

Street-food brand energy with premium deluxe craft: Archivo Black display, orange accent, dark surfaces, and a private GM desk that edits the live catalog. Differentiator: local #1 burger claim tied to a real Apure address and Instagram/WhatsApp presence, with catalog fallback so the site never dies without backend.

## Brand Commitments

- Name: **Cari Salty Food** / handle `cari.saltyfood`
- Tagline: "Creadores de las burgers #1 de la ciudad"
- Slogan: "Aquí serás un poco FELIZ"
- City: San Fernando de Apure, Apure, Venezuela
- Contact: WhatsApp + Instagram as primary channels
- Voice: warm, crunchy, confident Spanish (VE); short CTAs; no corporate tone

## Capabilities

- Public: Home, Menú, Nosotros, Contacto, order portal `/pedido/[codigo]`
- Cart island + toast + sticky ticket when items > 0
- Orders API with server-side price recalculation and rate limits
- GM panel (`/gm`): menu CRUD, pedidos desk, promos, media, reseñas, site content
- Dual pricing display (USD + VES via BCV rate when available)

## Constraints

- Astro 7 SSR on Vercel + React islands (`client:load`)
- Supabase catalog with local fallback (`src/data/menu.ts`)
- Service role only on server; never trust client prices
- No `rounded-full` on product/cart UI chips (premium rectangular); near-pill CTAs allowed
- Media keys resolve via `LOCAL_MEDIA` / `src/assets/media/`
- Accessibility: focus rings, reduced-motion respect in motion system

## Evidence

- Live brand assets and photography in `src/assets/media/`
- Design tokens in `src/styles/tokens.css`; living page at `/design-system`
- Ops docs in `docs/` (ARCHITECTURE, ORDERS, QA)

## Terminology

- **GM** — private operator role for the shop
- **Pedido** — customer order with code `CARI-XXXX`
- **Ticket** — sticky cart bar / sheet
- **Comprobante** — payment receipt upload on the order portal
