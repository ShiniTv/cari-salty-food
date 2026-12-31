# Prueba de carga

`scripts/test-load.mjs` mide cuántos pedidos y consultas simultáneas soporta **la base de datos** en este equipo, y comprueba que la concurrencia no produzca sobreventa ni duplicados. Los resultados no representan la capacidad de producción: leer [Limitaciones](#limitaciones) antes de usarlos.

## Ejecución

```bash
node scripts/test-load.mjs            # corrida completa, unos 4 minutos
node scripts/test-load.mjs --rapido   # comprobación breve del script, menos de 1 minuto
```

| Opción | Uso |
|---|---|
| `--segundos=N` | Duración base de cada escalón, de 2 a 20 (8 por defecto) |
| `--historial=N` | Pedidos históricos ficticios, de 1.000 a 200.000 (30.000 por defecto) |
| `--estricto` | Termina con error si algún escenario no aprueba ni su primer escalón |
| `--json=RUTA` | Guarda el detalle completo fuera del repositorio |

Para agregarla a `package.json`: `"test:load": "node scripts/test-load.mjs"`.

Requiere Node 22.12 o superior y los binarios de PostgreSQL (`initdb`, `pg_ctl` y `psql`). En Windows usa `C:\Program Files\PostgreSQL\16\bin`; se puede indicar otra carpeta con `PG_BIN`. No necesita Docker ni dependencias adicionales.

Sin `--estricto`, el script solo termina con error si falla una verificación de integridad o la ejecución misma.

### Aislamiento

- Cada corrida crea un clúster PostgreSQL temporal en un puerto libre de `127.0.0.1`, aplica `scripts/lib/local-supabase.sql` y todas las migraciones, y lo elimina al terminar o al interrumpirse con Ctrl+C.
- No acepta una URL de conexión, ignora las variables `PG*`, `*SUPABASE*`, `DATABASE_URL` y `TEST_DATABASE_URL`, y no lee `.env.local`.
- No incluye un modo HTTP: un servidor en `localhost` puede estar conectado a un Supabase remoto y no hay una forma confiable de descartarlo desde afuera.

## Escenarios

Orden de ejecución: las lecturas y los reportes se miden primero, con un volumen estable.

| Escenario | Qué ejecuta | Conexiones | p95 máximo |
|---|---|---|---|
| Lecturas operativas | Mezcla pareja de las consultas de `KitchenDisplay`, `PosApp` y `SalonApp`, con rol `authenticated` y RLS | 1–64 | 300 ms |
| Pedidos de GM | Últimos 250 pedidos de `PedidosDesk`, con RLS y `aal2` | 1–8 | 1.000 ms |
| Portal del cliente | Las tres lecturas de token y pedido de `GET /api/pedidos/[codigo]` | 4–32 | 300 ms |
| Reportes | `reporte_ventas` (7 y 30 días), `reporte_contabilidad` (30), una página de 500 pedidos y otra de pagos con `reporte_detalle`, y `ops_arqueo` | 1–8 | 2.000 ms |
| Contención | Ráfagas simultáneas sobre el mismo recurso (detalle abajo) | 20, 50, 100 | 1.000 ms |
| Pedidos POS | Ciclo completo con `ops_ejecutar` | 1–64 | 500 ms |
| Carga mixta | Mitad lecturas de personal y mitad ciclos del POS, al mismo tiempo | 8–32 | 800 ms |

Un escalón aprueba si el p95 de **cada tipo de operación** respeta el umbral y menos del 1 % de las operaciones falla. Toda sentencia tiene un límite de 10 s. Las rampas se detienen en el primer escalón fallido; la contención recorre todos para buscar problemas de integridad.

**Pedidos POS.** Cada pedido tiene dos productos y cada operación lleva su clave de idempotencia. Dos tercios son consumo en el local (`crear_pedido_pos` → `listo` → `entregado` → `cobrar`) y un tercio es retiro con cliente (`crear_pedido_pos` → `cobrar` → `en_preparacion` → `listo` → `entregado`). Uno de cada diez cobros es mixto. Ocho cajeros ficticios comparten un único turno abierto, como ocurre en la aplicación.

**Contención.** Cada caso se repite 8 veces por escalón, salvo el de pedidos web, que se repite 2.

1. Varias altas del POS compiten por existencias equivalentes al 20 % de los compradores.
2. Pedidos web ya cobrados compiten al entrar a cocina, con las líneas en orden invertido para detectar interbloqueos.
3. La misma clave de idempotencia para crear un pedido, con un código distinto en cada reintento.
4. La misma clave para un cobro mixto.
5. Varias cajas cobran el mismo pedido con claves distintas.
6. Varios pedidos web usan un cupón con usos limitados.

Los rechazos de negocio previstos (sin stock, ya cobrado, cupón agotado) no cuentan como errores. Al final se verifica que los pagos coincidan con cada pedido, que no haya cobros duplicados, que las existencias cuadren con sus movimientos y que la conciliación del día cierre.

**Datos.** 30.000 pedidos repartidos en 180 días (unos 167 por día, 2 % cancelados), 59 productos, uno de cada cinco con control de existencias, 20 mesas y 60 pedidos activos. El historial se inserta en bloque con los triggers desactivados para poder fecharlo en el pasado; los pedidos activos y toda la carga medida usan las operaciones reales con los triggers activos.

## Resultados medidos

Corrida del 31 de diciembre de 2026, 254 s en total, después de `20261227000048_rendimiento_carga.sql`.

- **Equipo:** Intel Core i5-1145G7 (4 núcleos, 8 hilos), 16 GB de RAM (14 GB disponibles para el sistema), Windows 11.
- **Software:** PostgreSQL 16.16 con la configuración predeterminada de memoria y durabilidad (`fsync` y `synchronous_commit` activos, `max_connections=200`), Node 26.15.
- **Esquema y volumen:** 47 migraciones (hasta `20261227000048_rendimiento_carga.sql`); 29.415 pagos, 120.184 filas de auditoría, 88 MB.

### Resumen

| Escenario | Mayor escalón aprobado | Mejor rendimiento aprobado | p95 en ese punto |
|---|---|---|---|
| Pedidos POS | 64 conexiones, el máximo probado | 197 pedidos/s (853 operaciones/s, con 8) | 18 ms |
| Lecturas operativas | 64 conexiones, el máximo probado | 705 lecturas/s (con 16) | 49 ms |
| Pedidos de GM | 8 conexiones, el máximo probado | 77 consultas/s | 138 ms |
| Portal del cliente | 32 conexiones, el máximo probado | 5.146 consultas/s (con 16) | 6 ms |
| Reportes | 8 conexiones, el máximo probado | 16 reportes/s | 1.162 ms |
| Contención | 100 conexiones, el máximo probado | Sin sobreventa ni duplicados | 790 ms (peor caso con 100) |
| Carga mixta | 32 conexiones, el máximo probado | 475 operaciones/s (con 8) | 71 ms |

Se cumplieron las 188 verificaciones de integridad y de permisos, y no hubo errores inesperados en ningún escalón. «Conexiones» significa operaciones en curso al mismo tiempo, que es distinto de usuarios conectados.

La corrida clasifica los errores inesperados en tiempo agotado, interbloqueo, espera de bloqueo, permiso, conexión, integridad, serialización u otro. En esta medición no apareció ninguno.

### Pedidos POS

| Conexiones | Pedidos/s | Ops/s | p50 (ms) | p95 (ms) | p99 (ms) | Errores | Resultado |
|---:|---:|---:|---:|---:|---:|---:|---|
| 1 | 55,6 | 241 | 3,5 | 7,5 | 12,5 | 0 % | OK |
| 4 | 120,6 | 523 | 7,1 | 12,6 | 16,4 | 0 % | OK |
| 8 | 196,8 | 853 | 7,9 | 17,7 | 32,3 | 0 % | OK |
| 16 | 171,9 | 745 | 16,9 | 48,9 | 93,9 | 0 % | OK |
| 32 | 143,5 | 622 | 44,0 | 108,7 | 180,2 | 0 % | OK |
| 64 | 156,6 | 678 | 73,3 | 215,0 | 430,0 | 0 % | OK |

El mejor rendimiento quedó en 8 conexiones. Con más conexiones la latencia sube y el caudal baja un poco, pero todos los escalones siguieron dentro del umbral.

### Lecturas operativas con RLS

| Conexiones | Lecturas/s | p50 (ms) | p95 (ms) | p99 (ms) | Errores | Resultado |
|---:|---:|---:|---:|---:|---:|---|
| 1 | 226,9 | 3,4 | 8,9 | 12,2 | 0 % | OK |
| 4 | 547,2 | 5,5 | 15,3 | 23,2 | 0 % | OK |
| 8 | 568,6 | 12,0 | 32,3 | 51,8 | 0 % | OK |
| 16 | 705,3 | 20,4 | 49,3 | 71,5 | 0 % | OK |
| 32 | 657,7 | 42,6 | 115,4 | 161,7 | 0 % | OK |
| 64 | 664,8 | 83,0 | 223,5 | 308,2 | 0 % | OK |

Con 64 conexiones, el p95 fue de 134 ms en cocina, 204 ms en salón y 275 ms en caja.

### Pedidos de GM y portal

| Escenario | Conexiones | Consultas/s | p50 (ms) | p95 (ms) | p99 (ms) | Errores | Resultado |
|---|---:|---:|---:|---:|---:|---:|---|
| Pedidos de GM | 1 | 18,9 | 48,4 | 77,6 | 87,3 | 0 % | OK |
| Pedidos de GM | 8 | 76,8 | 98,4 | 138,1 | 183,9 | 0 % | OK |
| Portal | 4 | 3.414,5 | 1,1 | 1,8 | 3,1 | 0 % | OK |
| Portal | 16 | 5.146,0 | 2,8 | 5,5 | 7,2 | 0 % | OK |
| Portal | 32 | 4.870,3 | 6,3 | 11,9 | 15,6 | 0 % | OK |

### Reportes

| Conexiones | Reportes/s | p50 (ms) | p95 (ms) | p99 (ms) | Errores | Resultado |
|---:|---:|---:|---:|---:|---:|---|
| 1 | 4,4 | 143,5 | 513,0 | 530,2 | 0 % | OK |
| 2 | 7,5 | 158,6 | 683,5 | 696,4 | 0 % | OK |
| 4 | 11,2 | 208,4 | 861,5 | 884,2 | 0 % | OK |
| 8 | 16,0 | 308,4 | 1.161,7 | 1.192,5 | 0 % | OK |

Con 8 conexiones, `reporte_ventas` de 30 días llegó a un p95 de 1.193 ms y la contabilidad de 30 días a 1.173 ms.

Medición individual de una ejecución: ventas de 7 días, 128 ms; ventas de 30 días, 856 ms; contabilidad de 30 días, 751 ms; arqueo, 7 ms; ventas de 180 días, 3.531 ms; una página de pedidos sobre 180 días, 681 ms.

### Contención

| Conexiones | Ops/s | p50 (ms) | p95 (ms) | p99 (ms) | Errores | Sobreventa | Duplicados | Resultado |
|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 20 | 451,6 | 108,9 | 216,8 | 225,7 | 0 % | 0 | 0 | OK |
| 50 | 617,6 | 154,8 | 252,9 | 260,0 | 0 % | 0 | 0 | OK |
| 100 | 606,1 | 329,9 | 789,7 | 814,6 | 0 % | 0 | 0 | OK |

El rendimiento corresponde a todas las ráfagas; p50 y p95 son los del caso más lento y p99 es el mayor entre los casos.

### Carga mixta

| Conexiones | Ops/s | p50 (ms) | p95 (ms) | p99 (ms) | Errores | Resultado |
|---:|---:|---:|---:|---:|---:|---|
| 8 | 475,4 | 9,7 | 70,5 | 97,2 | 0 % | OK |
| 16 | 426,0 | 25,3 | 112,1 | 175,3 | 0 % | OK |
| 32 | 360,0 | 65,9 | 243,6 | 364,3 | 0 % | OK |

Con 32 conexiones, la lectura de caja fue la operación más lenta de la mezcla, con p95 de 412 ms.

## Estimación de usuarios simultáneos

**Estas cifras son estimaciones sobre la base de datos local.** Cada fila supone que ese tipo de carga usa la base por sí solo.

`usuarios = rendimiento × 70 % × segundos entre solicitudes por usuario`

Se toma el mejor rendimiento entre los escalones aprobados y se reserva un 30 %. El script lee los intervalos de sondeo y la espera de Realtime directamente de `src/components`.

| Perfil | Supuesto | Estimación |
|---|---|---|
| Pantallas de cocina, caja y salón en el peor caso | Una recarga cada 350 ms, la espera tras un evento de Realtime | **172** |
| Las mismas pantallas en un turno movido | Una recarga cada 2 s (supuesto, no medido) | **987** |
| Las mismas pantallas en reposo | Solo sondeo: cocina y caja cada 30 s, salón cada 20 s | 12.695 |
| Panel GM con la lista de pedidos | Sondeo cada 20 s | 1.075 |
| Cajas | Un pedido completo por minuto (supuesto) | 8.265 (unos 496.000 pedidos/h) |
| Administradores en reportes | Un reporte por minuto (supuesto) | 672 |
| Clientes con el portal abierto | Sondeo cada 12 s | 43.226 |

Para planificar conviene usar las cifras más bajas. Cocina, caja y salón recargan toda su lista 350 ms después de cada cambio en `pedidos`, así que la carga de lectura crece con el producto de pantallas por cambios. Las cifras de miles de cajas y clientes describen únicamente el costo en esta base local; en producción los límites de plataforma llegarán mucho antes.

## Qué se corrigió y qué queda

La migración `20261227000048_rendimiento_carga.sql` aplica estos cambios. Hay que aplicarla en la base antes de publicar la aplicación que genera códigos de 6 caracteres; la versión anterior sigue funcionando con el esquema nuevo.

1. **RLS.** Las políticas evalúan `is_staff()`, `staff_role()`, `is_gm()` y `auth.uid()` una vez por consulta. La lista de GM bajó de unos 4,3 s a 32 ms en la medición aislada. El planificador todavía recorre la tabla en esa lista, pero el costo ya cabe en el umbral.
2. **`ops_aplicar_patch`.** Compara `id` con el tipo de la clave primaria. `actualizar_pedido` quedó en 4,5 ms y dejó de recorrer `pedidos`.
3. **Stock.** Un producto sin control de existencias ya no se bloquea al crear el pedido. En el diagnóstico, las altas sobre el mismo producto libre quedaron al mismo ritmo que las altas sobre productos distintos.
4. **`ops_arqueo`.** Lee una vez los pagos del turno, usando los índices de turno. Un arqueo aislado tardó 7 ms y no recorrió pagos en secuencia.
5. **Códigos nuevos.** `generatePedidoCodigo` usa 6 caracteres. Los códigos anteriores de 4 siguen siendo válidos.

Queda un costo alto en reportes largos: `reporte_ventas` sobre 180 días tardó 3,5 s. Las funciones `reporte_numero` y `reporte_monto_bs` conservan `search_path` fijo porque las pruebas de reportes lo exigen. `reporte_detalle('pedidos', …)` sigue recalculando el agregado del periodo en cada página.

La corrida del 29 de diciembre, anterior a esta migración, midió 89 pedidos/s, 120 lecturas/s y una lista de GM de unos 3 s. Esos números ya no describen el esquema actual.

## Limitaciones

- **Solo mide PostgreSQL local.** No intervienen Astro, PostgREST, Supabase Auth, Storage ni Realtime. El costo de que Realtime compruebe RLS por suscriptor y por cambio no está incluido.
- **No mide Vercel Hobby:** invocaciones, duración de funciones, arranques en frío, concurrencia ni cuotas mensuales.
- **No mide los límites del plan de Supabase alojado:** CPU y memoria de la instancia, conexiones del pool, conexiones y mensajes de Realtime, transferencia y almacenamiento. Una instancia pequeña tendrá bastante menos capacidad que este equipo.
- **No hay latencia de red.** Cada consulta adicional que hace un endpoint suma un viaje a la base en producción.
- **No aplica los límites de Upstash.** Por ejemplo, el portal admite 30 lecturas por minuto por IP, suficientes para unos 6 clientes detrás de la misma IP; el checkout web admite 15 pedidos por minuto por IP y cada empleado, 60 cobros por minuto.
- **El trabajo por solicitud está simplificado.** Se omiten la validación de sesión, el desbloqueo de caja, la consulta previa de idempotencia, la suscripción y la lectura del catálogo; en el portal también la carga de métodos de pago y de tasa. Los avances de cocina se hacen con `ops_ejecutar`, aunque la pantalla de cocina actualiza directamente. Las consultas que no tienen `LIMIT` en la aplicación se limitaron a 1.000 filas.
- **Quedan fuera** combos, reparto y GPS, cierres de caja durante la carga, exportaciones completas y negocios con suscripción configurada.
- **Los escenarios se miden por separado.** Lecturas, escrituras y reportes simultáneos comparten CPU y se degradan entre sí.
- **El modelo es de lazo cerrado** y cada escalón dura pocos segundos. No revela fugas ni degradación en horas de uso, y el p99 con pocas muestras es poco fiable. La base completa cabe en memoria.
- **Hay variación entre corridas.** El generador y la base comparten el equipo, otros procesos estaban activos y el rendimiento de una laptop cambia con la temperatura. Dos corridas consecutivas coincidieron en los órdenes de magnitud, con diferencias apreciables en escalones aislados.


