# Contrato de uso para piloto pagado — BORRADOR

> **BORRADOR SIN FIRMAR.** Este documento es una propuesta. Debe completarse, revisarse legalmente y firmarse por ambas partes antes de iniciar el piloto. Su presencia en el repositorio no acredita aceptación ni firma.

## 1. Partes y objeto

- **Proveedor:** [nombre o razón social], [documento/RIF], [domicilio], [contacto].
- **Cliente:** [nombre o razón social del restaurante], [RIF], [domicilio], [contacto].
- **Fecha y lugar:** [fecha], [ciudad].

El Proveedor concede al Cliente una licencia no exclusiva y no transferible para usar la plataforma de pedidos, caja, cocina, salón y reparto en una sucursal. Durante esta fase, cada Cliente tiene una instalación dedicada en Vercel y Supabase.

El piloto comienza el **[fecha]** y dura **[30 a 45]** días. Durante ese período, todos los pilotos usan la misma versión **[versión]**, sin ramas personalizadas. Las mejoras comunes se entregan a todos los pilotos.

## 2. Propiedad del código y de los datos

1. El Proveedor, o **[titular]**, conserva los derechos sobre el código, las migraciones, la documentación técnica y las mejoras de la plataforma. Antes de firmar, el Proveedor debe acreditar su facultad para comercializar el software. Ver [VALIDACION_COMERCIAL.md](VALIDACION_COMERCIAL.md).
2. Los componentes de terceros conservan sus propias licencias.
3. El Cliente conserva su marca, logotipo, menú, fotografías y demás contenido, y autoriza al Proveedor a usarlos únicamente para prestar el servicio.
4. El Cliente conserva la propiedad y el control de sus datos: pedidos, clientes, pagos, inventario, contabilidad y cuentas de su personal. El Proveedor no los vende ni los usa para otros clientes.
5. El Cliente puede exportar sus datos desde el panel de administración.

## 3. Tratamiento de datos personales

1. El Cliente decide para qué se tratan los datos personales de sus clientes y trabajadores. El Proveedor los trata por cuenta del Cliente, siguiendo sus instrucciones y únicamente para prestar, mantener y proteger el servicio.
2. Datos comprendidos: contacto, direcciones y ubicación de entrega de clientes; fichas de clientes; comprobantes de pago; cuentas del personal; última ubicación GPS de repartidores durante su turno.
3. El Proveedor aplica acceso por roles, verificación en dos pasos para administradores, respaldos cifrados y confidencialidad de su personal.
4. Subencargados: Vercel, Supabase, [Upstash/Vercel KV], [proveedor de mapas], [otros]. Ubicaciones del tratamiento: **[completar]**. El Proveedor avisará cambios de subencargados con **[plazo]** de anticipación.
5. El acceso de soporte requiere autorización del administrador del Cliente, es de solo lectura, vence automáticamente en un máximo de 24 horas y queda auditado.
6. El Proveedor notificará al Cliente cualquier incidente de seguridad que afecte sus datos sin demora y dentro de **24 horas** desde que tenga conocimiento, con la información disponible y las medidas de contención. Después colaborará en la investigación y en las comunicaciones necesarias.
7. El Proveedor ayudará al Cliente a atender solicitudes de acceso, corrección o eliminación dentro de **[plazo]**.
8. Se aplican los plazos de conservación publicados en la política de privacidad del Cliente, que ambas partes deben revisar antes de publicar: **[confirmar plazos]**.

## 4. Precio y pagos

| Concepto | Importe |
|---|---|
| Instalación, pago único | USD [monto] |
| Suscripción mensual, un solo plan | USD [monto] |
| Impuestos | [definir] |
| Horas de soporte o capacitación adicionales | [definir] |

1. Los precios se expresan en dólares estadounidenses (USD). Se aceptan pagos en USD, bolívares (VES) y, si se acuerda, USDT.
2. Los pagos en bolívares se convierten con la tasa oficial del **Banco Central de Venezuela (BCV)** vigente en la fecha del pago, o la última anterior disponible si ese día no hubo publicación. Alternativa acordada: **[tasa manual / no aplica]**.
3. Cada pago electrónico debe indicar su referencia. El Proveedor registra una sola vez cada referencia y rechaza referencias duplicadas.
4. Fecha de vencimiento: **[día o periodicidad]**. Medios de pago: **[completar]**.
5. Cambios de precio: requieren aviso con **[plazo]** y aceptación del Cliente para el siguiente período.
6. Los tickets emitidos por la plataforma son documentos no fiscales. El Cliente conserva su proceso de facturación fiscal.

## 5. Falta de pago

| Etapa | Plazo propuesto | Efecto |
|---|---|---|
| Aviso | [5] días antes del vencimiento | Funcionamiento normal con aviso en el panel |
| Gracia | [5] días después del vencimiento | Funcionamiento normal con aviso |
| Bloqueo de pedidos nuevos | [5] días después de la gracia | No se crean pedidos nuevos; se permiten otras modificaciones |
| Solo lectura | Después del bloqueo | Consulta, exportación y finalización de pedidos en curso |

En todas las etapas, el Cliente puede cobrar y cerrar cuentas abiertas, completar entregas en curso, cerrar la caja y exportar sus datos. La falta de pago no elimina los datos.

## 6. Soporte y capacitación

El soporte, la capacitación y el procedimiento ante cortes se rigen por [SOPORTE_PILOTOS.md](SOPORTE_PILOTOS.md).

- Canal de soporte: **[canal]**.
- Canal para noches y fines de semana: **[canal y horario]**.
- Tiempos de respuesta acordados: **[completar]**.
- Capacitación inicial: **[horas]** para cada rol.

## 7. Cuentas, dominio e infraestructura

- Control de la cuenta de Vercel: **[Proveedor / Cliente]**.
- Control del proyecto de Supabase: **[Proveedor / Cliente]**.
- Control del dominio: **[Proveedor / Cliente]**.
- Las credenciales administrativas de la plataforma quedan bajo control del Proveedor cuando este administre la suscripción.

## 8. Terminación y salida

1. Cualquiera de las partes puede terminar el contrato con aviso de **[días]**. El Cliente puede solicitar la cancelación al Proveedor.
2. Al cancelar, la instalación pasa a solo lectura. El Cliente puede terminar los pedidos en curso, cerrar cuentas y caja, y exportar sus datos.
3. Durante **[30]** días después de la cancelación, el Proveedor mantiene disponible la exportación y entrega, si se solicita, una copia de los archivos almacenados.
4. Cumplido ese plazo, el Proveedor elimina los datos de la instalación activa dentro de **[plazo]**, salvo conservación exigida por ley. Los respaldos se eliminan al completar su ciclo de retención.
5. Se devuelve o transfiere el dominio y se revocan los accesos del Proveedor y del personal según corresponda.
6. Los importes pendientes hasta la fecha de terminación se liquidan según **[definir]**.

## 9. Otras condiciones

- Responsabilidad y límites: **[completar]**.
- Confidencialidad: **[completar]**.
- Ley aplicable y resolución de conflictos: **[completar]**.

## 10. Firmas

| Proveedor | Cliente |
|---|---|
| Nombre: | Nombre: |
| Firma: | Firma: |
| Fecha: | Fecha: |
