# Pedidos — Cari Salty Food

Flujo híbrido: **el sistema es la fuente de verdad**; WhatsApp es el canal de aviso/contacto.
Implementación: `src/lib/orders.ts`, `src/lib/whatsapp.ts`, `src/pages/api/pedidos*`, `src/components/pedido/PedidoPortal.tsx`.

## 1. Estados del pedido

| Estado | Etiqueta (cliente) | Descripción |
|---|---|---|
| `nuevo` | Nuevo — esperando local | Acaba de crearse |
| `disponible` | Disponible | El local lo confirma |
| `no_disponible` | No disponible | El local rechaza/marca no disponible |
| `ajuste_pendiente` | Esperando tu cambio | Recepción marcó ítem(s) no disponibles; el cliente responde en el portal |
| `esperando_pago` | Esperando tu pago | Se muestra la info de pago y el portal habilita comprobante |
| `pago_en_revision` | Comprobante en revisión | Cliente subió el comprobante |
| `pagado` | Pago confirmado | |
| `en_preparacion` | En preparación | |
| `listo` | Listo | |
| `en_camino` | En camino | Delivery asignado y salido con el repartidor (solo delivery, ver §5) |
| `entregado` | Entregado | |
| `cancelado` | Cancelado | |

`PEDIDO_ESTADOS` + `ESTADO_LABELS` viven en `src/lib/orders.ts`. El check de estados está en las migraciones de pedidos (incluye `ajuste_pendiente`).

### Ajuste por ítem (recepción → cliente)

1. Pedido en `nuevo` (canal `web` o `mesa`).
2. Recepción en POS → **Pedir cambio al cliente** (`POST /api/pos/pedidos/ajuste`) escribe `ajuste_json` y pasa a `ajuste_pendiente`.
3. Cliente en `/pedido/[codigo]` elige quitar / sustituir / cancelar (`POST /api/pedidos/[codigo]/ajuste`).
4. El server recalcula con service role. Siguiente estado: `esperando_pago` (delivery/pickup), `en_preparacion` (local), o `cancelado`.

### Pedido en mesa (QR)

- Cada mesa tiene `qr_token`; la URL pública es `/m/<token>`.
- Anónimo: fija sesión de mesa en el carrito (`tipo: local`) y va a `/menu`.
- Staff con acceso a `/salon`: redirige a `/salon?mesa=<id>`.
- `POST /api/pedidos` con `tipo: "local"` + `mesa_token` (nunca un `mesa_id` crudo del cliente) inserta `canal: "mesa"` y arranca en `nuevo`. Al confirmar sin ajuste → cocina (cuenta abierta).

## 2. API

### `POST /api/pedidos` — crear pedido

**Request** (`application/json`, máx 32 KB):

```jsonc
{
  "items_json": [ { "id": "cari", "qty": 1, "notes": "sin cebolla" } ],
  "total_estimado": 12.5,            // opcional — el server recalcula igual
  "nombre_cliente": "Nombre",
  "telefono": "0426…",
  "notas": "…",                      // opcional
  "tipo": "delivery" | "pickup" | "local",
  "direccion": "…",                  // requerida si tipo === "delivery"
  "lat": 7.8836, "lng": -67.4706,    // opcional, pin del mapa (solo delivery; se descarta si es inválido)
  "referencia": "Casa verja negra",  // opcional, máx 240 (solo delivery)
  "mesa_token": "…"                  // requerido si tipo === "local" (token del QR; el server resuelve mesa_id)
}
```

**Respuesta 200:**

```jsonc
{
  "ok": true,
  "stored": true,                    // false si no hay service role / la DB aún no tiene la tabla
  "id": "uuid",
  "codigo": "CARI-A3F2",
  "total": 12.5
}
```

**Errores:** `400` payload inválido / ítem no válido o agotado / falta dirección · `413` payload muy grande ·
`429` rate limit (15/min por IP) · `500` error interno.

Garantías del servidor:

- **Recálculo de precios:** nunca confía en el precio/`total_estimado` del cliente; re-valida contra el catálogo
  (`getAllItemsForPricing()` + `recalculatePedido`).
- **Código único:** `CARI-XXXX` con retry (hasta 4 intentos) ante colisión del índice único.
- **Insert solo con service role** — no existe policy anon insert (migración `0002`).
- Si no hay DB configurada, devuelve `stored: false` con el código para que el checkout continúe
  (flujo de degradación por WhatsApp).

### `GET /api/pedidos/[codigo]` — estado del pedido

