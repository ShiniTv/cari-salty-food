# Guía de Onboarding — Nuevo Cliente (White-Label)

Checklist operativo para clonar e instalar este sistema a un nuevo local de comida en ~15 minutos, sin tocar código fuente (salvo dominio propio cuando el cliente lo contrate).

> **Atajo rápido (plan + `.env` + invitación del dueño en 1 comando):**
> ```bash
> npm run provision:client -- --nombre "Nombre del Local" --dominio https://cliente.vercel.app --owner-email dueno@cliente.com --control proveedor --plantilla restaurante
> ```
> Agregá `--yes` con `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` en el entorno para invitar al dueño y asignarle `profiles.role = 'gm'` automáticamente.

## 1. Proyecto Supabase dedicado para el cliente
1. Crear un nuevo proyecto en [Supabase](https://supabase.com/) (ej. `restaurante-xyz-prod`).
2. Instalar el esquema sin datos de CARI con el instalador de [INSTALACION_LIMPIA.md](./INSTALACION_LIMPIA.md). No aplicar directamente las migraciones históricas a un cliente nuevo: contienen las semillas del negocio original.
3. Crear la cuenta inicial del dueño en **Authentication → Users** (email + contraseña).
4. Asignar rol `gm` repitiendo el comando de instalación con `--owner-email <correo-del-dueño>`. Repetirlo sobre el mismo negocio conserva sus datos.
   > No setear `app_metadata.role` en cuentas nuevas; el rol vive solo en `public.profiles`.
5. Copiar las credenciales del proyecto:
   - `PUBLIC_SUPABASE_URL`
   - `SUPABASE_URL` (mismo valor, para servidor)
   - `PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (solo servidor)

## 2. Deploy en Vercel
1. Importar el repositorio en Vercel (proyecto separado por cliente).
2. Configurar variables de entorno en **Settings → Environment Variables**:
   - `PUBLIC_CARI_INSTALLATION=clean`
   - `PUBLIC_SITE_URL` (URL pública del cliente, por ejemplo `https://<cliente>.vercel.app`)
   - `PUBLIC_SUPABASE_URL`
   - `SUPABASE_URL`
   - `PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `CRON_SECRET` (secreto aleatorio para `/api/cron/tasa`)
   - `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` (obligatorias en producción para rate-limit durable)
   - *(Opcional)* `ALERT_WEBHOOK_URL` (Discord/Slack webhook para alertas de API)
3. Configurar **Preview** con un proyecto Supabase de pruebas separado, siguiendo [ENTORNOS.md](./ENTORNOS.md). Activar una de las opciones de publicación controlada por CI de [DEPLOYMENT.md](./DEPLOYMENT.md).
4. Desplegar. El sitio queda sin publicar en `https://<cliente>.vercel.app` hasta que el dueño lo confirme en **GM → Instalación**.
5. **Dominio personalizado (cuando el cliente compre el servicio con dominio):**
   - Agregar el dominio en **Vercel → Settings → Domains** y apuntar los DNS del cliente.
   - Actualizar `PUBLIC_SITE_URL` y volver a desplegar para actualizar canonical/OG/sitemap.

## 3. Configuración inicial desde `/gm` (sin código)
Entrar a `/gm` con la cuenta del dueño, activar MFA y completar en orden:

0. **Administración → Instalación (`N`)**: configurar nombre, WhatsApp, horarios y entrega, e importar el catálogo con la plantilla CSV.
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
- [ ] Hacer las pruebas con la vista previa del dueño o con **GM → Instalación → Crear pedido de prueba**.
- [ ] En **GM → Instalación → Datos de prueba**, seleccionar y borrar únicamente los pedidos y turnos marcados como prueba. Los pedidos reales se conservan.
- [ ] Confirmar pagos, WhatsApp, horarios y entrega, y publicar el sitio desde **GM → Instalación**.
- [ ] Registrar la versión desplegada en **GM → Instalación**.
- [ ] Configurar los respaldos de base de datos y Storage según [RESPALDOS.md](./RESPALDOS.md).
- [ ] Verificar la organización, la sucursal y la caja iniciales según [MULTIEMPRESA.md](./MULTIEMPRESA.md).
