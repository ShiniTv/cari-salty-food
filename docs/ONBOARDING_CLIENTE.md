# Guía de Onboarding — Nuevo Cliente (White-Label)

Checklist operativo para clonar e instalar este sistema a un nuevo local de comida en ~15 minutos, sin tocar código fuente (salvo dominio propio cuando el cliente lo contrate).

## 1. Proyecto Supabase dedicado para el cliente
1. Crear un nuevo proyecto en [Supabase](https://supabase.com/) (ej. `restaurante-xyz-prod`).
2. Aplicar todas las migraciones de `supabase/migrations/` en orden numérico (desde `000001` hasta la última) vía CLI (`supabase db push`) o SQL Editor.
3. Crear la cuenta inicial del dueño en **Authentication → Users** (email + contraseña).
4. Asignar rol `gm` en `public.profiles`:
   ```sql
   insert into public.profiles (user_id, role, display_name)
   values ('<UUID_DEL_DUEÑO>', 'gm', 'Dueño')
   on conflict (user_id) do update set role = 'gm';
   ```
   > No setear `app_metadata.role` en cuentas nuevas; el rol vive solo en `public.profiles`.
5. Copiar las credenciales del proyecto:
   - `PUBLIC_SUPABASE_URL`
   - `PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (solo servidor)

## 2. Deploy en Vercel
1. Importar el repositorio en Vercel (proyecto separado por cliente).
2. Configurar variables de entorno en **Settings → Environment Variables**:
   - `PUBLIC_SUPABASE_URL`
   - `PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `CRON_SECRET` (secreto aleatorio para `/api/cron/tasa`)
   - *(Opcional)* `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` (rate-limit durable)
   - *(Opcional)* `ALERT_WEBHOOK_URL` (Discord/Slack webhook para alertas de API)
3. Desplegar. El sitio arranca listo en `https://<cliente>.vercel.app`.
4. **Dominio personalizado (cuando el cliente compre el servicio con dominio):**
   - Agregar el dominio en **Vercel → Settings → Domains** y apuntar los DNS del cliente.
   - Actualizar `site` en `astro.config.mjs` (o variable de entorno) para canonical/OG/sitemap.

## 3. Configuración inicial desde `/gm` (sin código)
Entrar a `/gm` con la cuenta del dueño y completar en orden:

1. **Sitio → Marca (`B`)**:
   - Nombre del negocio, subtítulo, slogan, tagline SEO.
   - Color principal de marca (presets o color hex exacto).
   - Prefijo de pedidos (2–6 letras, ej. `BRGR`, `PIZZ`, `SUSH` → genera `BRGR-4821`).
   - Logo (subirlo primero en **Sitio → Imágenes** o pegar URL).
   - WhatsApp, Instagram, ciudad, estado y dirección.
2. **Sitio → Contenido (`C`) → Operación**:
   - Horario de apertura visual (días + hora inicio/cierre) y zonas de delivery con tarifa USD.
3. **Administración → Métodos de pago (`G`)**:
   - Cargar cuentas de Pago Móvil, Transferencia, Binance Pay, Zelle, Efectivo USD/Bs.
   - Verificar tasa USDT automática (o fijar tasa manual si el local la prefiere).
4. **Catálogo → Menú (`M`)**:
   - Cargar categorías, platos, fotos, precios en USD y **Extras / Modificadores** en cada plato.
5. **Operación → Salón (`S`)**:
   - Crear las mesas del local (si atiende en salón).
6. **Administración → Equipo (`E`)**:
   - Crear cuentas para `recepcion` (`/pos`), `cocina` (`/cocina`), `mesero` (`/salon`) y `repartidor` (`/reparto`).

## 4. Prueba rápida antes de entregar
- [ ] Hacer 1 pedido web de prueba con cupón o extra y verificar `/pedido/[codigo]`.
- [ ] Subir comprobante de prueba, abrirlo en `/pos` o `/gm` y aprobarlo.
- [ ] Abrir turno en `/pos` → **Arqueo**, imprimir un ticket de prueba y cerrar turno.
- [ ] Limpiar pedidos de prueba con `npm run data:reset-demo -- --yes` (apuntando al `.env.local` del cliente).