Devuelve `pedido` (estado, etiqueta, total, datos, `items_json`, si tiene comprobante, `motivo`, `metodo_pago_id`, `tasa_usdt_ves`)
y, cuando el estado es `esperando_pago`/`pago_en_revision`/`pagado`, devuelve `metodos_pago` (cuentas activas configuradas en GM → **Métodos de pago**), `usdt` (tasa USDT/VES activa o snapshot del pedido) y `pago` (fallback legacy de `site_content`).
Errores: `400` código inválido · `404` no encontrado · `503` sin service.

**Conversión en el portal (`src/lib/metodosPago.ts`):**
- Métodos en `VES` (Pago Móvil / Transferencia): muestran `total_bs` (`total_usd × tasa_bcv`).
- Métodos en `USDT` (Binance Pay): convierten `total_bs / tasa_usdt` (el cliente ve el monto exacto en USDT y su ahorro vs BCV). Si no hay tasa USDT disponible, hace fallback seguro al monto base en USD.
- Métodos en `USD` (Zelle / Efectivo USD): muestran `total_usd`.
- Cada campo (banco/código, cédula/RIF, teléfono, cuenta, Binance ID, correo Zelle, monto) tiene su propio botón **Copiar** que limpia guiones, puntos y prefijos para pegar directo en apps bancarias de Venezuela.

Desde `en_camino` la dirección de entrega se muestra completa (`FULL_PII_ESTADOS`).

### `GET /api/pedidos/[codigo]/ubicacion` — seguimiento del delivery

Lo consume el tracker de `/pedido/[codigo]` (cada 10 s, solo con la pestaña visible). Respuesta:

```jsonc
{
  "ok": true,
  "tracking": {
    "state": "en_ruta" | "sin_senal" | "no_disponible",
    "repartidor": { "nombre": "Carlos" },   // solo primer nombre; null si no_disponible
    "position": { "lat": 7.884, "lng": -67.471 }, // redondeada a 3 decimales (~110 m); solo en_ruta
    "updated_at": "2026-11-28T20:00:00Z",
    "destino": { "lat": 7.8836, "lng": -67.4706 } // pin del cliente, si lo puso
  }
}
```

- `en_ruta`: pedido `en_camino`, delivery, repartidor en turno y última posición de hace ≤ 5 min.
- `sin_senal`: en camino pero sin posición fresca o el repartidor ya cerró turno.
- `no_disponible`: cualquier otro caso (el tracker no se muestra).
- Nunca expone coordenadas exactas, `repartidor_id`, teléfono ni historial. Lógica pura en `publicTracking` (`src/lib/reparto.ts`).
- Rate limit 60/min por IP. Respuesta `Cache-Control: no-store`.

### `POST /api/pedidos/[codigo]/comprobante` — subir comprobante

`multipart/form-data` con `file` (jpg/png/webp/pdf, máx 5MB) y `referencia` (opcional).

- Solo válido si el estado es `esperando_pago` o `pago_en_revision`.
- Sube al bucket **privado** `payment-proofs` (solo lectura GM) y pasa el pedido a `pago_en_revision`.
- Rate limit: 10/min por IP.

### `DELETE /api/pos/pedidos` — borrar un pedido (caja / GM)

Para cargas erróneas o duplicadas. El navegador no borra la fila: manda el JWT del empleado y el código.

**Request** (`application/json`): `{ "codigo": "CARI-A3F2" }`

- Solo `gm` y `recepcion` (cocina recibe 403).
- Rate limit 30/min por usuario.
- Si hay comprobante en `payment-proofs`, se intenta borrar también.
- 404 si el código no existe · 503 sin service role.

La UI está en **Cuentas abiertas**, **Pedidos web** y el escritorio de pedidos del GM. Hay que confirmar dos veces (`Eliminar` → `Sí, borrar`).

## 3. WhatsApp

`buildWhatsAppUrl(lines, opts)` genera `https://wa.me/<número>?text=…` con el detalle del pedido,
total y (si aplica) código + enlace de seguimiento. Número: `0426-0478368` (`584260478368`).

Usos:

- **Fallback** si el servidor no responde (botón "Abrir WhatsApp de todos modos" en la sheet).
- **Aviso post-pago** desde el portal ("Avisar por WhatsApp").
- Cualquier CTA directo de WhatsApp en el sitio.

## 4. Seguridad aplicada

