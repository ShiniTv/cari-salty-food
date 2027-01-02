# QA Scorecard — Cari Salty Food

Fecha: **2027-01-02** · Verificado: `test:unit` **63/63 archivos · 440/440 tests** (5 suites `.test.tsx`) · `typecheck` **365 archivos · 0 errores, 0 warnings, 0 hints** · `lint` **0 errores, 0 warnings** · `check:migrations` **20/20 compatibles** · migraciones `49.0`–`55.0`.

## Metodología

Score por área (0–10) según verificación automatizada + inspección real del código.
"Verificado" = cubierto por tests/checks que corren en este repo. "Pendiente" = no cubierto aún.

## Score por área

| Área | Score | Verificado | Pendiente |
|---|---|---|---|
| Frontend / UX | **9.5** | Design tokens, cero pills en producto, `<picture>` AVIF/WebP, scroll `cari-scroll-ghost`, `ItemEditModal` con footer fijo fuera del scroll y `step="0.01"`, chips de notas rápidas, campo rápido CI/RIF y atajos `F1`–`F4`/`F2`/`/`/`F9`/`Ctrl+Enter`/`Esc` en POS, 5 suites `.test.tsx` (`ConfirmDialog`, `StaffTotal`, `InstalacionSaludCard`, `PeriodosContablesCard`, `UsuariosPanel`) | Auditoría axe completa del GM en Playwright |
| Backend / Datos | **9.6** | `zod`, recálculo server-side, `ops_ejecutar` idempotente, `pagos` solo agregado, `periodos_contables` con guard `checkPeriodoAbierto`, `tesoreria_*` con importación CSV, `fiscalVeServer` con **IGTF 3% aplicado solo al monto en divisa** en pagos mixtos, descuento automático idempotente de recetas, **RPCs atómicos `ops_gasto_registrar`/`ops_gasto_anular`/`ops_factura_anular` (`55.0`)** con fallback limpio | Aplicar migración `55.0` en `cari-dev` y producción |
| Admin / CMS GM | **9.6** | CRUD menú/promos/media/textos/reseñas/cupones, **Roles y permisos** (`49.0`), **Recetas y Food Cost** (`52.0`), **Tesorería** (`53.0`), **Libros fiscales CSV** y **Aging**, edición inline de proveedores/gastos/facturas y CRUD de `categorias_gasto`, **Chequeo de salud**, `provision:client` y **subida inline de logo en `/gm?tab=instalacion`** | — |
| Security / RBAC | **9.6** | `authorizePermission()` en 22/22 APIs `/api/gm/*`, `GET /api/staff/permisos`, filtrado dinámico de tabs/atajos en `GmApp`, MFA `aal2` obligatorio en API y RLS (`mfa_admin_*`), rate limit durable KV/Upstash, `verificarModuloApi` fail-closed, **suspensión `activa = false` en `UsuariosPanel`**, `printQr` sin `document.write` | Multi-sucursal (`membresias` ya existe en DB; habilitar UI al operar varias sedes) |
| Testing / CI | **9.5** | Fix Node 26 `localStorage` (`src/test/setup.ts`), **63/63 suites (440 tests)** con `.test.{ts,tsx}` habilitado, **0 hints TS de deprecación**, **20/20 migraciones compatibles**, E2E Playwright, LHCI en CI | Ampliar `.test.tsx` a `Register` y `ContabilidadPanel` |
| White-label / Deploy | **9.2** | Base neutra sin fugas (`cleanDocLinks()`), `SUPABASE_URL` documentado, `provision:client` turnkey, guarda cruzada `delivery`/`pickup`, despliegue Vercel automático | Dominio propio, tiles comerciales de mapas, revisión licencia GSAP |

**Global: 9.5 / 10**

## Qué cerró desde el scorecard anterior (9.3 → 9.5)

- [x] **IGTF 3% en pagos mixtos**: `computeFiscalBreakdown` y `guardarFiscalPedidoSafe` aplican el 3% únicamente sobre la porción efectivamente pagada en divisa (`montoDivisaUsd`), acotada al total con IVA.
- [x] **Contabilidad atómica (`55.0`)**: nuevos RPCs `ops_gasto_registrar`, `ops_gasto_anular` y `ops_factura_anular` con bloqueo `FOR UPDATE`, validación de `periodos_contables` y recálculo de estado dentro de la misma transacción.
- [x] **Contabilidad editable**: edición inline de proveedores, **gastos** y **facturas** (validando `checkPeriodoAbierto` en API) y endpoint/UI para `categorias_gasto`.
- [x] **Subida inline de logo** en `/gm?tab=instalacion` (con subida a `menu-media`, registro en `media_assets` y actualización de `brand.logo_url`).
- [x] **Equipo**: suspensión/reactivación de cuentas (`activa = false`) sin borrar historial en `UsuariosPanel`.
- [x] **Tesorería**: importación de extractos bancarios desde CSV.
- [x] **Limpieza TS total**: retirados `computeArqueoEsperado`, `checkRateLimit` legado y `businessName` en `printTicket`; `returnValue`, `execCommand` y `document.write` saneados → **`astro check`: 0 errores, 0 warnings, 0 hints**.
- [x] **Tests de componentes React (`.test.tsx`)**: habilitados en `vitest.config.ts` (`src/**/*.test.{ts,tsx}`) con **5 suites** (`ConfirmDialog`, `StaffTotal`, `InstalacionSaludCard`, `PeriodosContablesCard`, `UsuariosPanel`).

## Pendientes restantes

- Aplicar la migración aditiva `20270102000055_ops_contabilidad.sql` en `cari-dev` y producción.
- Auditoría axe completa del GM en Playwright y tests `.test.tsx` para `Register` / `ContabilidadPanel`.
- Multi-sucursal (`membresias` ya existe en esquema; habilitar UI/flujo al operar varias sedes).
- Externos / negocio: dominio propio, tiles comerciales de mapas y revisión de licencia GSAP.
