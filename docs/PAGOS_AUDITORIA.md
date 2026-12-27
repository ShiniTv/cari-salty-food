# Pagos, auditoría y operaciones transaccionales

Migraciones: `20261227000034_pagos_auditoria.sql` y `20261227000035_operaciones_transaccionales.sql`. Aplicarlas antes de publicar la versión de la aplicación que las utiliza.

## Registro de pagos

`public.pagos` es un registro de solo agregado. Cada movimiento guarda importe, moneda original, tasa, equivalente en USD, referencia, empleado, turno y origen (`caja`, `pos`, `web`, `reparto`, `gm` o `historico`).

- Un pedido puede cobrarse con varios métodos de pago. La suma de las partes debe ser igual al total.
- Los cobros web aprobados y los cobros del repartidor también generan movimientos mediante triggers.
- Todo cobro, incluido el web, se asigna al turno abierto en ese momento.
- Si no hay un turno abierto, el movimiento se guarda sin turno y se incorpora al siguiente turno que se abra, mediante `public.pagos_turno_diferido`. La vista `public.pagos_con_turno` muestra el turno efectivo.
- Las devoluciones son movimientos inversos y se registran en el turno actual.

## Datos históricos

La migración crea un cobro por cada pedido que ya tenía `pagado_at` y comprueba que la suma coincida con los pedidos. Los pedidos históricos cancelados o no disponibles reciben un movimiento `ajuste_historico`, porque el sistema anterior los excluía de los totales. Los cobros históricos recibidos fuera de un turno conservan el turno vacío.

## Cancelaciones y anulaciones

El personal anula pedidos en lugar de borrarlos. El pedido y sus comprobantes se conservan. Cancelar un pedido cobrado conserva el cobro original; si se devuelve el dinero, el personal marca la devolución y se registra el movimiento inverso. Si el pedido ya estaba cancelado, se puede registrar la devolución después desde **Anular**.

## Auditoría

`public.auditoria` registra cambios de precios, cobros, inventario, estados, caja, perfiles y promociones. El servidor indica explícitamente el empleado; las escrituras directas desde el navegador usan el usuario autenticado.

## Transacciones e idempotencia

`public.ops_ejecutar` solo puede ejecutarse con service role. Reúne en una transacción la creación de pedidos y el uso de cupones, los cobros, los cambios de estado, los ajustes, las anulaciones, el inventario y el cierre de caja. TypeScript calcula los precios y PostgreSQL verifica que el importe y el estado no hayan cambiado.

El cliente envía `Idempotency-Key` mediante `src/lib/idempotenciaClient.ts`. La clave, el resumen de la solicitud y la respuesta se guardan en la misma transacción. Un reintento igual devuelve la respuesta anterior; usar la misma clave con otros datos devuelve 409. Las pestañas abiertas con la versión anterior pueden omitir la clave durante la transición.

El panel GM guarda solo los campos editados de un producto mediante `PATCH /api/gm/items`. Los cambios de existencias generan movimientos de inventario.

## Reportes y conciliación

La migración `20261227000036_reportes_sql.sql` calcula en SQL los totales de ventas y contabilidad a partir del registro de pagos. Los pagos mixtos se distribuyen entre sus métodos reales y las devoluciones se descuentan en la fecha de la devolución. El panel GM muestra la conciliación con el cálculo anterior basado en pedidos.

Las exportaciones descargan el detalle completo por páginas y se detienen si los pagos cambiaron durante la lectura. La caja agrupa los movimientos por turno; ventas y contabilidad los agrupan por fecha del movimiento. La pestaña **Auditoría** del panel GM permite consultar los cambios registrados.

## Pruebas

`npm run test:db` ejecuta `supabase/tests/operaciones.sql` y pruebas de pedidos y cobros simultáneos contra una base local.