- `zod` (`pedidoRequestSchema`, `cartLineSchema`) en el borde de la API.
- Rate limiting durable por IP (`src/lib/ratelimit.ts`): Upstash/Vercel KV vía REST (INCR+PEXPIRE) con fallback in-memory si no hay KV o si falla (nunca fail-closed). `comprobante`: 10/min; `POST /api/pedidos`: 15/60s.
- `getClientIp()` prioriza `x-vercel-forwarded-for` (proxy confiable) antes que `x-forwarded-for`.
- Comprobantes en bucket privado; nunca servidos al público sin auth GM.
- Uploads validados por MIME y tamaño en servidor y cliente (`src/lib/mediaUpload.ts`).

## 5. Reparto con GPS

Rol `repartidor` (`profiles.role`): ve solo sus entregas en `/reparto` ("Mis entregas"). Nunca entra en `is_staff()`, así que no lee pedidos de otros ni el resto del panel.

**Flujo:**

1. GM o recepción asignan un delivery a un repartidor (`PedidosDesk`, campo "Repartidor"; solo pedidos delivery, y el select se bloquea en `entregado` y `cancelado`).
2. El repartidor ve la entrega en `/reparto`, la abre en Google Maps o Waze y marca **Salir en camino** (`listo` → `en_camino`).
3. Mientras está en turno, su celular envía la posición (`useGpsSharing`): `watchPosition` con upsert throttled cada 12 s a `repartidor_ubicaciones`. Wake Lock mantiene la pantalla encendida cuando el navegador lo permite.
4. Al llegar: **Marcar entregado**. Si el pedido no está pagado, el repartidor debe elegir cómo cobró (`COBRO_ENTREGA_METODOS`). El trigger de `pedidos` setea `pagado_at` y `cobrado_entrega_at`.

**Datos y permisos:**

- `repartidor_ubicaciones`: una fila por repartidor (última posición, no historial). Lectura: el propio repartidor y `gm`/`recepcion`. `cocina` y `mesero` no la leen. Escritura: solo la propia fila, con rol `repartidor`.
- Retención: `purge_repartidor_ubicaciones()` borra filas con más de 1 día (pg_cron, cada 6 h, si la extensión está activa).
- Cliente: solo ve la posición redondeada vía `GET /api/pedidos/[codigo]/ubicacion` (ver §2).
- Pedidos: `lat`, `lng`, `referencia`, `repartidor_id`, `asignado_at`, `en_camino_at`, `entregado_at`, `cobrado_entrega_at`. El trigger `pedidos_guard_staff_update` impide que el repartidor toque montos, ítems, teléfono ni otros pedidos.

**Estados de GPS en el panel (admin):** `en_linea` (fix de ≤ 60 s), `sin_senal` (en turno pero sin fix reciente) y `fuera_de_turno`.

**Limitaciones conocidas:**

- **iPhone (Safari/PWA):** iOS suspende el GPS cuando la app no está en primer plano. Por eso el repartidor debe mantener la pantalla encendida y la app abierta. El aviso aparece en `/reparto`.
- Android en Chrome es más confiable, pero la pantalla bloqueada también puede cortar el envío según el fabricante (batería).
- Ruta para iPhone **pendiente de decisión**: (A) PWA piloto (lo que hay hoy, sin costo extra, con limitaciones de fondo); (B) app nativa con Expo + EAS Build (funciona desde Windows, requiere cuenta de Apple Developer); (C) Capacitor (requiere Xcode en Mac o build en la nube). Para GPS confiable en iPhone con el celular bloqueado, la recomendación es B.

## 6. Mapas

Componentes en `src/components/map/`:

- **Proveedor de tiles:** OpenStreetMap (`TILE_URL` en `mapCore.ts`). Su política de uso no es para tráfico masivo de producción: antes de escalar, cambiar a un proveedor con API key (p. ej. MapTiler o Stadia) solo cambiando esa constante.
- **Carga:** Leaflet se importa dinámicamente (`loadLeaflet()`), así que no rompe el SSR.
- **Pines:** `pinIcon(lib, variant)`. `destino` (azul, pin del cliente) y `repartidor` (naranja). Estilos en `map.css`.
- `LocationPicker`: pin opcional en el checkout (click, arrastre, "Usar mi ubicación"). Sale en el pedido como `lat`/`lng`.
- `LiveMap`: mapa de solo lectura que actualiza posiciones sin mover la vista. Solo reajusta el encuadre cuando cambia el conjunto de marcadores.
- Navegación externa: `mapsDirectionsUrl` (Google Maps) y `wazeUrl` en `src/lib/geo.ts`. No hay ruteo interno.
- Permisos: `vercel.json` debe mantener `geolocation=(self)` en `Permissions-Policy`; con `()` el GPS queda bloqueado.
