# Validación comercial de la plataforma

Estado: pendiente de confirmación por las personas responsables. Este documento prepara la validación; todavía no registra acuerdos firmados ni entrevistas realizadas.

## 1. Titularidad del código

`src/pages/copyright.astro` incluye el código, el layout y la experiencia de usuario entre los contenidos protegidos de Cari Salty Food. El repositorio no contiene un archivo de licencia general. Antes de vender o alquilar el sistema, las partes deben firmar quién es titular del software y quién puede comercializarlo.

### Borrador de acuerdo de titularidad

Entre **[desarrollador o titular del software]**, identificado como **[documento]**, y **[Cari Salty Food]**, identificado como **[RIF]**, en **[ciudad]**, el **[fecha]**:

1. **Software.** Se reconoce a **[titular]** como titular del código fuente, la arquitectura, las migraciones y la documentación técnica de la plataforma, con facultad de licenciarlo, alquilarlo y modificarlo para terceros. Si hubo cesión o trabajo por encargo, adjuntar el documento correspondiente.
2. **Contenido de Cari Salty Food.** Cari Salty Food conserva su nombre, marca, logotipo, eslogan, menú, descripciones, precios, fotografías, reseñas y datos de sus clientes. Estos elementos no se incluyen en la licencia para otros negocios.
3. **Uso por Cari Salty Food.** Cari Salty Food podrá seguir usando la plataforma en las condiciones **[describir]**.
4. **Datos.** Cada negocio conserva la propiedad de sus datos operativos y de sus clientes.
5. **Firmas.** ______________________ / ______________________

Revisar el borrador con un asesor legal antes de firmarlo. Después de firmar, actualizar `src/pages/copyright.astro` para reflejar el acuerdo.

### Separación de contenidos

| Elemento | Tratamiento |
|---|---|
| Código, migraciones, componentes y documentación técnica | Software reutilizable, sujeto al acuerdo de titularidad |
| Marca, logo, eslogan y textos de CARI | Exclusivos de CARI; cada negocio configura los suyos |
| Menú, precios y fotografías de `src/assets/media/` y Storage | Exclusivos de CARI, salvo imágenes con licencia propia verificada |
| Reseñas, clientes, pedidos, comprobantes y datos de pago | Datos del negocio; no se copian a otros negocios |
| Demostraciones comerciales | Usar el entorno de pruebas con datos ficticios (`docs/ENTORNOS.md`) |

## 2. Licencias de terceros

Inventario inicial según `package-lock.json` y los paquetes instalados:

- La mayoría de las dependencias directas usan MIT. `leaflet` usa BSD-2-Clause y `lucide` usa ISC. Conservar los avisos de copyright y licencia.
- Las fuentes `@fontsource/archivo-black`, `@fontsource/dm-sans` y `@fontsource/pacifico` usan OFL-1.1.
- **GSAP 3.15** declara una licencia propia: https://gsap.com/standard-license. Revisar su texto antes de comercializar.
- Hay dependencias transitivas MPL-2.0. Los binarios de libvips usados por `sharp` declaran LGPL-3.0-or-later.
- `jszip` permite elegir MIT o GPL-3.0-or-later; usar la opción MIT.
- `caniuse-lite` usa CC-BY-4.0.
- `buffers` no declara licencia en `package-lock.json`; revisar el paquete manualmente.
- Los mapas usan mosaicos públicos de OpenStreetMap. Contratar un proveedor comercial antes de abrir las ventas.

## 3. Servicios e impuestos

- [ ] Confirmar que el plan contratado de Vercel permite uso comercial. El plan Hobby está limitado a uso personal no comercial.
- [ ] Confirmar el plan de Supabase, sus términos comerciales, respaldos disponibles y capacidad.
- [ ] Confirmar el plan del servicio de límites de peticiones (Upstash/Vercel KV).
- [ ] Revisar con un contador la configuración de impuestos de `src/lib/brand.ts`.

