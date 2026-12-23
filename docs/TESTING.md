# Testing — Cari Salty Food

Estrategia en capas: unit/security (Vitest) · e2e (Playwright) · verificación de flujos (scripts) · LHCI en CI.

## 1. Capas y comandos

| Capa | Comando | Qué cubre |
|---|---|---|
| Typecheck | `npm run typecheck` | `astro check` (strict) |
| Lint | `npm run lint` | ESLint (astro + typescript) |
| Unit + security | `npm run test:unit` | Cart, uploads, orders, rates, hours, magic bytes, cron auth |
| Coverage | `npm run test:coverage` | Vitest coverage sobre `src/lib` (thresholds en `vitest.config.ts`) |
| E2E smoke | `npm run test:e2e` | Smoke de páginas, carrito, GM, API |
| Verificación dev | `npm run test:smoke` / `test:verify` | Perf + flujos carrito (requieren dev server) |
| Verificación prod | `npm run test:verify:prod` | Contra `VERIFY_PROD_URL` o argv |
| Build | `npm run build` | Compilación SSR |
| Lighthouse | `npm run lhci` | a11y ≥ 0.9, CLS ≤ 0.05 (CI levanta **dev server**, no `astro preview`) |

## 2. Unit / Security (Vitest)

- Config: `vitest.config.ts` (jsdom, `src/**/*.test.ts`).
- Suites clave: `orders.test.ts`, `rates.test.ts`, `cart.test.ts`, `mediaUpload.test.ts`, `hours.test.ts`, `apiSecurity.test.ts`, `portalPrivacy.test.ts`.

```bash
npm run test:unit
```

## 3. E2E (Playwright)

- Config: `playwright.config.ts` — proyectos `chromium` y `mobile` (CI solo `chromium`).
- Suite: `tests/smoke.spec.ts` + `tests/gm.spec.ts` (skip sin secrets GM) + `tests/staff.spec.ts` (circuito POS → cocina → cobro; skip sin `GM_TEST_*` y `SUPABASE_SERVICE_ROLE_KEY`).

```bash
npm run test:e2e -- --project=chromium
```

## 4. Scripts de verificación

Usan `chromium.launch()` sin `executablePath` (compatible CI/Linux). URL de prod configurable:

```bash
VERIFY_PROD_URL=https://tu-dominio.vercel.app npm run test:verify:prod
```

Requisito local: `npm run dev` en `:4321` (HMR puede colgar `networkidle` — ver AGENTS.md).

## 5. Staff y GM

El panel y las pantallas de staff se cierran con los mismos comandos de typecheck, unit, lint y build, más un recorrido en browser a escritorio y 390×844.

Comprobar sin dejar datos de prueba:

- `/gm` abre Pedidos. `?tab=ventas` abre Ventas y `?tab=salon` abre **Mesas**. `/salon` sigue siendo la pantalla del mesero.
- Ventas y Contabilidad cuentan pedidos con `pagado_at`. Un pedido sin cobro no entra en el total del período.
- Contenido guarda Horario, Textos y Fotos por separado. Titular, Pago Móvil e instrucciones viven en **Métodos de pago**.
- En GM, `Ctrl+K` busca las 13 secciones y un código de pedido. `?` lista los atajos de letra.
- Títulos de `/gm`, `/pos`, `/cocina`, `/salon`, `/reparto` y `/staff` salen de la marca (`GM · …`, `Caja · …`).

No hace falta crear un pedido nuevo para el smoke: alcanza con abrir un código que ya exista. No cambies `ops.cerrado` ni borres catálogo durante esa pasada.

La nota de esta capa está en [`STAFF-SCORECARD.md`](./STAFF-SCORECARD.md).

## 6. CI

`.github/workflows/ci.yml`: typecheck → lint → unit → build → e2e chromium → audit → LHCI.
