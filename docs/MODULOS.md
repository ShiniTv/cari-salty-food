# Módulos por negocio

El administrador elige las funciones de cada negocio en **GM → Administración → Módulos** (`/gm?tab=modulos`, atajo `H`). Hay configuraciones rápidas: todo activo, restaurante sin delivery, solo delivery y mostrador simple.

Sin configuración, todos los módulos están activos. La caja, el menú, los pedidos, las ventas, los pagos y el equipo forman el núcleo.

| Módulo | Clave | Al desactivarlo |
|---|---|---|
| Pedidos web | `pedidos_web` | El menú se puede ver, pero la web no acepta pedidos de retiro ni delivery |
| Cupones | `cupones` | Oculta y rechaza cupones |
| Pantalla de cocina | `cocina` | Cierra `/cocina`. La caja avanza los pedidos desde **En curso** |
| Salón y mesas | `salon` | Cierra `/salon` y los pedidos con QR. La caja sigue aceptando pedidos en local |
| Delivery y reparto | `delivery` | Quita delivery en la web y en caja, y cierra `/reparto` |
| Ajuste de inventario en caja | `inventario` | Oculta el ajuste en caja. El stock del menú se sigue descontando |
| Fichas de clientes | `clientes` | Oculta las fichas |
| Contabilidad | `contabilidad` | Oculta la contabilidad |

## Funcionamiento

- La configuración vive en `site_content`, sección `modulos`, con valores `1` o `0`. No requiere migración y la escribe el administrador con las políticas RLS existentes.
- Las API exclusivas de un módulo apagado responden `409` con `code: "modulo_inactivo"`. Los reintentos de pedidos ya registrados siguen devolviendo su respuesta.
- Desactivar un módulo conserva sus datos. Las pantallas abiertas aplican el cambio al recargarse.
- Los módulos adaptan la operación. No reemplazan los roles ni RLS, y el administrador del negocio puede volver a activarlos.
- Si hay un corte al leer la configuración, se conserva el último estado conocido o todos los módulos activos.

Antes de desactivar cocina, salón o delivery, terminá los pedidos en curso. En instalaciones limpias, si desactivás delivery dejá habilitado el retiro en **Instalación**.

Código: `src/lib/modulos.ts`, `src/lib/modulosServer.ts`, `src/lib/useModulos.ts` y `src/components/gm/ModulosPanel.tsx`.
