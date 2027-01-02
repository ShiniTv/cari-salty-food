<div align="center">

# Cari Salty Food

**Plataforma gastronómica full-stack de delivery, pick-up, POS, salón, cocina, reparto y contabilidad operativa.**

[![Astro 7](https://img.shields.io/badge/Astro-7.2-FF5D01?style=flat-square&logo=astro&logoColor=white)](https://astro.build)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev)
[![Tailwind CSS 4](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![Supabase](https://img.shields.io/badge/Supabase-Postgres_&_RLS-3ECF8E?style=flat-square&logo=supabase&logoColor=white)](https://supabase.com)
[![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Vitest](https://img.shields.io/badge/Vitest-425%2B_tests-6E9F18?style=flat-square&logo=vitest&logoColor=white)](https://vitest.dev)
[![Vercel](https://img.shields.io/badge/Deploy-Vercel_SSR-000000?style=flat-square&logo=vercel&logoColor=white)](https://cari-five.vercel.app)

[Ver sitio en vivo](https://cari-five.vercel.app) · [Documentación](#-documentación) · [Arranque rápido](#-arranque-rápido) · [Instalación para clientes](#-instalación-limpia--white-label)

</div>

---

## Descripción

**Cari Salty Food** es una plataforma completa para restaurantes y locales de comida rápida en Venezuela (precios bimoneda **USD / VES** con tasa BCV y soporte **USDT**). El sistema funciona como fuente única de verdad de extremo a extremo: desde la experiencia de compra del cliente hasta el punto de venta (POS), mesas de salón, pantalla de cocina (KDS), seguimiento GPS de repartidores, arqueos de caja, tesorería, recetas/food cost, fiscalidad Venezuela y panel administrativo **GM**.

Además, está diseñada como **plataforma white-label** lista para desplegarse en blanco para nuevos negocios con marca, módulos, catálogo, horarios y métodos de pago propios.

---

## Capturas del sistema

### Experiencia del cliente (Desktop)

| Inicio | Menú y categorías |
| :---: | :---: |
| ![Inicio desktop](docs/screenshots/home-desktop.png) | ![Menú desktop](docs/screenshots/menu-desktop.png) |

| Carrito y checkout bimoneda | Design system |
| :---: | :---: |
| ![Carrito desktop](docs/screenshots/cart-checkout.png) | ![Design system](docs/screenshots/design-system.png) |

### Experiencia mobile y acceso interno

| Inicio mobile | Menú mobile | Portal unificado de equipo |
| :---: | :---: | :---: |
| ![Inicio mobile](docs/screenshots/home-mobile.png) | ![Menú mobile](docs/screenshots/menu-mobile.png) | ![Acceso staff](docs/screenshots/staff-login.png) |

---

## Módulos y funcionalidades

### 1. Sitio público y pedidos web
- **Home y catálogo (`/`, `/menu`):** diseño editorial oscuro, categorías sticky, búsqueda instantánea, promos activas, modificadores/extras, combos y reseñas verificadas.
- **Carrito inteligente:** recálculo de precios **100% server-side**, cupones, notas por ítem, conversión en vivo USD → Bs (tasa BCV) y selección de delivery (con pin de mapa) o pick-up.
- **Portal de pedido (`/pedido/[codigo]`):** seguimiento en vivo del estado, datos de pago configurables (Pago Móvil, transferencia, Zelle, Binance USDT), subida de comprobante a bucket privado, repetición de pedido y rastreo del repartidor.

### 2. Operación en piso (`/pos`, `/salon`, `/cocina`, `/reparto`)
- **POS profesional (`/pos`):**
  - Toma de pedidos con atajos de teclado (`F1`–`F4`, `F2`/`/` buscar, `F9`/`Ctrl+Enter` confirmar, `Esc`).
  - **Chips de notas rápidas**, **cupones** server-side, campo rápido **CI/RIF** y soporte **offline** con cola idempotente (`posCola.ts`).
  - Cuentas abiertas por mesa, **mover mesa**, **dividir cuenta** (1–12 personas), referencia en cobro mixto y **recibos recientes / reimpresión**.
  - **Arqueo de caja:** turnos, **movimientos de caja chica**, **Corte X** y **Cierre Z** térmico en **58mm / 80mm**.
  - Bloqueo por **PIN de caja** y validación de stock en tiempo real.
- **Salón (`/salon`):** plano de mesas con QR individual (`/m/[token]`), rondas y estado de entrega.
- **Cocina KDS (`/cocina`):** tablero en tiempo real sin exponer montos ni datos sensibles del cliente.
- **Reparto (`/reparto`):** gestión de entregas asignadas y ubicación GPS en tiempo real (coordenadas redondeadas en el portal público).

### 3. Panel GM (`/gm`)
- **Catálogo y marketing:** menú, categorías, combos, modificadores (`ItemEditModal` con centavos exactos y footer fijo), cupones, media, reseñas y textos públicos.
- **Recetas, escandallos y Food Cost (`?tab=recetas`):** insumos, recetas por plato, costo unitario, margen bruto, alertas de stock bajo y **descuento automático idempotente** de insumos al cobrar.
- **Contabilidad operativa (`?tab=contabilidad`):**
  - Gastos, facturas de compra, proveedores (edición inline con **RIF / email / dirección**) y gestión de **categorías de gasto**.
  - **Cierres mensuales** con bloqueo server-side en meses cerrados (`409`).
  - **Tesorería y conciliación:** cuentas USD/VES/USDT, transferencias internas, comisiones e **importación CSV** de extractos bancarios.
  - **Libros fiscales CSV** (Compras y Ventas) y **Aging** de facturas (`Al día`, `1-30d`, `31-60d`, `+60d`).
  - Reportes ejecutivos en **Excel multi-hoja (`.xlsx`)** y **PDF A4**.
- **Fiscalidad Venezuela:** motor `fiscalVe.ts` (exento, IVA incluido/agregado, IGTF 3% en divisas) con snapshot persistido en cada pedido cobrado (`pedidos.fiscal_*`) y tickets térmicos no fiscales configurables.
- **Roles y permisos (`?tab=equipo`):**
  - Matriz editable de **25 permisos en 4 grupos** (`roles_config` + `rol_permisos`).
  - Autorización granular `authorizePermission()` en **todas las APIs `/api/gm/*`**.
  - Filtrado dinámico de pestañas y atajos en GM vía `GET /api/staff/permisos`.
  - Edición inline de nombre/alcance y **suspensión/reactivación de cuentas** sin borrar historial.
- **White-label y módulos (`?tab=marca`, `?tab=modulos`, `?tab=instalacion`):** identidad, paleta derivada por CSS vars, prefijo de pedido, toggles por módulo, chequeo de salud post-deploy e importador CSV de catálogo.

---

## Arquitectura y seguridad

| Capa | Tecnología / Estrategia |
|---|---|
| Frontend | Astro 7 (`output: "server"` en Vercel) + React 19 islands (`client:load`) + Tailwind CSS 4 |
| Base de datos | Supabase (PostgreSQL + RLS + Auth + Storage privado para comprobantes) |
| Integridad transaccional | RPCs idempotentes (`ops_ejecutar` + `Idempotency-Key`), libro `pagos` de solo agregado, triggers `ops_auditar` |
| Autenticación y MFA | Login unificado (`/staff`), **MFA TOTP (`aal2`)** obligatorio para administradores en API y RLS (`mfa_admin_*`) |
| Validación y bordes | `zod` en todos los endpoints, recálculo server-side, rate limit durable (Upstash / Vercel KV) |
| Media y rendimiento | `astro:assets` + `/_vercel/image`, fuentes self-hosted `@fontsource`, GSAP/Lenis con import dinámico |
| Calidad y CI/CD | GitHub Actions: `typecheck`, `lint`, `vitest`, `build`, `check:migrations`, Playwright E2E, `lhci` y `audit` |

### Estructura principal del repositorio

```text
src/
  pages/            Rutas SSR (index, menu, nosotros, contacto, pedido/[codigo],
                    m/[token], staff, gm, pos, salon, cocina, reparto, api/*)
  components/
    ui/             Header, Footer, OptImg, CariIcon, PriceTag, Skeletons…
    sections/       Hero, Categories, Featured, MenuCatalog, SocialProof…
    cart/           Cart, ModifierModal, AddToCartButton
    pos/            PosApp, Register, OpenTabs, CobroPanel, CajaArqueo, RecibosRecientes…
    salon/          SalonApp, SalonOrderComposer
    kitchen/        KitchenDisplay
    reparto/        RepartidorApp, useGpsSharing
    gm/             GmApp, ContabilidadPanel, TesoreriaPanel, RecetasPanel,
                    RolesPermisosPanel, UsuariosPanel, MarcaPanel, ModulosPanel…
    pedido/         PedidoPortal, PaymentSection, DeliveryTracker
  lib/              cart, orders, pos, caja, contabilidad, tesoreria, foodCost,
                    fiscalVe, librosFiscales, permisos, staffAuth, printTicket…
  styles/           tokens.css · global.css
supabase/
  migrations/       Migraciones SQL aditivas y compatibles (hasta 54.0)
scripts/            install-business, provision-client, export-neutral-base,
                    check-migrations, smoke-perf, verify-*
tests/              Playwright E2E (smoke, gm, staff)
docs/               Documentación técnica, operativa y capturas
```

---

## Arranque rápido

Requisitos: **Node ≥ 22.12** (compatible también con Node 26 via `src/test/setup.ts`).

```bash
npm install
cp .env.example .env.local   # completar con credenciales de Supabase
npm run dev                  # http://localhost:4321
```

> Dev server en background: `npm run dev -- --background` (ver [`AGENTS.md`](AGENTS.md)).

### Variables de entorno clave

| Variable | Uso |
|---|---|
| `PUBLIC_SUPABASE_URL` / `SUPABASE_URL` | URL del proyecto Supabase |
| `PUBLIC_SUPABASE_ANON_KEY` | Clave pública cliente |
| `SUPABASE_SERVICE_ROLE_KEY` | Solo servidor (pedidos, POS, GM, auditoría) |
| `PUBLIC_SITE_URL` | URL canónica del despliegue |
| `CRON_SECRET` | Protege `/api/cron/tasa` y monitoreo |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | Rate limit durable (Upstash / Vercel KV) |
| `PUBLIC_CARI_INSTALLATION` | Usar `clean` para instalaciones de clientes nuevos |

---

## Instalación limpia / White-label

El sistema soporta aprovisionar negocios nuevos sin datos ni marca de Cari Salty Food:

```bash
# 1. Exportar base neutra (opcional, repo dedicado al cliente)
npm run base:neutra -- --destino ../cliente-app --dominio https://cliente.com

# 2. Planificar e instalar (dry-run por defecto; usar --yes para ejecutar)
npm run provision:client -- --db <POSTGRES_URL> --nombre "Mi Restaurante" --dominio https://cliente.com
```

Ver guía paso a paso en [`docs/ONBOARDING_CLIENTE.md`](docs/ONBOARDING_CLIENTE.md) y [`docs/INSTALACION_LIMPIA.md`](docs/INSTALACION_LIMPIA.md).

---

## Testing y verificación

```bash
npm run lint                 # ESLint (0 errores, 0 warnings)
npm run typecheck            # astro check (0 errores, 0 warnings)
npm run test:unit            # Vitest (57+ archivos, 425+ tests)
npm run check:migrations     # Verifica compatibilidad aditiva de migraciones SQL
npm run build                # Build de producción SSR
npm run test:e2e             # Playwright E2E
npm run test:smoke           # Smoke de rendimiento (requiere dev server)
```

---

## Documentación

| Área | Documento |
|---|---|
| Arquitectura | [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) |
| Configuración local / Supabase | [`docs/SETUP.md`](docs/SETUP.md) |
| Flujo de pedidos y pagos | [`docs/ORDERS.md`](docs/ORDERS.md) · [`docs/PAGOS_AUDITORIA.md`](docs/PAGOS_AUDITORIA.md) |
| Roles, multiempresa y módulos | [`docs/MULTIEMPRESA.md`](docs/MULTIEMPRESA.md) · [`docs/MODULOS.md`](docs/MODULOS.md) |
| Seguridad y respaldos | [`docs/SEGURIDAD.md`](docs/SEGURIDAD.md) · [`docs/RESPALDOS.md`](docs/RESPALDOS.md) |
| Migraciones y entornos | [`docs/MIGRACIONES.md`](docs/MIGRACIONES.md) · [`docs/ENTORNOS.md`](docs/ENTORNOS.md) |
| Deploy y CI/CD | [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) |
| Instalación comercial / clientes | [`docs/INSTALACION_LIMPIA.md`](docs/INSTALACION_LIMPIA.md) · [`docs/ONBOARDING_CLIENTE.md`](docs/ONBOARDING_CLIENTE.md) · [`docs/BASE_NEUTRA.md`](docs/BASE_NEUTRA.md) |
| Calidad y scorecards | [`docs/TESTING.md`](docs/TESTING.md) · [`docs/QA-SCORECARD.md`](docs/QA-SCORECARD.md) · [`docs/STAFF-SCORECARD.md`](docs/STAFF-SCORECARD.md) |
| Validación comercial y pilotos | [`docs/VALIDACION_COMERCIAL.md`](docs/VALIDACION_COMERCIAL.md) · [`docs/SUSCRIPCIONES.md`](docs/SUSCRIPCIONES.md) · [`docs/SOPORTE_PILOTOS.md`](docs/SOPORTE_PILOTOS.md) |

---

## Estado actual

- **Producción:** https://cari-five.vercel.app *(dominio custom `carisaltyfood.com` pendiente de conexión)*
- **Calidad:** `lint` 0/0 · `typecheck` 360 archivos 0/0 · `test:unit` 57+ suites en verde · `check:migrations` 19/19 compatibles
- **Base de datos:** migraciones aplicadas hasta la `54.0` en desarrollo (`cari-dev`) y producción (`cari-salty-food`)
- **QA Scorecard:** **9.3 / 10** ([ver detalle](docs/QA-SCORECARD.md))