Puntos para el contador: `brand.iva_pct` se aplica como un único porcentaje incluido en los precios del menú. Si falta o es 0, el sistema lo trata como exento; acepta valores de hasta 30. No distingue productos gravados y exentos dentro del mismo pedido. `brand.igtf_pct` es opcional y admite hasta 10, aunque el valor previsto es 3 para contribuyentes especiales que reciben divisas. Los tickets se imprimen como **DOCUMENTO NO FISCAL**.

## 4. Oferta inicial

Dirigida a locales de comida rápida de una sola sucursal en Venezuela.

- **Modalidad:** pago inicial de instalación de **[monto]** más renta mensual de **[monto]**. Moneda: **[USD / VES]**. Tasa para pagos en bolívares: **[definir]**.
- **Un solo plan:** menú digital, pedidos web para delivery y retiro, POS, salón y mesas, cocina, reparto con ubicación, inventario, cupones, arqueo de caja, contabilidad operativa, reportes y gestión del equipo.
- **Moneda y pagos:** precios en USD y bolívares con tasa BCV, Pago Móvil y otros métodos configurables.
- **Instalación:** configuración de marca, catálogo, usuarios y capacitación inicial.
- **Facturación fiscal:** los tickets del sistema son documentos no fiscales. El negocio conserva su proceso de facturación fiscal.
- **Excepciones:** la venta del código o una instalación dedicada se cotizan por separado.

El precio se fijará después de medir costos de instalación, soporte, infraestructura, mapas y cobranza.

## 5. Guía de entrevista

Entrevistar a entre 8 y 10 dueños de restaurantes. Duración sugerida: 25 a 30 minutos. Pedir permiso antes de grabar.

1. ¿Cuántas sucursales tiene y cuántos pedidos atiende en un día normal?
2. ¿Qué sistema usa hoy para tomar pedidos, cobrar y controlar la cocina?
3. ¿Cuánto paga por ese sistema, los equipos y las comisiones de otras plataformas?
4. ¿Cuál fue el último problema que tuvo con pedidos, caja o inventario? ¿Cómo lo resolvió?
5. ¿Cómo maneja pagos en dólares y bolívares, la tasa BCV y la verificación de Pago Móvil?
6. ¿Cómo organiza el delivery y el seguimiento de los repartidores?
7. ¿Cómo hace el cierre de caja y quién revisa las diferencias?
8. ¿Qué necesita para su facturación fiscal? ¿Usa máquina fiscal, imprenta digital u otro proceso?
9. ¿Qué hace cuando se corta internet o la electricidad?
10. ¿Qué tendría que mejorar para cambiar de sistema? ¿Qué le impediría cambiar?
11. Después de mostrar la demostración: ¿qué parte le resulta más útil y cuál le falta?
12. ¿Cuánto estaría dispuesto a pagar por la instalación y por mes?
13. ¿Participaría en un piloto pagado? ¿En qué fecha podría empezar?

### Registro de entrevistas

| N.º | Negocio | Fecha | Sistema actual | Costo actual | Motivo para cambiar | Facturación fiscal | Precio aceptable | Interés en piloto |
|---|---|---|---|---|---|---|---|---|
| 1 | | | | | | | | |
| 2 | | | | | | | | |
| 3 | | | | | | | | |
| 4 | | | | | | | | |
| 5 | | | | | | | | |
| 6 | | | | | | | | |
| 7 | | | | | | | | |
| 8 | | | | | | | | |
| 9 | | | | | | | | |
| 10 | | | | | | | | |

## 6. Pilotos

Buscar 2 o 3 pilotos con compromiso de pago. Antes de iniciar cada uno, firmar un contrato de uso que defina propiedad del código y de los datos, tratamiento de datos personales, precio, soporte y salida.

| Negocio | Compromiso de pago | Inicio | Primera renovación pagada | Cierres de caja cuadran | Horas de soporte |
|---|---|---|---|---|---|
| | | | | | |
| | | | | | |
| | | | | | |

Criterio para continuar: al menos dos pilotos pagan una renovación, sus cierres de caja cuadran y el costo de soporte es sostenible.
