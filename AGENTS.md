# AGENTS.md — Guía operativa de Cari Salty Food

> Leé esto primero. Es la fuente de verdad operativa del proyecto (comandos, convenciones, arquitectura, gotchas y deploy).

Sitio de delivery/pick-up para **Cari Salty Food** con panel **GM** privado. Stack: Astro 7 (SSR en Vercel) + React islands + Tailwind 4 + Supabase (Postgres/RLS/Auth/Storage). Documentación extensa en [`docs/`](README.md#documentación).

## 1. Comandos

### Dev server en background

```bash
npm run dev -- --background    # levanta y vuelve el prompt
# (opciones de background: status / logs / stop; usa el puerto 4321)
```

> Algunas tareas (verificar carrito, GM) requieren el dev server arriba en `http://localhost:4321`.

### Verificación

| Comando | Qué corre | Notas |
|---|---|---|
| `npm run test:unit` | Vitest (unit/security en `src/lib`) | Sin dev server |
| `npm run typecheck` | `astro check` | Sin dev server |
| `npm run lint` | ESLint | Sin dev server |
| `npm run build` | Build de producción SSR | Sin dev server |
| `npm run test:e2e` | Playwright smoke (8) | Levanta su propio server |
| `npm run test:e2e -- --project=chromium tests/gm.spec.ts` | E2E GM (login, CRUD precio, RLS deny, media) | Requiere credenciales de test; sin ellas hace skip |

> **E2E de GM**: definí `GM_TEST_EMAIL`/`GM_TEST_PASSWORD` (cuenta GM real en Supabase) en el entorno; hace skip si faltan. Opcional: `GM_TEST_VIEWER_EMAIL`/`GM_TEST_VIEWER_PASSWORD` para el test de deny (cuenta sin rol GM). Los tests crean un ítem/archivo de prueba con id `e2e-…` y lo eliminan al final.
| `npm run test:smoke` | `scripts/smoke-perf.mjs` (16) | Requiere dev server |
| `npm run test:verify` | botones (10) + cart-flow (9) + menu-add (3) | Requiere dev server |
| `npm run test:verify:prod` | `scripts/verify-prod.mjs` (6) | Contra producción |
| `npm run test:staff` | `scripts/check-hydration.mjs`: `/gm`, `/pos`, `/cocina` hidratan sin errores de consola | Requiere dev server |
| `npm run test:e2e -- --project=chromium tests/staff.spec.ts` | Circuito POS → cocina → cobro | Necesita `GM_TEST_*` **y** `SUPABASE_SERVICE_ROLE_KEY`; sin eso hace skip |
| `npm run test:security` | Suites de `src/lib/orders.test.ts` | Sin dev server |

Flujo recomendado tras editar: `npm run test:unit` → `npm run build` → (si toca UI/carrito) `npm run test:verify`.

### Limpiar datos de prueba

```bash
npm run data:reset-demo # dry run: solo reporta qué borraría
npm run data:reset-demo -- --yes # borra de verdad
```

Solo funciona con `CARI_ENV=local` o `CARI_ENV=test` y un destino autorizado; además, la base debe tener habilitada la limpieza. Ver [docs/ENTORNOS.md](docs/ENTORNOS.md).

Vacía **todos** los pedidos (y sus comprobantes en `payment-proofs`) y los restos que dejan los E2E (`items` con id `e2e-…` y su media). No toca catálogo, reseñas, contenido, tasas, perfiles ni zonas de delivery. Necesita `SUPABASE_SERVICE_ROLE_KEY` en `.env.local`; es irreversible.

### Deploy

```bash
git push origin main      # CI (GitHub Actions) + auto-deploy Vercel
npx vercel --prod         # deploy manual alternativo
```

## 2. Convenciones

- **Islands React con `client:load`**, nunca `client:visible` en componentes que pueden renderizar `null` en SSR (rompe el carrito/toast en la hidratación visible).
- **Claves de imagen `/media/*`**: resuelve con `LOCAL_MEDIA[key].src` (fallback a la key). Las imágenes viven en `src/assets/media/`; no asumas que existe `public/media/<archivo>`.
- **Tokens de diseño** (`src/styles/tokens.css`) en vez de valores hardcodeados (colores, radios, espaciado).
- **Sin `rounded-full`** en UI de producto/carrito (estética "premium deluxe"); reservarlo solo para badges/botones circulares.
- **Precios en USD** como números; el formateo va por componente (`PriceTag`).
- **`zod` para validación** en los bordes de API (`src/lib/orders.ts`); nunca confíes en el precio del cliente.
- **Service role solo en server** (`SUPABASE_SERVICE_ROLE_KEY`); en cliente solo `PUBLIC_*`. Jamás commitear secrets.

## 3. Arquitectura en 30 segundos

- **Render:** SSR (`output: "server"`) con islands React; estáticos bajo demanda (ver `docs/ARCHITECTURE.md`).
- **Catálogo:** Supabase como fuente real con **fallback local** (`src/data/menu.ts`) cuando no hay DB/service key → el sitio nunca muere sin backend.
- **Carrito:** store en `src/lib/cart.ts` + UI en `src/components/cart/Cart.tsx` + ticket/toast en `Layout.astro`. Botones "Ver pedido" aparecen solo cuando `count > 0` (Header con `.cari-cart-active`).
- **Pedidos:** `POST /api/pedidos` (service role, recálculo server-side, código `CARI-XXXX`). Portal `/pedido/[codigo]`. WhatsApp = canal de aviso, no la fuente (ver `docs/ORDERS.md`).
- **Roles de staff:** un solo login de Supabase; la ruta depende de `profiles.role`. `gm` = admin (todo, `/gm`), `recepcion` = caja/POS (`/pos`), `cocina` = KDS (`/cocina`), `mesero` = salón/mesas (`/salon`), `repartidor` = sus entregas y GPS (`/reparto`). El mapeo vive en `src/lib/roles.ts` y el gate de UI en `src/components/staff/StaffAuthGate.tsx`; el límite real es RLS (`is_gm()` para catálogo/precios/contenido/mesas, `is_staff()` para `pedidos` y lectura de `mesas`, con mesero acotado a `tipo = 'local'`).
- **POS:** `POST /api/pos/pedidos` valida el JWT del empleado con `authorizeStaff` (`src/lib/staffAuth.ts`) y recalcula precios igual que el checkout público. El estado inicial sale de `initialEstadoForPos` (`src/lib/pos.ts`): en local va directo a cocina y queda como cuenta abierta (se cobra al final, como es costumbre en Venezuela); delivery y pickup esperan el pago. A diferencia del endpoint público, el POS ignora el horario: si hay cajero, el local está abierto.
- **Media:** `astro:assets` + `imageService` de Vercel (`/_vercel/image`); fuentes self-hosted; comprobantes de pago en bucket privado.
- **Caching/ISR:** solo `/404` y `/design-system` con ISR; páginas de contenido (`/`, `/menu`, `/nosotros`, `/contacto`) dinámicas para reflejar al instante los cambios del panel GM.

## 4. Gotchas

- **`_jsxDEV is not a function` en dev** → cache Vite obsoleta: borrar `node_modules/.vite` y reiniciar el dev server.
- **Isla que queda en el skeleton y nunca hidrata** (sin errores en consola y con los módulos compilando 200 en Vite) → misma causa: cache Vite obsoleta tras agregar varios archivos nuevos. `npx astro dev stop`, borrar `node_modules/.vite`, levantar de nuevo. `npm run test:staff` lo detecta.
- **Playwright "Executable doesn't exist"** → `npx playwright install chromium`. Los scripts `scripts/verify-*.mjs` usan `chromium.launch()` sin path hardcodeado.
- **Menú sin cambios del panel** → `/menu` debe responder `cache=MISS` (excluida de ISR). Si vuelve `HIT`, revisar `astro.config.mjs`.
- **GM no guarda** → verificar rol `gm` en `public.profiles` y que `SUPABASE_SERVICE_ROLE_KEY` exista en el entorno (server), no solo en `.env.local` local.
- **El rol vive solo en `public.profiles`**: `is_gm()`/`is_staff()` también aceptan el rol desde `auth.jwt() -> app_metadata -> role`, así que si el rol estuviera en los dos lados, bajarle el rol a alguien en `profiles` no lo revocaría (el claim viejo del JWT seguiría dando acceso). `POST /api/gm/usuarios` crea la cuenta **sin** `app_metadata.role` y setea `profiles.role` aparte; el `PATCH` sincroniza `app_metadata` solo si la cuenta ya lo traía (cuentas viejas). No empieces a setear `app_metadata.role` en cuentas nuevas.
- **No renombrar `gm` a `admin`**: `is_gm()` está referenciada por ~15 políticas RLS y por la cuenta admin en producción. Los roles nuevos (`recepcion`, `cocina`) se suman vía `is_staff()`, que solo alcanza `pedidos`; el catálogo, precios y contenido siguen siendo gm-only.
- **Pedidos del POS nunca se insertan desde el navegador**: `pedidos` no tiene policy de insert para `anon`/`authenticated` a propósito (es lo que impide manipular precios). El POS entra por `POST /api/pos/pedidos`, que valida el JWT del empleado en el server y recalcula igual que el checkout público. Borrar una carga errónea o un duplicado entra por `DELETE /api/pos/pedidos` (solo `gm`/`recepcion`); tampoco hay policy de delete en RLS.
- **El trigger `pedidos_guard_staff_update`** bloquea que `recepcion`/`cocina` toquen montos, `items_json`, `codigo` o `telefono`: RLS es a nivel de fila, así que la restricción por columna se hace en el trigger.
- **Edge function `create-pedido`** fue eliminada del repo; los pedidos entran solo por `/api/pedidos`.
- **Rate limit** de pedidos/portal/comprobante es durable via Upstash/Vercel KV REST (`src/lib/ratelimit.ts`); en producción es obligatorio y responde 503 si no está disponible. Solo desarrollo y pruebas usan fallback in-memory. Config: `KV_REST_API_URL`/`KV_REST_API_TOKEN` o `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN`.
- **CI no puede crear pedidos**: el step de `test:e2e` exporta solo `PUBLIC_SUPABASE_*` y las credenciales `GM_TEST_*`, no `SUPABASE_SERVICE_ROLE_KEY`. Sin esa key `createServiceClient()` es `null`: `/api/pos/pedidos` responde **503**; el checkout público puede devolver `200` con `stored:false` (código fantasma). El carrito **no** vacía el pedido en ese caso. Los tests que crean pedidos (`smoke.spec.ts` "recalculates known item" y todo `staff.spec.ts`) hacen **skip** en CI sin la key. Localmente alcanza con tenerla en el entorno junto a `GM_TEST_EMAIL`/`GM_TEST_PASSWORD`.
- **Comprobantes en POS**: la política `payment_proofs_staff_read` permite solo a `gm` y `recepcion` firmar URLs del bucket privado. `cocina` y `mesero` quedan excluidos desde `20261128000015_hardening_and_realtime_mesas.sql`.
- **`CRON_SECRET`** es obligatorio en producción: sin él `/api/cron/tasa` responde 503.
- **`ALERT_WEBHOOK_URL`** (opcional) recibe POST JSON en fallos de API (`src/lib/observability.ts`).
- **CSP en `vercel.json`**: `script-src 'unsafe-inline'` es necesario por los scripts inline que emite Astro (island hydration + theme); los nonces requieren una integración custom que no existe. `'unsafe-eval'` no lo usa GSAP 3.15 (verificado en bundle) y solo aparece en libs de server (Supabase, node-side); quitarlo del cliente es viable pero hay que validar animaciones en prod antes.
- **Repartidor fuera de `is_staff()`**: `repartidor` solo ve sus pedidos (`pedidos_repartidor_read/update`) y su propia fila de `repartidor_ubicaciones`. No agregarlo a `is_staff()`: esa función abre `pedidos` a todo el personal. `cocina`/`mesero` tampoco leen la ubicación de los repartidores (solo `gm`/`recepcion`).
- **`repartidor_ubicaciones` guarda solo la última posición** (una fila por repartidor). La purga de 1 día la hace `purge_repartidor_ubicaciones()` por pg_cron (si la extensión está activa). No agregar historial sin revisar la política de privacidad.
- **Ubicación del cliente siempre redondeada** (3 decimales) y solo por `GET /api/pedidos/[codigo]/ubicacion`. Nunca exponer `repartidor_ubicaciones` ni coordenadas exactas al anónimo; el Realtime de esa tabla es solo para staff.
- **`geolocation=(self)` en `vercel.json`** (`Permissions-Policy`): con `geolocation=()` el GPS del repartidor y el pin del checkout quedan bloqueados sin mensaje claro.
- **iOS suspende el GPS en segundo plano** (PWA/Safari): el repartidor debe tener `/reparto` abierto y la pantalla encendida. Ruta de app nativa para iPhone aún pendiente de decisión (ver `docs/ORDERS.md` §5).
- **Tiles de OpenStreetMap** (`TILE_URL` en `src/components/map/mapCore.ts`) no son para tráfico masivo: antes de escalar cambiar a un proveedor con API key.
- **Leaflet solo con import dinámico** (`loadLeaflet()`): importarlo estático rompe el SSR por `window`.
- **`site` en `astro.config.mjs`** apunta a `https://carisaltyfood.com` (canonical/OG/sitemap) aunque el dominio aún no está conectado en Vercel (sirve en `https://cari-five.vercel.app`).
- **`test:verify` cuelga en `networkidle`** contra el dev server: el WebSocket de HMR de Vite (`ws://localhost:4321`) nunca cierra y `waitUntil: "networkidle"` de Playwright lo cuenta como conexión activa. Es ambiental (no es una regresión); para correrlos localmente hay que apuntar a un server sin HMR (ej. `node scripts/verify-buttons.mjs http://<prod>`) o usar un timepo más generoso.
- **Tasa BCV tiene un cert TLS de cadena incompleta** (`UNABLE_TO_VERIFY_LEAF_SIGNATURE`): el `fetch` estándar de Node lo rechaza y `/api/tasa` quedaba en 503. `src/lib/rates.ts` agrega el certificado intermedio de `src/lib/bcvCertificate.ts` vía `node:https` **solo para ese origen público**, manteniendo `rejectUnauthorized: true`. La tasa se persiste en `exchange_rates` (cron en `vercel.json` 11:00/17:00 UTC + stale-while-revalidate en `/api/tasa`).
- **`astro preview` falla con el adapter Vercel** (en cualquier OS): error "the @astrojs/vercel adapter does not support the preview command". El gate LHCI en CI levanta el **dev server** (`npm run dev -- --port 4321 --host 127.0.0.1`) vía `lighthouserc.json`; si lo tocás, no vuelvas a apuntar a `npm run preview`. Los asserts son solo a11y/CLS (independientes del modo), performance va en `warn`.

## 5. Conteo de archivos clave

- API: `src/pages/api/pedidos.ts` (POST), `api/pedidos/[codigo].ts` (GET), `api/pedidos/[codigo]/comprobante.ts` (POST), `api/pos/pedidos.ts` (POST, staff), `api/catalog.ts`, `api/cron/tasa.ts`, `api/tasa.ts`.
- Panel GM: `src/pages/gm/` + `src/components/gm/` (login, CRUD menú/promos/media/textos, pedidos, ventas, equipo).
- Gestión de usuarios: `src/pages/api/gm/usuarios.ts` (GET/POST/PATCH/DELETE, gm-only, service role) + `src/components/gm/UsuariosPanel.tsx` (pestaña **Equipo**). Alta de cuentas de recepción/cocina sin entrar a Supabase. Guards: nadie puede cambiarse el rol ni borrarse a sí mismo, y siempre tiene que quedar un `gm` (`src/lib/staffUsers.ts`).
- Contabilidad operativa: `src/pages/api/gm/contabilidad/{gastos,proveedores,facturas,resumen}.ts` (gm-only, service role) + `src/components/gm/ContabilidadPanel.tsx` (pestaña **Contabilidad**, atajo `K`) + `src/lib/contabilidad.ts`. Libro en USD con conversión de VES por tasa; ingresos calculados desde `pedidos.pagado_at` (excluyendo cancelados/no disponibles).
- Métodos de pago y tasa USDT: `src/pages/api/gm/metodos-pago.ts` (CRUD gm-only) + `src/pages/api/gm/tasa-usdt.ts` (tasa USDT automática Binance P2P/DolarApi + override manual) + `src/components/gm/MetodosPagoPanel.tsx` (pestaña **Métodos de pago**, atajo `G`) + `src/components/pedido/PaymentSection.tsx` (selector de método, cálculo `total_bs / tasa_usdt` en USDT, copia dato por dato limpia para bancos VE) + `src/lib/metodosPago.ts`. RLS de `metodos_pago` es `gm-only`; los datos bancarios se sirven solo vía `GET /api/pedidos/[codigo]` durante estados de pago.
- Reparto: `src/pages/reparto.astro` + `src/components/reparto/` (`RepartidorApp`, `useGpsSharing`), panel GM en `src/components/gm/RepartoPanel.tsx` (pestaña **Reparto**), tracker del cliente `src/components/pedido/DeliveryTracker.tsx`, endpoint `src/pages/api/pedidos/[codigo]/ubicacion.ts`, lógica en `src/lib/reparto.ts` + `src/lib/geo.ts`, mapas en `src/components/map/` (`LocationPicker`, `LiveMap`, `mapCore.ts`).
- Pantallas de staff: `src/pages/pos/` + `src/components/pos/` (caja: `Register`, `WebOrders`, `OpenTabs`, `CajaArqueo`), `src/pages/salon/` + `src/components/salon/` (mesero: `SalonApp`, `SalonOrderComposer`), `src/pages/cocina/` + `src/components/kitchen/` (KDS), `src/components/staff/StaffAuthGate.tsx` (login + rol), `src/components/staff/ProofModal.tsx` (visor de comprobantes con zoom/pan/rotación + cuenta + monto USDT), `src/lib/roles.ts` (rutas y transiciones por rol).
- Arqueo de caja, tickets VE y reportes ejecutivos: `src/pages/api/pos/caja.ts` (GET/POST/PATCH, `gm`/`recepcion`, service role, tabla `caja_turnos` con único turno abierto por índice parcial) + `src/lib/caja.ts` + `src/components/pos/CajaArqueo.tsx` (y resumen de cierres en `SalesDashboard.tsx`); tickets térmicos formato Venezuela 58mm/80mm (`NOTA DE ENTREGA / RECIBO`, `PRE-CUENTA`, `COMANDA DE COCINA`, `DOCUMENTO NO FISCAL`, RIF, Razón social, desglose Exento/IVA 16%/IGTF 3%, bimoneda Bs/USD/BCV/USDT) en `src/lib/printTicket.ts` configurables desde GM → Sitio → Marca (`MarcaPanel.tsx`, `src/lib/useBrand.ts`); reportes ejecutivos en Excel multi-hoja (`.xlsx`, `exceljs` con import dinámico en `src/lib/exportExcel.ts`) y PDF A4 (`src/lib/printReport.ts`) con endpoint `GET /api/gm/reportes/ventas` (filtro por rango de fechas VE) en `SalesDashboard.tsx` y `ContabilidadPanel.tsx`; lookup liviano de nombres de cuenta para recepción en `src/pages/api/pos/metodos-pago.ts`.
- Modificadores y cupones: `items.modificadores` (jsonb) + `src/lib/modificadores.ts` + `src/components/cart/ModifierModal.tsx` + `src/components/gm/ModificadoresEditor.tsx` (en `ItemEditModal.tsx`), con recálculo server-side en `recalculatePedido`; cupones en `public.cupones` (RLS `gm-only`) + `src/lib/cupones.ts` + `POST /api/cupones/validar` (público, rate-limited) + `/api/gm/cupones` (CRUD gm-only) + `src/components/gm/CuponesPanel.tsx` (sub-pestaña en **Promos**).
- White-label: `src/lib/brand.ts` resuelve identidad (`brand.*` en `site_content`: nombre, subtítulo, slogan, tagline, logo, color primario hex con paleta derivada por CSS vars, prefijo de pedido, WhatsApp, Instagram, dirección) aplicada en `Layout.astro`, `Header.astro`, `Footer.astro`, `/api/pedidos` y `/api/pos/pedidos`; editor visual en `src/components/gm/MarcaPanel.tsx` (pestaña **Marca**, atajo `B`); playbook comercial en `docs/ONBOARDING_CLIENTE.md`.
- Exportaciones CSV y retención: `src/lib/csv.ts` (UTF-8 BOM para Excel + protección contra formula-injection) usado para exportar Ventas y Arqueos en `SalesDashboard.tsx` y Gastos en `ContabilidadPanel.tsx`; botón **Repetir pedido** en `PedidoPortal.tsx` (`/pedido/[codigo]`) recarga los ítems en `cartStore` y lleva a `/menu`.
- Mesas del salón: `src/pages/api/gm/mesas.ts` (GET staff, POST/PATCH/DELETE gm-only) + `src/components/gm/MesasPanel.tsx` (pestaña **Salón**) + `src/lib/mesas.ts`.
- Chrome de staff: `src/components/staff/StaffHeader.tsx` exporta `StaffHeader` (barra frosted igual a la pública + flyout estilo Apple, animado en `global.css` con `.staff-flyout*`) y `StaffHero` (banda con el título de la pantalla). Lo usan POS, cocina y GM; el GM ya no tiene barra lateral y sus secciones salen de `src/components/gm/tabs.ts`.
- Migraciones Supabase: `supabase/migrations/` (schema · seed · GM/security · pedidos ops · rates · reseñas · realtime · delivery/ops · indexes · staff roles).
- CI: `.github/workflows/ci.yml` (Node 22, typecheck, lint, vitest, build, playwright chromium, audit, LHCI, migraciones en Supabase temporal, RLS, concurrencia y restauración).

## 6. Preparación para plataforma comercial

- Entornos separados: [docs/ENTORNOS.md](docs/ENTORNOS.md). Respaldos cifrados y restauración: [docs/RESPALDOS.md](docs/RESPALDOS.md) (`npm run test:restore`).
- Migraciones compatibles: [docs/MIGRACIONES.md](docs/MIGRACIONES.md) (`npm run check:migrations`, `npm run test:db`). Publicación controlada por CI: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
- Organizaciones, sucursales, cajas y membresías: [docs/MULTIEMPRESA.md](docs/MULTIEMPRESA.md).
- Pagos de solo agregado, auditoría, anulaciones e idempotencia: [docs/PAGOS_AUDITORIA.md](docs/PAGOS_AUDITORIA.md). Las operaciones del servidor pasan por `public.ops_ejecutar` (`src/lib/operaciones.ts`).
- Validación comercial: [docs/VALIDACION_COMERCIAL.md](docs/VALIDACION_COMERCIAL.md).
- Seguridad y monitoreo: [docs/SEGURIDAD.md](docs/SEGURIDAD.md). Los administradores requieren MFA; el portal usa tokens largos y los enlaces antiguos vencen el 28 de febrero de 2027.
- Reportes: `supabase/migrations/20261227000036_reportes_sql.sql` calcula ventas y contabilidad en SQL; las exportaciones recorren todas las páginas (`src/lib/reportes.ts`).
- Instalación limpia de negocios nuevos: [docs/INSTALACION_LIMPIA.md](docs/INSTALACION_LIMPIA.md) (`npm run install:business`, `PUBLIC_CARI_INSTALLATION=clean`). Sin esa configuración se conserva CARI.
- Módulos por negocio: [docs/MODULOS.md](docs/MODULOS.md). Configuración en `site_content` (`modulos.*`), lógica en `src/lib/modulos.ts` y panel en `/gm?tab=modulos`. Sin configuración todo está activo.
- Pedidos del POS sin conexión: `src/lib/posCola.ts` + `src/components/pos/ColaSinConexion.tsx`. `envio_diferido` queda fuera del resumen de idempotencia para que corregir el total esperado conserve la misma clave. Procedimiento en [docs/SOPORTE_PILOTOS.md](docs/SOPORTE_PILOTOS.md).
- Prueba de carga sobre PostgreSQL local desechable: [docs/PRUEBA_CARGA.md](docs/PRUEBA_CARGA.md) (`npm run test:load`). Aplicá `supabase/migrations/20261227000048_rendimiento_carga.sql` antes de medir o publicar: evalúa RLS una vez por consulta y deja los códigos nuevos en 6 caracteres.
- Base neutra sin contenido de CARI: [docs/BASE_NEUTRA.md](docs/BASE_NEUTRA.md) (`npm run base:neutra`).
- Suscripciones de pilotos, exportación y costos: [docs/SUSCRIPCIONES.md](docs/SUSCRIPCIONES.md). Solo la plataforma cambia la suscripción (`scripts/plataforma.mjs`); sin suscripción configurada no hay restricciones. Soporte y continuidad: [docs/SOPORTE_PILOTOS.md](docs/SOPORTE_PILOTOS.md).
