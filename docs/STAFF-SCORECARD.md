# Scorecard del sistema staff — Cari Salty Food

Fecha: **2026-12-23** · Verificado en local contra `http://localhost:4321` con la cuenta GM de prueba.

Esta nota cubre el panel GM y las pantallas de staff. El scorecard del sitio público sigue en [`QA-SCORECARD.md`](./QA-SCORECARD.md).

## Metodología

Score por área (0–10) según lo que se pudo comprobar en esta pasada: typecheck, unit, lint, build y recorrido en browser a 1280×800 y 390×844.

"Verificado" = visto en pantalla o cubierto por un comando de este repo. "Pendiente" = no se pudo ejercitar sin mutar datos vivos, o no forma parte de esta pasada.

El recorrido no creó pedidos, no cambió estados, no guardó horario, marca, cupones ni media, y no tocó `ops.cerrado`.

## Score por área

| Área | Score | Verificado | Pendiente |
|---|---|---|---|
| GM · Menú | **9.0** | Labels visibles en el alta, categorías de la base (CariBurgers, Extras, Raciones, Salchipapas, Hot Dogs, Especial crunchy, Bebidas), **Agotar** con confirmación en código, en el teléfono **Editar** + **Más** | No se pulsó Agotar ni se creó un ítem |
| GM · Ventas | **9.0** | Este mes: 2 cobrados, $23.00, tickets CARI-UN4J y CARI-9KDH. CARI-NL79 (sin cobro) no entra. Abrir CARI-UN4J lleva a Pedidos con la búsqueda en ese código. Contabilidad del mismo mes también da $23.00 | La muestra no llegó a 500, así que el aviso de tope no apareció. Excel/PDF no se descargaron; el endpoint filtra `pagado_at` y excluye cancelado / no disponible |
| GM · Contenido | **9.0** | Operación, Textos y Fotos separados. Textos dice que el pago se edita en Métodos de pago. No aparecen titular, Pago Móvil ni instrucciones | No se guardó horario ni textos |
| GM · Cupones y Marca | **8.4** | Marca: Identidad, Contacto, Ticket, "Marca al día" y **Guardar marca** fijo abajo, en escritorio y teléfono. Cupones muestra el alta y el vacío | La lista de cupones estaba vacía: Editar y Deshacer no se vieron sobre un cupón real. Están cableados a PATCH y a restaurar `id` + `usos_actuales` |
| GM · Resto | **8.6** | Imágenes pide texto alternativo antes de subir. Contabilidad filtra gastos y facturas del 2026-12-01 al 2026-12-23. La paleta lista las 13 secciones y encuentra CARI-UN4J. `?` abre los atajos. La pestaña se llama Mesas, `?tab=salon` abre Mesas y `/salon` sigue siendo el salón | La librería tenía 0 archivos, así que **Cargar más** no apareció |
| Staff · marca y contraste | **8.8** | Títulos: GM, Caja, Cocina, Salón, Mis entregas, Equipo, todos con el nombre de marca. Logo con `aria-label` de la marca. Ayuda de login en `text-white/65` (contraste 8.4 sobre el fondo). Placeholder del login pasado a `text-white/60` (7.3 sobre el campo). El menú móvil del GM ahora muestra el nombre de cada sección | Las pantallas de login no se reabrieron: la sesión GM ya estaba iniciada. El contraste se midió sobre los estilos compartidos de `StaffSignIn` |
| Demo del turno | **8.2** | Pedido web CARI-UN4J en el portal, cola de Pedidos, cocina con CARI-9KDH en preparación, caja Web con los 3 pedidos, ventas del mes. Escritorio y 390×844 | No se avanzó ningún estado ni se cobró: esos pedidos ya estaban en curso y no había que dejar mutaciones |

**Global staff: 8.7 / 10**

## Comandos de esta pasada

| Comando | Resultado |
|---|---|
| `npm run typecheck` | 0 errores (hints de deprecación ya existentes, más `returnValue` en Marca) |
| `npm run lint` | OK |
| `npm run test:unit` | 34 archivos, 256 tests |
| `npm run build` | OK. Aviso ya conocido de chunk > 500 kB y Node local 26 frente al runtime 24 de Vercel |

Los E2E de GM y staff siguen haciendo skip si faltan `GM_TEST_EMAIL` / `GM_TEST_PASSWORD`. El circuito staff también necesita `SUPABASE_SERVICE_ROLE_KEY`.

## Qué queda fuera

Recall de cocina, CRM, inventario, combos, PIN de caja, app nativa iOS y pasarela de pago.
