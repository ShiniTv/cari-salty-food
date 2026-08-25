# Setup — Cari Salty Food

Instalación local, bootstrap de Supabase, variables de entorno y primer arranque del panel GM.

## 1. Requisitos

- **Node.js ≥ 22.12**
- Cuenta de **Supabase** (proyecto en la nube o `supabase start` local)
- (opcional) CLI de Supabase para correr migraciones

## 2. Instalación

```bash
npm install
cp .env.example .env     # completar las variables (ver abajo)
npm run dev              # http://localhost:4321
```

## 3. Variables de entorno

| Variable | Ámbito | Uso |
|---|---|---|
| `PUBLIC_SUPABASE_URL` | público (cliente) | URL del proyecto Supabase |
| `PUBLIC_SUPABASE_ANON_KEY` | público (cliente) | Key anon para lecturas RLS y Auth |
| `SUPABASE_URL` | server (service) | URL para el service client |
| `SUPABASE_SERVICE_ROLE_KEY` | server (secreto) | Service role key para API/panel (¡nunca exponer!) |
| `CRON_SECRET` | server | Bearer para `/api/cron/tasa` (obligatorio en prod) |
| `KV_REST_API_*` / `UPSTASH_*` | server | Rate limit durable (opcional) |
| `ALERT_WEBHOOK_URL` | server | Webhook de alertas en fallos de API (opcional) |

> `SUPABASE_URL` puede ser igual a `PUBLIC_SUPABASE_URL`. El service key solo debe existir en
> entorno de servidor (`.env`, Vercel secrets) — el prefijo `PUBLIC_` es lo único que llega al navegador.

## 4. Bootstrap de Supabase

### 4.1 Crear el proyecto

1. Creá un proyecto en [Supabase](https://supabase.com/dashboard) (o levantalo local con `supabase start`).
2. Copiá la URL del proyecto y las keys al `.env`.

### 4.2 Aplicar migraciones

En orden (`supabase/migrations/`):

| Migración | Contenido |
|---|---|
| `..._init.sql` | Schema base: `categorias`, `items`, `pedidos`, `site_content`, RLS + seed |
| `..._seed_menu.sql` | Seed de ítems del menú |
| `..._gm_cms_security.sql` | Roles GM, `media_assets`, `promotions`, bucket `menu-media` |
| `..._pedidos_ops_hybrid.sql` | Código, estados, bucket `payment-proofs` |
| `..._exchange_rates.sql` (+ seed) | Tasas BCV |
| `..._resenas.sql` (+ instagram) | Reseñas |
| `..._pedidos_realtime.sql` | Realtime en `pedidos` |
| `..._bebidas_imagenes.sql` | Media bebidas |
| `..._pedidos_indexes.sql` | Índices `created_at` / `estado` |
| `..._delivery_ops.sql` | Zonas delivery, columnas de descuento/envío, `ops.horario` / `ops.cerrado` |

Con la CLI:

```bash
supabase link --project-ref <ref>
supabase db push
```

o, sin CLI, ejecutá los archivos en orden en el **SQL Editor** del dashboard.

### 4.3 Crear el primer usuario GM

1. En **Authentication → Users**, creá un usuario (o registrate desde `/gm`).
2. Desactivá el **sign-up público** en Auth → Settings (solo usuarios creados manualmente).
3. Promové a GM con el UUID del usuario:

```sql
insert into public.profiles (user_id, role, display_name)
values ('<USER_UUID>', 'gm', 'Administrador')
on conflict (user_id) do update set role = 'gm';
```

4. Abrí **`/gm`** → login → panel listo.

> El trigger `on_auth_user_created` crea el perfil con rol `viewer` automáticamente;
> el rol `gm` **siempre** se asigna manualmente.

## 5. Verificación del arranque

```bash
npm run test:unit
npm run build
```

Con dev server arriba:

```bash
npm run test:smoke      # 16 checks de rendimiento/estática
npm run test:verify     # flujo de carrito + botones (desktop/mobile)
```

## 6. Troubleshooting rápido

- **`_jsxDEV is not a function` en dev:** borrá `node_modules/.vite` y reiniciá el dev server.
- **Playwright "Executable doesn't exist":** `npx playwright install chromium` (versión desincronizada).
- **El menú no muestra lo del panel:** chequeá que `/menu` devuelva `cache=MISS`
  (está excluida de ISR a propósito) y que el service key esté en el entorno server.
- **GM no guarda:** validá que el usuario tenga rol `gm` en `public.profiles` y que el service key esté bien.
