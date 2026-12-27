# Migraciones compatibles

Aplicar las migraciones antes de publicar la versión nueva de la aplicación. Cada migración debe funcionar con la versión anterior, para poder revertir el código y mantener operativas las pantallas del POS que sigan abiertas.

## Patrón expandir y contraer

1. **Expandir**: agregar tablas, columnas opcionales o columnas con valor predeterminado, índices y funciones nuevas.
2. **Migrar**: publicar código que use la estructura nueva y rellenar datos por lotes.
3. **Contraer**: en una entrega posterior, cuando ninguna versión activa use la estructura anterior, retirar lo obsoleto.

Reglas:

- No modificar, renombrar ni eliminar migraciones que ya se integraron. Crear una migración nueva para corregir.
- No eliminar ni renombrar columnas, tablas o funciones que use la versión anterior.
- No cambiar tipos de columnas ni agregar columnas obligatorias sin valor predeterminado.
- Mantener los permisos RLS y los permisos de las funciones. Fijar `search_path` en las funciones.
- Usar bloqueos breves. Para tablas grandes, crear índices concurrentes cuando sea posible.
- Crear un respaldo antes de aplicar migraciones en producción y probarlas primero en el entorno de pruebas.

## Comprobación automática

```bash
npm run check:migrations
node scripts/check-migrations.mjs --base origin/main
```

CI ejecuta esta comprobación y aplica todas las migraciones en un Supabase temporal.

Si una migración de contracción necesita un cambio incompatible, agregar una línea con el motivo:

```sql
-- compatibilidad: excepcion - la columna dejó de usarse en la versión publicada el ...
```

La excepción convierte el error en un aviso y debe revisarse en el pull request. El comprobador es estático y no detecta todos los cambios incompatibles, por lo que también hay que revisar los cambios en funciones y triggers.
