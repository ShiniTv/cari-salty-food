# Testing — Cari Salty Food

Estrategia en 3 capas: unit/security (Vitest) · e2e (Playwright) · verificación de flujos (scripts Playwright).

## 1. Capas y comandos

| Capa | Comando | Qué cubre |
|---|---|---|
| Unit + security | `npm run test:unit` | Lógica de carrito, validación de uploads, precios/estados de pedidos (20 tests) |
| E2E smoke | `npm run test:e2e` | Smoke de páginas, carrito, GM shell, API (8 tests) |
| Verificación dev | `npm run test:smoke` | Rendimiento/estática + carrito en dev (16 checks) |
| Verificación dev | `npm run test:verify` | Flujo completo carrito (9) + menú (3) + botones desktop/mobile (10) |
| Verificación prod | `npm run test:verify:prod` | Producción: carga, imágenes, menú, carrito, contacto (6) + botones (10) |
| Build | `npm run build` | Compilación de producción (SSR + ISR + estáticos) |
| Lighthouse | `npm run lhci` | LHCI local (asserts en `lighthouserc.json`) |

## 2. Unit / Security (Vitest)

- Config: `vitest.config.ts` (jsdom, `src/**/*.test.ts`).
- Suites:

| Archivo | Tema |
|---|---|
| `src/lib/cart.test.ts` | Store del carrito (agregar, qty, remover, persistencia, eventos) |
| `src/lib/mediaUpload.test.ts` | Validación MIME/tamaño de uploads |
| `src/lib/orders.test.ts` | `recalculatePedido`, código, rate limiting, esquemas `zod` |

```bash
npm run test:unit
```

## 3. E2E (Playwright)

- Config: `playwright.config.ts` — `baseURL` localhost:4321, `webServer` levanta `astro dev` con `--force`
  (reusa un server existente en el puerto), proyectos `chromium` y `mobile` (CI usa solo `chromium`).
- Suite: `tests/smoke.spec.ts` — home, menú, contacto, GM shell (noindex), carrito→barra, nav móvil,
  API (rechazo y recálculo).

```bash
npm run test:e2e -- --project=chromium
```

> En CI se instala el navegador con `npx playwright install --with-deps chromium`.
> Local, si Playwright falla con `Executable doesn't exist`, corré `npx playwright install chromium`.

## 4. Verificación de flujos (scripts/)

Scripts Playwright con EXE hardcodeado en `scripts/` (actualizar la ruta si cambia la versión de Chromium).
Requisitos: dev server en `http://localhost:4321` (`npm run dev -- --background`) y menú con datos.

| Script | Checks | Cubre |
|---|---|---|
| `scripts/smoke-perf.mjs` | 16 | Fuentes self-hosted (sin 404), hero `srcset`, DM Sans aplicada, categorías con imágenes, lenis/gsap en home, `/menu` sin gsap, "agregar" + header "Ver pedido", nosotros/contacto |
| `scripts/verify-cart-flow.mjs` | 9 | Barra + header visibles con ítems, badge/aria, panel abre desde header y desde barra, consola limpia |
| `scripts/verify-menu-add.mjs` | 3 | Agregar desde `/menu`, barra aparece, panel abre |
| `scripts/verify-buttons.mjs` | 10 | **Desktop + mobile**: nada visible con carrito vacío, botón superior (pill/compacto) + barra al agregar, ambos abren el panel, consola limpia |
| `scripts/verify-prod.mjs` | 6 | Producción: home, imagen vía `/_vercel/image`, menú con Supabase, agregar, contacto, consola |

```bash
npm run test:smoke
npm run test:verify
npm run test:verify:prod
```

> `test:verify:prod` valida el deploy publicado (apunta a `https://cari-five.vercel.app`).

## 5. Lighthouse

`lighthouserc.json` — corre contra `/` y `/menu` en `npm run preview`:

- `categories:accessibility ≥ 0.9` (error)
- `categories:performance ≥ 0.9` (warn)
- `cumulative-layout-shift ≤ 0.05` (error)

```bash
npm run lhci
```

> El gate de LHCI en CI (fallar el build si no cumple) está pendiente — ver `docs/GAP-PLAN-10.md`.

## 6. Cobertura actual (referencia)

- **Unit:** 20/20 · **E2E:** 8/8 · **Smoke:** 16/16 · **Botones:** 10/10 · **Prod:** 6/6 · **Audit:** 0 high
