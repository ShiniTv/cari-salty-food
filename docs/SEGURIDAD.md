# Seguridad y monitoreo

## Despliegue

Aplicar `supabase/migrations/20261227000037_seguridad_mfa_portal.sql` antes de desplegar esta versión de la aplicación.

Antes de aplicar la migración:

1. Habilitar MFA TOTP (inscripción y verificación) en Supabase Auth.
2. Configurar el limitador durable de producción con `KV_REST_API_URL` y `KV_REST_API_TOKEN`, o con `UPSTASH_REDIS_REST_URL` y `UPSTASH_REDIS_REST_TOKEN`.
3. Configurar `CRON_SECRET` y, para recibir alertas externas, `ALERT_WEBHOOK_URL`.
4. Avisar a los administradores de que deberán registrar una aplicación de autenticación.

La migración crea tokens para los pedidos existentes y un trigger genera uno para cada pedido nuevo, incluso si lo crea la versión anterior de la aplicación. La versión anterior no incluye la pantalla de MFA: aplicar la migración poco antes de desplegar la nueva aplicación, porque desde ese momento RLS exige `aal2` a los administradores.

## Verificación en dos pasos

Los administradores (`gm`) deben usar Supabase Auth MFA con TOTP. `StaffAuthGate` muestra `StaffMfa` después del inicio de sesión: si no hay un autenticador, permite registrarlo mediante código QR o clave manual; si ya existe, solicita el código de seis dígitos. El administrador puede leer su propio perfil para llegar a esta pantalla. Los demás roles conservan su inicio de sesión habitual.

`authorizeStaff` verifica el JWT con Supabase y exige `aal2` para `gm`. Si falta, responde 403 con `code: "mfa_required"`. En la base de datos, `is_gm()`, `is_staff()`, `staff_role()` y las funciones de propietarios de organizaciones exigen el mismo nivel. Las políticas restrictivas impiden además escrituras directas de administradores sin segundo factor.

No existe una excepción de MFA para desarrollo, CI o pruebas. Si un administrador pierde su autenticador, otro responsable debe verificar su identidad y eliminar el factor desde la administración de Supabase Auth; después, el administrador puede registrar uno nuevo.

Las tablas nuevas que se agreguen en migraciones futuras deben usar estas funciones de autorización y, si permiten escrituras directas, agregar las políticas restrictivas `mfa_admin_*`.

## Enlaces del portal

Cada pedido tiene un token aleatorio de 256 bits (`pt_` seguido de 64 caracteres hexadecimales). El enlace es `/pedido/pt_…`. El código corto sigue siendo la referencia visible. Los códigos nuevos usan 6 caracteres; los anteriores de 4 siguen siendo válidos.

Todas las operaciones del portal usan el token: consulta, ubicación, comprobantes, cambios y ajustes. Los tokens se guardan en `public.pedido_portal_tokens`, accesible únicamente con service role. El cliente recibe el token al crear el pedido. `gm` y `recepcion` pueden copiar o compartir el enlace seguro desde el panel GM y el POS mediante `POST /api/pos/pedidos/enlace`.

Los enlaces antiguos con código corto funcionan hasta el **28 de febrero de 2027 a las 00:00, hora de Venezuela** (`2027-02-28T00:00:00-04:00`). Durante la transición, abrir un enlace antiguo reemplaza la URL por el enlace seguro. Desde esa fecha, el servidor responde 410 a los enlaces antiguos; el cliente debe pedir un enlace seguro al local indicando su código.

Las respuestas del portal usan `Cache-Control: no-store`, `Referrer-Policy: no-referrer` y `noindex`. Los metadatos y la analítica eliminan el token de la URL. La ubicación entregada al cliente mantiene coordenadas redondeadas a tres decimales. Los registros de acceso de la infraestructura de hosting también contienen las rutas solicitadas; restringir el acceso a esos registros.

## Límite de solicitudes

