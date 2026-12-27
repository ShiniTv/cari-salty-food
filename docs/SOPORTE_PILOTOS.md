# Soporte, capacitación y continuidad de los pilotos

Completar los datos entre corchetes antes de iniciar cada piloto. Los horarios y tiempos siguientes son una propuesta operativa.

## 1. Canales y horarios de soporte

Horario de referencia: **America/Caracas**.

| Franja | Cobertura propuesta | Canal |
|---|---|---|
| Lunes a viernes, [horario] | Todas las consultas | [WhatsApp / teléfono / correo] |
| Noches, todos los días, hasta el cierre del local | Incidentes críticos y altos | [teléfono de guardia] |
| Sábados, domingos y feriados | Incidentes críticos y altos | [teléfono de guardia] |
| Fuera de la cobertura acordada | Mensaje para el siguiente turno | [correo] |

Asignar una persona de guardia y un reemplazo para cada noche y fin de semana. Publicar el calendario semanalmente: **[responsable]**.

| Prioridad | Ejemplo | Respuesta inicial propuesta |
|---|---|---|
| Crítica | El local no puede registrar pedidos, cobrar o acceder al sistema; incidente de seguridad | 30 minutos, incluidas noches y fines de semana |
| Alta | Falla una función principal, pero el local puede seguir operando | 2 horas |
| Normal | Consulta, error menor o solicitud de capacitación | Siguiente día hábil |

Escalamiento: si no hay respuesta, contactar al reemplazo **[contacto]**. Si el sistema sigue caído, aplicar el procedimiento manual de la sección 4.

Registrar cada intervención como costo de categoría `soporte` con `scripts/plataforma.mjs`. No pedir contraseñas, PIN ni códigos de verificación por chat.

## 2. Acceso temporal de soporte

1. El administrador del restaurante entra en **GM → Suscripción y datos**, con verificación en dos pasos.
2. Indica la persona de soporte, el motivo, el alcance y la duración: entre 5 minutos y 24 horas.
3. El sistema muestra un código una sola vez. El administrador lo entrega por un canal privado.
4. La persona de soporte abre `/soporte` en el sitio del restaurante e ingresa el código.
5. El alcance **Diagnóstico general** muestra cantidades y estado general. **Diagnóstico y últimos pedidos** agrega los últimos 100 pedidos, sin nombres, teléfonos ni direcciones.
6. El acceso es de solo lectura. Vence automáticamente y el administrador puede revocarlo antes.
7. La base de datos guarda solo el hash del código y registra la concesión, cada consulta, los intentos fuera de alcance y la revocación.

El acceso también funciona durante la suspensión o cancelación. Si el administrador que lo concedió pierde su rol, el acceso deja de funcionar.

## 3. Capacitación por rol

Usar datos ficticios en un entorno de pruebas. Registrar la asistencia y las horas como categoría `capacitacion`.

| Rol | Contenido | Comprobación práctica |
|---|---|---|
| Administrador (`gm`) | MFA, equipo y roles, catálogo, precios, inventario, métodos de pago, reportes, suscripción, exportación y soporte | Activar MFA, crear un usuario, editar un producto y descargar una exportación |
| Recepción (`recepcion`) | Apertura de caja, PIN, pedidos locales, retiro y delivery, comprobantes, cobros, anulaciones y cierre | Abrir caja, registrar y cobrar un pedido, cerrar caja y explicar diferencias |
| Cocina (`cocina`) | Lectura de comandas, preparación, pedidos listos y devolución a cocina | Avanzar un pedido y reconocer sus notas |
| Mesero (`mesero`) | Mesas, rondas, modificadores y entrega en salón | Enviar una ronda a una mesa y marcarla como entregada |
| Repartidor (`repartidor`) | Asignación de entregas, GPS durante el turno, cobro al entregar y fin de turno | Completar una entrega y desactivar el GPS |
| Todos | Indicador de conexión, borradores, reintentos y procedimiento manual ante cortes | Simular un corte y reconciliar los pedidos en papel |

Registro: fecha **[fecha]**, participante **[nombre]**, rol **[rol]**, instructor **[nombre]**, duración **[horas]**.

## 4. Procedimiento manual ante cortes de internet o electricidad

### Preparación

- Mantener formularios impresos y numerados, copias del menú con precios, linternas y una lista de teléfonos del personal.
- Designar a una persona responsable de coordinar el corte.
- Si hay UPS o datos móviles, comprobar periódicamente que funcionan.

### Durante el corte

1. Revisar el indicador de conexión del POS. Si la página sigue abierta, el borrador del pedido se conserva en ese navegador.
2. Si un pedido ya se envió y no hubo confirmación, anotar en papel **«posible envío»** y no crear otro pedido igual en el sistema hasta verificarlo.
3. Tomar los pedidos nuevos en formularios numerados: hora, mesa o tipo de entrega, productos, cantidades, notas, total, forma de pago y referencia. Anotar solo los datos personales necesarios.
4. Entregar una copia a cocina y conservar otra en caja. Para delivery, coordinar por teléfono.
5. Si no hay electricidad, apagar o desconectar equipos sensibles cuando sea seguro. No intentar cobrar con terminales sin energía.
6. Continuar con las cuentas abiertas que ya estaban registradas, anotando sus cobros en papel con el código del pedido.

### Al recuperar el servicio

1. Comprobar que el POS indique **Conectado**.
2. Reintentar primero los envíos pendientes desde el mismo borrador. El reintento usa la misma clave y evita duplicados.
3. Comparar cada formulario con los pedidos existentes en el sistema.
4. Registrar una sola vez los pedidos manuales que no existan. Incluir el número del formulario en la nota, por ejemplo `Manual M-001`.
5. Registrar los cobros y verificar referencias de pago para evitar duplicados.
6. Revisar inventario, cerrar la caja y comparar el efectivo con los formularios.
7. El administrador firma la conciliación. Guardar los formularios en un lugar protegido y destruirlos cuando termine el plazo de conservación acordado.

El POS no sincroniza pedidos automáticamente al recuperar la conexión y no es un sistema completo sin conexión.

## 5. Incidentes de datos personales

1. Detectar y registrar la hora, el alcance y los sistemas afectados.
2. Contener: revocar accesos de soporte, cerrar sesiones y rotar credenciales comprometidas.
3. Notificar al administrador del restaurante dentro de 24 horas desde el conocimiento del incidente.
4. Evaluar con el restaurante la comunicación a personas afectadas y autoridades.
5. Recuperar el servicio siguiendo [RESPALDOS.md](RESPALDOS.md).
6. Documentar causas y medidas correctivas.

## 6. Revisión periódica de conservación

Una vez al mes, el administrador revisa los datos que superaron los plazos de la política de privacidad. Verificar también que `pg_cron` esté activo para eliminar ubicaciones de repartidores de más de 24 horas. Los pagos y la auditoría son registros de solo agregado; cualquier eliminación o anonimización de esos datos requiere un procedimiento controlado por el administrador de la base y debe respetar las obligaciones legales.
