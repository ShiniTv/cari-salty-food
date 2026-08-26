# Pedidos — Cari Salty Food

Flujo híbrido: **el sistema es la fuente de verdad**; WhatsApp es el canal de aviso/contacto.
Implementación: `src/lib/orders.ts`, `src/lib/whatsapp.ts`, `src/pages/api/pedidos*`, `src/components/pedido/PedidoPortal.tsx`.

## 1. Estados del pedido

| Estado | Etiqueta (cliente) | Descripción |
|---|---|---|
| `nuevo` | Nuevo — esperando local | Acaba de crearse |
| `disponible` | Disponible | El local lo confirma |
| `no_disponible` | No disponible | El local rechaza/marca no disponible |
| `esperando_pago` | Esperando tu pago | Se muestra la info de pago y el portal habilita comprobante |
| `pago_en_revision` | Comprobante en revisión | Cliente subió el comprobante |
| `pagado` | Pago confirmado | |
| `en_preparacion` | En preparación | |
| `listo` | Listo | |
| `entregado` | Entregado | |
| `cancelado` | Cancelado | |

`PEDIDO_ESTADOS` + `ESTADO_LABELS` viven en `src/lib/orders.ts`. El check de estados está en la migración `0003`.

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
  "tipo": "delivery" | "pickup",
  "direccion": "…"                   // requerida si tipo === "delivery"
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

Devuelve `pedido` (estado, etiqueta, total, datos, `items_json`, si tiene comprobante, `motivo`)
y `pago` (titular, pago móvil, banco, instrucciones) cuando el estado es `esperando_pago`/`pago_en_revision`/`pagado`.
Errores: `400` código inválido · `404` no encontrado · `503` sin service.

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
