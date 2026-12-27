# Suscripciones, exportación y costos de pilotos

Cada piloto usa una instalación dedicada. Aplicar las migraciones `20261227000045`, `20261227000046` y `20261227000047` antes de publicar la aplicación.

La migración no crea ninguna suscripción. Mientras no exista una configuración, la instalación funciona sin restricciones. Configurar la suscripción únicamente después de que ambas partes firmen el contrato: [CONTRATO_PILOTO_BORRADOR.md](CONTRATO_PILOTO_BORRADOR.md).

## Estados

| Estado | Cuándo ocurre | Comportamiento |
|---|---|---|
| `sin_configurar` | No hay suscripción | Funcionamiento normal |
| `activa` | Antes del aviso | Funcionamiento normal |
| `aviso` | Desde 5 días antes del vencimiento | Funcionamiento normal, con aviso |
| `gracia` | Desde el vencimiento, durante 5 días | Funcionamiento normal, con aviso |
| `bloqueo_pedidos` | Al terminar la gracia, durante 5 días, o por suspensión manual | Se bloquean pedidos nuevos y aumentos de productos en pedidos existentes |
| `solo_lectura` | Después del bloqueo, o por suspensión manual en este modo | Lectura, exportación y finalización de pedidos existentes |
| `cancelada` | Cancelación por la plataforma | Igual que solo lectura; se conservan los datos |

Los plazos son valores iniciales configurables por la plataforma. El estado se calcula con la hora de la base de datos, sin depender de una tarea programada.

Durante la suspensión, la cancelación y el modo de solo lectura se puede cobrar y cerrar cuentas abiertas, preparar y entregar pedidos existentes, cancelar pedidos, abrir una caja si es necesario para terminar operaciones pendientes y cerrar la caja. El administrador puede exportar los datos y gestionar el acceso de soporte.

Las restricciones se aplican en el middleware y los endpoints del servidor, y mediante triggers de PostgreSQL que también cubren escrituras directas desde el navegador. Los reintentos de un pedido que ya se guardó devuelven el resultado anterior.

Si una migración futura agrega una tabla del negocio, agregar también los triggers `zzzz_saas_guardia` y `zzzz_saas_truncate`, y decidir si la tabla se incluye en `public.saas_exportar_tablas()`.

## Administración por la plataforma

El restaurante solo puede consultar su suscripción en **GM → Suscripción y datos**. No hay un endpoint de la aplicación para cambiarla.

Crear `.env.plataforma.local`, fuera del control de versiones, en el equipo del operador:

```dotenv
PLATAFORMA_SUPABASE_URL=https://<ref>.supabase.co
PLATAFORMA_SUPABASE_SERVICE_ROLE_KEY=<clave>
PLATAFORMA_VERSION_PILOTO=<versión común>
```

El proveedor debe conservar el control de estas credenciales. Si el restaurante administra por sí mismo el proyecto de Supabase o la clave de servicio, podría modificar la base; definir el control de las cuentas en el contrato.

```powershell
node --env-file=.env.plataforma.local scripts/plataforma.mjs consultar
node --env-file=.env.plataforma.local scripts/plataforma.mjs configurar --datos .\suscripcion.json --operador "Ana"
node --env-file=.env.plataforma.local scripts/plataforma.mjs configurar --datos .\suscripcion.json --operador "Ana" --confirmar <ref>.supabase.co --yes
```

Sin `--yes`, el script solo simula la operación. Para aplicar un cambio exige confirmar el host de destino.

Ejemplo de configuración inicial:

```json
{
  "vencimiento": "2027-02-01T00:00:00-04:00",
  "moneda": "USD",
  "precio_mensual_usd": null,
  "precio_instalacion_usd": null,
  "tasa_fuente": "bcv",
  "contrato_referencia": "<referencia del contrato firmado>",
  "piloto_inicio": "2027-01-01",
  "piloto_dias": 30,
  "version": "<versión común>",
  "aviso_dias": 5,
  "gracia_dias": 5,
  "bloqueo_dias": 5
}
```

Reemplazar los precios nulos por los importes acordados antes de registrar pagos.

Acciones:

- `configurar`: crea o modifica la configuración.
- `suspender`: `{"modo":"bloqueo_pedidos","motivo":"..."}` o `{"modo":"solo_lectura","motivo":"..."}`.
- `reactivar`: `{"motivo":"...","vencimiento":"2027-03-01T00:00:00-04:00"}`. El vencimiento es opcional si el actual sigue vigente.
- `cancelar`: `{"motivo":"..."}`.
- `registrar_pago`, `registrar_costo`, `revertir_costo`, `registrar_disposicion`, `resumen`.

## Moneda y pagos de la suscripción

- Los precios de instalación y mensualidad se expresan en **USD**.
- Se aceptan pagos en **USD**, **VES** y **USDT**.
- VES: tasa **BCV** de la fecha de pago en Venezuela, o la última anterior disponible. La plataforma puede elegir `tasa_fuente: "manual"` y definir `tasa_manual`.
- USDT: el operador indica en `tasa` cuántos USDT equivalen a 1 USD.
- Cada pago guarda importe original, moneda, tasa, fuente y equivalente en USD.
- La referencia es obligatoria para pagos electrónicos. Se normaliza a mayúsculas y se eliminan espacios y signos; una referencia repetida se rechaza en toda la instalación.
- `clave` identifica el intento de registro: repetir la misma solicitud devuelve el pago anterior.
- Los pagos parciales de una mensualidad se acumulan. Al completar el importe, se extiende el vencimiento. Un pago no reactiva una suscripción cancelada; la plataforma debe reactivarla explícitamente.

```json
{
  "concepto": "mensualidad",
  "metodo": "pago_movil",
  "moneda": "VES",
  "importe": 0,
  "referencia": "<referencia>",
  "meses": 1,
  "clave": "<identificador único de 8 a 128 caracteres>"
}
```

Reemplazar `importe` por el monto recibido, mayor que cero.

## Exportación

**GM → Suscripción y datos → Descargar todos los datos** descarga un archivo JSON. Requiere rol `gm` y MFA, y funciona en cualquier estado de la suscripción.

La exportación recorre todas las páginas de las tablas del negocio e incluye un inventario de archivos de Storage. Excluye tokens del portal, tokens QR de mesas, PIN, desbloqueos de caja, credenciales de autenticación y respuestas internas de idempotencia. También excluye los costos internos de la plataforma.

El contenido binario de comprobantes e imágenes se obtiene con los respaldos de Storage descritos en [RESPALDOS.md](RESPALDOS.md). La exportación se realiza por páginas; para obtener una copia estrictamente simultánea de todos los datos, hacerla cuando no haya actividad.

## Versión común de los pilotos

Todos los pilotos usan la misma versión durante 30 a 45 días, sin ramas personalizadas.

1. Definir una etiqueta de Git común y registrar su versión o commit en `PLATAFORMA_VERSION_PILOTO`.
2. Configurar cada piloto con esa misma versión.
3. Publicar correcciones comunes para todos los pilotos. Si una corrección urgente requiere cambiar la versión durante el piloto, acordar y registrar el cambio de forma coordinada; la base impide cambiar la versión registrada antes de que termine el período.
4. Consultar cada instalación para verificar que todas registren la misma versión.

## Costos y fijación de precios

Registrar con `registrar_costo`:

```json
{
  "fecha": "2027-01-05",
  "categoria": "soporte",
  "horas": 1.5,
  "costo_hora_usd": 0,
  "moneda": "USD",
  "descripcion": "Atención de consulta"
}
```

Categorías: `instalacion`, `capacitacion`, `soporte`, `infraestructura`, `mapas`, `cobranza`, `otro`. Reemplazar el costo por hora de ejemplo. Los errores se corrigen con `revertir_costo`, que agrega un registro inverso.

Registrar la disposición a pagar con `registrar_disposicion`:

```json
{ "instalacion_usd": 0, "mensual_usd": 0, "notas": "Respuesta de la entrevista" }
```

Consultar el resumen:

```json
{ "desde": "2027-01-01", "hasta": "2027-01-31", "meses": 1, "margen_pct": 0 }
```

El resumen calcula costos iniciales, costos operativos y precios de referencia según el margen indicado, y los muestra junto con la disposición a pagar. El precio final se decide manualmente y se registra con `configurar`. Estos registros internos no se muestran al restaurante.

## Pruebas

```bash
npm run test:restore
npx vitest run src/lib/suscripcion.test.ts
```
