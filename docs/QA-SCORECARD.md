# QA Scorecard — Cari Salty Food

Fecha: **2027-01-01** · Verificado: `test:unit` **57/57 archivos · 421/421 tests** (+ `fiscalVe.test.ts` 4/4) · `typecheck` **359 archivos · 0 errores, 0 warnings** · `lint` **0 errores, 0 warnings** · `check:migrations` **19/19 compatibles** · build SSR OK · migraciones `49.0`–`54.0` aplicadas en `cari-dev` y producción.

## Metodología

Score por área (0–10) según verificación automatizada + inspección real del código.
"Verificado" = cubierto por tests/checks que corren en este repo. "Pendiente" = no cubierto aún.

## Score por área

| Área | Score | Verificado | Pendiente |
|---|---|---|---|
| Frontend / UX | **9.3** | Design tokens, cero pills en producto, `<picture>` AVIF/WebP, scroll `cari-scroll-ghost`, `ItemEditModal` con footer fijo fuera del scroll y `step="0.01"`, chips de notas rápidas y atajos `F1`–`F4`/`F2`/`/`/`F9`/`Ctrl+Enter`/`Esc` en POS | Auditoría axe completa del GM; tests `.test.tsx` de componentes |
| Backend / Datos | **9.4** | `zod`, recálculo server-side, `ops_ejecutar` idempotente, `pagos` solo agregado, `periodos_contables` con guard `checkPeriodoAbierto`, `tesoreria_*`, `fiscalVeServer` en `/api/pos/cobrar` y `/api/pos/pedidos`, descuento automático idempotente de recetas | Mover abonos/anulaciones de facturas a `ops_ejecutar`; IGTF 3% en monto cobrado |
| Admin / CMS GM | **9.3** | CRUD menú/promos/media/textos/reseñas/cupones, **Roles y permisos** (`49.0`), **Recetas y Food Cost** (`52.0`), **Tesorería** (`53.0`), **Libros fiscales CSV** y **Aging**, **Chequeo de salud** y `provision:client` | Edición inline de gastos/facturas/`categorias_gasto`; subida inline de logo en `/gm?tab=instalacion` |
| Security / RBAC | **9.5** | `authorizePermission()` en 22/22 APIs `/api/gm/*`, `GET /api/staff/permisos`, filtrado dinámico de tabs/atajos en `GmApp`, MFA `aal2` obligatorio en API y RLS (`mfa_admin_*`), rate limit durable KV/Upstash, `verificarModuloApi` fail-closed | Suspensión `activa = false` en `UsuariosPanel`; `membresias` multi-sucursal |
| Testing / CI | **9.2** | Fix Node 26 `localStorage` (`src/test/setup.ts`), 57+ suites unitarias, 19 migraciones compatibles verificadas, E2E Playwright, LHCI en CI | Tests `.test.tsx` de componentes; limpiar 37 hints de deprecación TS |
| White-label / Deploy | **9.2** | Base neutra sin fugas (`cleanDocLinks()`), `SUPABASE_URL` documentado, `provision:client` turnkey, guarda cruzada `delivery`/`pickup`, despliegue Vercel automático | Dominio propio, tiles comerciales de mapas, revisión licencia GSAP |

**Global: 9.3 / 10**

## Qué cerró desde el scorecard anterior (9.0 → 9.3)

- [x] Fix de entorno Node 26 en Vitest (`src/test/setup.ts`) — de 37 tests a **425+ tests unitarios**.
- [x] Roles y permisos granulares (`49.0`) aplicados en todas las APIs `/api/gm/*` y en la navegación de `GmApp`.
- [x] Contabilidad v2 (`50.0`), Tesorería (`53.0`), Cierres mensuales (`checkPeriodoAbierto`), Libros fiscales CSV y Aging de facturas.
- [x] POS Pro (Corte X/Z, caja chica `51.0`, recibos recientes, dividir cuenta, mover mesa, cupones, atajos, chips de notas).
- [x] Recetas / Food Cost (`52.0`) + snapshot fiscal VE y descuento automático idempotente al cobrar (`54.0`).
- [x] Instalador turnkey `provision:client`, chequeo de salud post-deploy y fix de `ItemEditModal` / `ModificadoresEditor`.

## Próximos hitos para seguir subiendo

- IGTF 3% aplicado al monto efectivamente cobrado cuando sea divisa.
- Estabilizar tasa BCV en `ops_arqueo` y retirar `computeArqueoEsperado` (ya marcado `@deprecated`).
- CRUD/edición de gastos, facturas y `categorias_gasto` desde la UI de Contabilidad.
- Suspensión de cuentas (`activa = false`) sin borrar historial en `UsuariosPanel`.
- Tests de componentes React (`.test.tsx`) y limpieza de los 37 hints TS.
