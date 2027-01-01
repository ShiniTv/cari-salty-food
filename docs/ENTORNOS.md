# Separación de entornos

| Entorno | Uso | Supabase |
|---|---|---|
| Producción | Sitio y operación real | Proyecto de producción |
| Preview | Vistas previas de Vercel, compartidas entre ramas | Proyecto compartido de pruebas con datos ficticios |
| Local / CI | Desarrollo y pruebas automáticas | Supabase local o PostgreSQL desechable |

## Configuración externa pendiente

1. Crear en Supabase un proyecto separado para pruebas, por ejemplo `cari-staging`. No restaurar en él copias de producción.
2. Aplicar las migraciones de `supabase/migrations/` a ese proyecto.
3. Desactivar el registro público de usuarios y activar la protección de despliegues de Vercel para las vistas previas.
4. En Vercel, separar las variables por entorno:
   - **Production**: conservar las variables actuales de producción.
   - **Preview**: configurar `PUBLIC_SUPABASE_URL`, `PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` del proyecto de pruebas.
   - **Preview**: configurar `CARI_ENV=test`, `CARI_PRODUCTION_SUPABASE_REFS` y `CARI_TEST_SUPABASE_REFS`.
   - Usar también instancias separadas de KV/Upstash, `CRON_SECRET` y webhooks de alertas para Preview.
5. Cargar los datos ficticios como se describe abajo.
6. Crear una vista previa y comprobar que muestra los datos ficticios.

El **ref** es el identificador de 20 caracteres del proyecto: en `https://<ref>.supabase.co`, es `<ref>`. Si hay varias instalaciones de producción, incluir todos sus refs separados por comas.

## Controles del repositorio

`src/lib/environmentGuard.mjs` se ejecuta:

- al iniciar Astro o compilar, desde `astro.config.mjs`;
- al crear clientes de Supabase en el navegador y en el servidor, desde `src/lib/supabase/client.ts`.

En Preview, en entornos personalizados de Vercel y cuando `CARI_ENV` indica un entorno que no es producción:

- se bloquea cualquier URL o clave JWT que corresponda a un proyecto de producción;
- solo se permiten los proyectos incluidos en `CARI_TEST_SUPABASE_REFS`;
- si hay URL de Supabase, tiene que ser un proyecto de pruebas; si no hay URL, la vista previa compila con el catálogo local;
- `PUBLIC_SUPABASE_URL` y `SUPABASE_URL` deben apuntar al mismo proyecto.

Las claves nuevas de Supabase (`sb_publishable_…`, `sb_secret_…`) no contienen el ref del proyecto. Para esas claves, el control se basa en la URL.

**Producción no necesita variables nuevas.** Con `VERCEL_ENV=production` y sin `CARI_ENV`, el despliegue actual continúa funcionando. Una vista previa sin Supabase muestra el menú local. Si la vista previa trae URL de Supabase, esa URL no puede ser de producción: hay que configurar el proyecto de pruebas. Pedidos, login de personal y datos de prueba reales siguen necesitando ese proyecto.

El desarrollo local sin `CARI_ENV` conserva su comportamiento anterior. Para trabajar localmente con aislamiento, definir `CARI_ENV=local`.

## Datos ficticios

Crear `.env.test.local` (ignorado por Git) con:

```dotenv
CARI_ENV=test
PUBLIC_SUPABASE_URL=https://<ref-pruebas>.supabase.co
SUPABASE_URL=https://<ref-pruebas>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<clave-del-proyecto-de-pruebas>
CARI_PRODUCTION_SUPABASE_REFS=<ref-produccion>
CARI_TEST_SUPABASE_REFS=<ref-pruebas>
```

```bash
npm run data:seed-test                  # solo muestra qué cargaría
npm run data:seed-test -- --yes         # carga datos ficticios
npm run data:seed-test -- --yes --users # crea además cuentas ficticias por rol
```

Para crear cuentas, definir `CARI_TEST_USER_PASSWORD` con al menos 12 caracteres. El script conserva los registros existentes y no copia datos de producción. Las migraciones iniciales también contienen el catálogo inicial de CARI; el entorno de pruebas es compartido, por lo que conviene coordinar los cambios entre personas.

## Limpieza de datos

`scripts/reset-demo-data.mjs` borra todos los pedidos y sus comprobantes. Solo se ejecuta si el destino está identificado explícitamente:

- `CARI_ENV=local`: la URL debe ser localhost, `127.0.0.1` o `::1`.
- `CARI_ENV=test`: el destino debe estar en `CARI_TEST_SUPABASE_REFS`, y `CARI_PRODUCTION_SUPABASE_REFS` debe estar definido.
- Si el destino coincide con producción, o si `CARI_ENV` falta o es `production`, se bloquea incluso el dry run.

En PowerShell, para Supabase local:

```powershell
$env:CARI_ENV = "local"
npm run data:reset-demo
npm run data:reset-demo -- --yes
Remove-Item Env:CARI_ENV
```

La limpieza borra en una sola transacción los pedidos, sus pagos, su auditoría y las respuestas de idempotencia. Además, la base de datos la mantiene deshabilitada por defecto. Solo en una base de pruebas, un administrador de esa base puede habilitarla una vez:

```sql
update public.control_limpieza_pruebas set habilitada = true;
```

No existe una opción para forzar el borrado en producción.