En producción, el limitador exige Redis durable. Si falta la configuración o Redis falla, la solicitud se bloquea y el middleware devuelve 503. En desarrollo y pruebas se conserva el respaldo en memoria. Las claves almacenadas en Redis se guardan como hash.

## Certificado del BCV

`src/lib/bcvCertificate.ts` contiene el certificado intermedio **Sectigo Public Server Authentication CA OV R36**, obtenido de la URL AIA publicada por el servidor del BCV (`http://crt.sectigo.com/SectigoPublicServerAuthenticationCAOVR36.crt`). Fue emitido por **Sectigo Public Server Authentication Root R46**, raíz de confianza de Node, y vence el 21 de marzo de 2036.

`src/lib/rates.ts` agrega este intermedio solo para `https://www.bcv.org.ve` y mantiene `rejectUnauthorized: true`. Si el BCV cambia de autoridad certificadora, obtener el nuevo intermedio de una fuente oficial y verificar su cadena antes de reemplazarlo. Cuando la tasa BCV o USDT falta o está desactualizada, se emite una alerta `rates.stale`.

## Monitoreo

`src/lib/observability.ts` agrupa errores por huella, registra métricas de latencia y envía alertas de disponibilidad y recuperación. Los registros eliminan tokens, credenciales, correos, teléfonos, direcciones IP y otros datos personales conocidos.

`src/middleware.ts` mide cada solicitud y registra errores no controlados. Las respuestas de API incluyen `Server-Timing`.

- `GET /api/health`: estado público mínimo; responde 503 si falla una dependencia obligatoria.
- `GET /api/health?details=1`: comprobaciones, latencias y errores. Requiere `Authorization: Bearer <CRON_SECRET>` o una sesión `gm` con MFA.
- `GET /api/cron/monitor`: comprobación protegida por `CRON_SECRET`, programada diariamente a las 22:00 UTC.

Los contadores en memoria y la deduplicación de alertas son por instancia; los registros estructurados permiten agregar datos entre instancias. Para detectar caídas con mayor frecuencia, apuntar un monitor externo a `/api/health`.

### Variables de entorno

| Variable | Uso |
| --- | --- |
| `ALERT_WEBHOOK_URL` | Webhook existente que recibe JSON de errores y alertas. |
| `ERROR_TRACKING_WEBHOOK_URL` | Opcional. Webhook adicional para eventos de error. |
| `MONITOR_SLOW_REQUEST_MS` | Opcional. Umbral de solicitud lenta; por defecto 3000 ms. |
| `GM_TEST_TOTP_SECRET` | Solo pruebas E2E. Secreto base32 del autenticador de la cuenta GM de pruebas. |

Estas variables son privadas y no deben llevar el prefijo `PUBLIC_`.

## Pruebas

```bash
npx vitest run src/lib/seguridad.test.ts src/lib/monitoreo.test.ts
npm run test:db
```

`npm run test:db` requiere `TEST_DATABASE_URL` de una base local desechable e incluye `supabase/tests/seguridad_mfa_portal.sql`.

Para E2E, usar una cuenta GM exclusiva de un proyecto Supabase de pruebas:

1. Iniciar sesión con esa cuenta en `/gm` y comenzar la configuración del autenticador.
2. Guardar la clave manual como `GM_TEST_TOTP_SECRET` en el entorno local y como secreto de GitHub Actions.
3. Completar el registro con el código generado.
4. Ejecutar las pruebas con `GM_TEST_EMAIL`, `GM_TEST_PASSWORD` y `GM_TEST_TOTP_SECRET`.

`tests/helpers/mfa.ts` genera códigos TOTP reales y completa el desafío en la interfaz. Si se proporcionan credenciales GM sin el secreto, la prueba falla con una explicación. Sin credenciales GM, las pruebas autenticadas se omiten como antes. Ejecutar en serie las pruebas que usan la misma cuenta para evitar reutilizar un código dentro de la misma ventana de 30 segundos.
