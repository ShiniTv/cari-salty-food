# Modelo multiempresa

La migración `supabase/migrations/20261227000033_organizaciones.sql` crea la base del modelo multiempresa. Durante la transición, la aplicación actual sigue usando `public.profiles` y las políticas RLS existentes.

## Estructura

| Tabla | Contenido |
|---|---|
| `organizaciones` | Un negocio. Comparte catálogo base, clientes y cupones. |
| `sucursales` | Un local de la organización. Agrupa pedidos, mesas, existencias, horarios y zonas de entrega. |
| `cajas` | Una caja de una sucursal. Cada caja admite un solo turno abierto. |
| `membresias` | Acceso de un usuario. El propietario administra toda la organización; cada empleado tiene un rol por sucursal. |

```mermaid
erDiagram
  organizaciones ||--|{ sucursales : tiene
  sucursales ||--o{ cajas : tiene
  organizaciones ||--o{ membresias : agrupa
  sucursales ||--o{ membresias : asigna
```

## Datos iniciales

| Registro | ID fijo |
|---|---|
| Organización CARI | `00000000-0000-4000-8000-000000000001` |
| Sucursal principal | `00000000-0000-4000-8000-000000000002` |
| Caja principal | `00000000-0000-4000-8000-000000000003` |

Al insertar una organización, un trigger crea automáticamente su sucursal y su caja predeterminadas. Una restricción diferida verifica al confirmar la transacción que toda organización tenga una sucursal predeterminada.

El lanzamiento admite una sucursal por organización mediante el índice `sucursales_una_por_organizacion_lanzamiento`. Cuando se habiliten varias sucursales, una migración posterior retirará ese índice y conservará `sucursales_una_predeterminada`.

## Distribución de datos

| Ámbito | Datos |
|---|---|
| Organización | Catálogo base (`categorias`, `items`, combos), clientes y cupones |
| Sucursal | Pedidos, mesas, existencias, horarios y zonas de entrega |
| Caja | Turnos de caja |

Esta fase no agrega columnas de organización a las tablas existentes. Las tablas nuevas de la fase 1 deben incluir `organizacion_id` y, cuando corresponda, `sucursal_id`, con claves foráneas compuestas que impidan relaciones entre negocios.

En la fase 3 se agregarán esas columnas a las tablas existentes: primero opcionales, luego se rellenarán por lotes y finalmente se validarán las restricciones. No se dejará un valor predeterminado permanente que asigne datos a CARI.

Los horarios de cada sucursal pueden guardarse en `sucursales.horarios`. La aplicación actual sigue leyendo los horarios de `site_content` hasta la migración correspondiente.

## Cajas y turnos

El índice existente `idx_caja_turnos_unico_abierto` permite un solo turno abierto en toda la instalación actual, que corresponde a la caja principal de CARI. En la fase 3, `caja_turnos` recibirá `caja_id` y un índice único parcial por `caja_id` para los turnos con `estado = 'abierto'`. Ese cambio debe hacerse junto con la adaptación del POS.

## Membresías y transición

- `profiles.role = 'gm'` se copia como `membresias.rol = 'propietario'`, con `sucursal_id` nulo.
- `recepcion`, `cocina`, `mesero` y `repartidor` se copian a la sucursal predeterminada.
- `viewer` también se copia para reflejar todos los perfiles, pero no concede acceso a la organización.
- El trigger `profiles_sincronizar_membresias` mantiene sincronizadas las inserciones, cambios de rol y eliminaciones de `public.profiles`.
- Solo modifica las membresías de CARI marcadas con `sincronizada_perfil = true`. Las membresías de otras organizaciones se conservan.

Durante la transición, los roles se cambian en `public.profiles`. El nombre del rol `gm` se mantiene por compatibilidad. Antes de habilitar varios negocios, la fase 3 retirará este trigger y cambiará la gestión de usuarios a membresías.

## Seguridad

Las cuatro tablas tienen RLS:

- Los usuarios anónimos no tienen acceso.
- Cada usuario autenticado puede leer sus propias membresías.
- El propietario puede leer su organización, sus sucursales, sus cajas y las membresías de su organización.
- Los empleados pueden leer su organización y su sucursal. Recepción también puede leer las cajas de su sucursal.
- Los usuarios autenticados no pueden escribir directamente en estas tablas. Las escrituras se realizan desde el servidor con service role o mediante el trigger de sincronización.

Las funciones auxiliares fijan `search_path` y tienen permisos de ejecución restringidos. Los triggers impiden cambiar el identificador de un registro o moverlo a otra organización.

## Productos

Los identificadores actuales de `items` se conservan. En una fase futura, los productos nuevos usarán identificadores únicos independientes del nombre, porque dos negocios pueden vender productos con el mismo nombre.

## Instalaciones dedicadas

En una instalación dedicada para otro cliente, esta migración también crea la organización inicial con los mismos IDs. Antes de entregarla, el administrador puede cambiar el nombre y el slug de esa organización. La fase 2 separará los datos predeterminados de CARI para instalaciones limpias.
