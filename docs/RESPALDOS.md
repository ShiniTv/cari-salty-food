# Respaldos y recuperación

## Objetivos de recuperación

| Objetivo | Base de datos | Archivos de Storage |
|---|---|---|
| **RPO**: pérdida máxima de datos | 1 hora con respaldos cada hora; hasta 5 minutos si se activa Point-in-Time Recovery de Supabase | 1 hora con respaldos cada hora |
| **RTO**: tiempo máximo para recuperar el servicio | 4 horas | 4 horas |

Estos objetivos dependen de activar y supervisar la programación de respaldos. Antes de cada migración, crear un respaldo manual de ambos componentes.

Retención recomendada en el almacenamiento externo: 48 respaldos por hora, 30 diarios y 12 mensuales. Configurarla con reglas de ciclo de vida del proveedor externo; los scripts no borran respaldos.

## Qué se respalda

- **Base de datos**: `pg_dump` en formato personalizado. En conexiones remotas usa el modo `supabase`, que incluye `public`, `auth`, `storage` y, si existe, `supabase_migrations`. En conexiones locales usa por defecto un volcado completo.
- **Storage**: descarga mediante la API todos los buckets y archivos, incluidos los comprobantes privados. Un volcado de PostgreSQL no contiene el contenido de esos archivos.
- Ambos respaldos son independientes y se cifran con **AES-256-GCM**. La clave se deriva con scrypt.
- Cada respaldo se guarda en `BACKUP_DIR` y se copia y verifica en `BACKUP_COPY_DIR`. Ambos directorios deben estar fuera del repositorio y ser distintos.
- Con `BACKUP_RCLONE_REMOTE`, también se sube a un remoto de rclone. Usar una cuenta o proveedor diferente del proyecto principal.

Guardar `BACKUP_PASSPHRASE` en un gestor de contraseñas separado de los respaldos. Sin esa contraseña no se pueden recuperar los datos.

## Uso manual

Crear `.env.backup.local` con las variables de `.env.example`. Usar la conexión directa de PostgreSQL o el Session pooler de Supabase (puerto 5432). El cliente `pg_dump` debe tener una versión igual o superior a la del servidor.

```powershell
node --env-file=.env.backup.local scripts/backup.mjs database
node --env-file=.env.backup.local scripts/backup.mjs storage
```

En Windows, los scripts detectan `C:\Program Files\PostgreSQL\16\bin`. En otros sistemas usan el PATH o la variable `PG_BIN`.

Para obtener una pareja consistente, ejecutar ambos respaldos durante un período sin escrituras, por ejemplo con el local cerrado. Si Storage cambia mientras se copia, el script cancela ese respaldo y hay que repetirlo.

## Programación

El workflow `.github/workflows/backup.yml` se ejecuta cada hora cuando se cumplen estos requisitos:

1. Crear un almacenamiento externo (por ejemplo, otro proveedor compatible con S3) y configurar rclone.
2. En GitHub, crear el entorno `production` y guardar los secretos:
   - `BACKUP_PASSPHRASE`
   - `BACKUP_DATABASE_URL`
   - `BACKUP_SUPABASE_URL`
   - `BACKUP_SUPABASE_SERVICE_ROLE_KEY`
   - `RCLONE_CONFIG_CONTENT`
3. Crear la variable de repositorio `BACKUP_RCLONE_REMOTE`, por ejemplo `externo:cari-respaldos`.
4. Activar la variable de repositorio `CARI_BACKUPS_ENABLED=true`.
5. Ejecutar el workflow manualmente una vez y configurar alertas de GitHub Actions para fallos.

Revisar también las copias de seguridad del plan de Supabase y activar PITR si se necesita un RPO menor.

## Restauración

La restauración solo permite destinos locales o de pruebas identificados con `CARI_ENV=local` o `CARI_ENV=test`.

```powershell
# Verificar descifrado e integridad sin escribir en el destino
node --env-file=.env.restore.local scripts/restore.mjs <directorio-respaldo>

# Restaurar en un PostgreSQL local vacío
node --env-file=.env.restore.local scripts/restore.mjs <directorio-base> --yes --confirm local:54322

# Restaurar en un proyecto Supabase nuevo de pruebas
node --env-file=.env.restore.local scripts/restore.mjs <directorio-base> --supabase --yes --confirm <ref-pruebas>

# Restaurar archivos
node --env-file=.env.restore.local scripts/restore.mjs <directorio-storage> --yes --confirm <ref-pruebas>
```

El archivo `.env.restore.local` debe definir `BACKUP_PASSPHRASE`, `CARI_ENV` y las variables `RESTORE_*`. Para un destino remoto de pruebas, definir también `CARI_PRODUCTION_SUPABASE_REFS` y `CARI_TEST_SUPABASE_REFS`.

- La base de destino debe estar vacía. La restauración se ejecuta en una sola transacción.
- Un PostgreSQL vacío necesita los roles `anon`, `authenticated` y `service_role` antes de restaurar.
- El modo `--supabase` conserva los esquemas administrados del proyecto nuevo, restaura usuarios y restaura políticas y triggers personalizados de `auth` y `storage`. No restaura sesiones.
- Restaurar primero la base y después Storage. En modo `--supabase`, los buckets y archivos se recrean mediante la API de Storage.
- Storage no sobrescribe archivos distintos ni cambia la privacidad de un bucket existente.

### Recuperación ante un desastre

1. Crear un proyecto Supabase nuevo y marcarlo temporalmente como destino de pruebas.
2. Restaurar allí la base y Storage.
3. Reconfigurar Auth, claves de API, Realtime, extensiones y tareas programadas que no se trasladan.
4. Verificar cantidades de registros, totales de pedidos y pagos, acceso del personal y lectura de comprobantes.
5. Cambiar las variables de producción al proyecto recuperado, actualizar `CARI_PRODUCTION_SUPABASE_REFS`, retirar ese proyecto de la lista de pruebas y volver a desplegar.

## Ensayo local

```bash
npm run test:restore
```

Este comando crea dos clústeres PostgreSQL desechables que escuchan solo en `127.0.0.1`, aplica todas las migraciones, ejecuta pruebas de RLS y concurrencia, crea respaldos cifrados, restaura desde la segunda copia y compara los resultados. Storage se simula con un servidor HTTP local. Al terminar elimina los clústeres y los archivos temporales. No necesita Docker.

Realizar este ensayo al menos una vez al mes y, antes de los pilotos, repetir la restauración en un proyecto Supabase de pruebas real.
