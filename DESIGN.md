# Design System — Cari Salty Food

<!-- impeccable:design-schema 1 -->

---
name: Cari Salty Food
description: Premium street-food delivery site — dark surfaces, orange accent, Archivo Black display
colors:
  bg: "#0a0a0a"
  bg-elevated: "#161616"
  surface: "#1d1d1f"
  orange: "#f26522"
  orange-hot: "#ff5500"
  orange-soft: "#ff7a3d"
  orange-deep: "#b33a0d"
  muted: "#a1a1a6"
  white: "#ffffff"
  border: "rgba(255, 255, 255, 0.08)"
typography:
  display:
    fontFamily: "Archivo Black, Arial Black, Impact, sans-serif"
    fontSize: "clamp(2.75rem, 1.35rem + 6.5vw, 5.75rem)"
    fontWeight: 400
    lineHeight: 0.95
    letterSpacing: "-0.02em"
  body:
    fontFamily: "DM Sans, system-ui, sans-serif"
    fontSize: "clamp(1.0625rem, 1rem + 0.25vw, 1.1875rem)"
    fontWeight: 400
    lineHeight: 1.5
  script:
    fontFamily: "Pacifico, cursive"
    fontSize: "clamp(1.5rem, 1.2rem + 0.9vw, 2rem)"
rounded:
  sm: "0.5rem"
  md: "1.1rem"
  lg: "1.75rem"
  xl: "2rem"
  cta: "980px"
  chip: "0.75rem"
spacing:
  1: "0.25rem"
  2: "0.5rem"
  3: "0.75rem"
  4: "1rem"
  5: "1.5rem"
  6: "2rem"
  8: "3rem"
  unit: "clamp(3.5rem, 4vw + 2rem, 6.5rem)"
components:
  button-primary:
    backgroundColor: "{colors.orange}"
    textColor: "{colors.white}"
    rounded: "{rounded.cta}"
    padding: "0.875rem 1.75rem"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.white}"
    rounded: "{rounded.cta}"
    padding: "0.875rem 1.75rem"
  chip-filter:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.white}"
    rounded: "{rounded.chip}"
    padding: "0.5rem 0.875rem"
  price-tag:
    backgroundColor: "{colors.orange}"
    textColor: "{colors.white}"
    rounded: "{rounded.md}"
    padding: "0.35rem 0.75rem"
---

## Overview

Dark premium street-food brand. Orange is the only accent. Display type is loud and uppercase; body is calm DM Sans; Pacifico is reserved for signature script moments. Product surfaces stay rectangular; primary CTAs may use near-pill radius.

## Colors

- Background stack: `#0a0a0a` → elevated `#161616` → surface `#1d1d1f`
- Accent: `#f26522` with hot/soft/deep variants for gradients and hover
- Muted copy: `#a1a1a6`
- Hairline borders at ~6–8% white
- Light theme exists via `html[data-theme="light"]` but public marketing defaults to dark

## Typography

- **Display:** Archivo Black — heroes, section titles, uppercase
- **Body:** DM Sans — UI, paragraphs, forms
- **Script:** Pacifico — brand signature only (logo moments, slogan accents)
- Scale via CSS tokens `--text-xs` … `--text-hero`

## Layout

- Container: `min(980px, calc(100% - 2.5rem))`; wide: `1200px`
- Section rhythm: `--space-unit` vertical breathing
- Sticky header ~3rem; cart bar ~5.5rem when active
- One job per section; hero = brand + one headline + one support + one CTA group + dominant image

## Elevation & Depth

- Soft raised shadows (`--shadow-soft`, `--shadow-raised`, `--shadow-lift`)
- Orange CTA glow (`--shadow-glow`) sparingly on primary actions
- Grain texture (`--grain`) for atmosphere — not as primary visual
- Prefer real food photography over decorative gradients as the main idea

## Shapes

**Normative radius policy (resolves prior conflict):**

| Surface | Radius | Token |
|---|---|---|
| Primary / ghost CTAs | Near-pill | `--radius-cta` |
| Product cards, cart rows, filters, chips, price tags | Rectangular premium | `--radius-sm` … `--radius-lg` |
| Badges that are truly circular (count dots) | Circle | `rounded-full` only here |

Do **not** use `rounded-full` on product/cart chips or menu filters.

## Components

- **Button** — near-pill CTA; primary orange, ghost outline, white inverse
- **PriceTag** — rectangular; formats USD
- **InfoBar** — contact tiles with icon + label + hover lift
- **Cart ticket** — sticky bar + sheet; rectangular rows
- **MorphIcon** — spring morphs for binary UI states (menu↔close); static `Icon.astro` for Astro sections

## Hero language (north star)

The home hero ([`Hero.astro`](src/components/sections/Hero.astro)) is the visual contract for the public site. Every other surface should feel like a continuation of it — not a second landing template.

**Principles**

- **Photography leads.** Full-bleed or large crop food imagery + dark veil (`from-bg/75 via-bg/35 to-bg`). Grain/aura support the photo; they are not the main idea.
- **Type hierarchy:** Pacifico script (brand) → Archivo Black uppercase headline → DM Sans body. Kickers: `11px`, bold, uppercase, wide tracking (`0.16em–0.35em`).
- **One accent:** orange `#f26522` only. White at 45–75% opacity for secondary copy.
- **One CTA group:** near-pill primary + text link. No competing orange blocks in the same viewport.
- **Calm motion:** fade-up, line reveals, subtle zoom on hero photo. No sunbursts, pulse badges, or polaroid stacks on marketing sections.
- **Chrome consistency:** header, search overlay, toast, cart dock, and sheet share frosted dark material (`backdrop-blur`, hairline border, `--color-header` / `--color-surface`).

**Surface modes**

| Mode | Where | Density |
|---|---|---|
| Persuade (marketing) | Home, Nosotros, Contacto | Airy — `--space-unit`, one job per section |
| Operate (order) | Menú, carrito, portal | Denser — scannable rows, rectangular chips |

**Explicit don'ts (anti-patterns observed in legacy sections)**

- Closing CTA with Sunburst + floating sparkle badge
- Social gallery with rotated polaroids + pulsing circular Instagram button
- Menu category blocks may use orange or paper panel accents on `/menu` only, matching the print flyer while keeping web ordering affordances (thumbs + add)
- Header search icon that navigates away instead of opening search
- Toast/sheet/dock with mismatched radius, blur, or easing families
- `.cari-grain` must not override Tailwind `absolute` on full-bleed backgrounds (see `global.css`)

## Do's and Don'ts

**Do**

- Keep brand orange as the single accent
- Use `data-animate` + shared motion system for page continuity
- Prefer `client:load` for islands that can SSR as `null`
- Respect `prefers-reduced-motion`
- Extend hero patterns (photo + veil + display type) to Nosotros and quiet CTAs

**Don't**

- Introduce purple/indigo AI gradients or Inter/Roboto stacks
- Pill-shape product filters, cart chips, or menu category pills
- Overlay floating promo stickers on hero media
- Trust client-sent prices or invent testimonials
- Sunburst closers, polaroid social grids, or pulsing circular promo CTAs on public pages
