# Edge Function `create-pedido` — DEPRECATED

Esta edge function de Supabase es **legacy** y **no está desplegada ni se usa**.

## Por qué ya no se usa

La ingesta de pedidos vive en Astro: **`POST /api/pedidos`** con `@astrojs/vercel`.

Motivos del reemplazo:

- La edge function dependía de JWT del cliente para autorizar (RLS), lo que complicaba el
  checkout anónimo y el flujo de degradación.
- El endpoint Astro corre con **service role** y hace el recálculo de precios server-side,
  validación `zod`, generación de código único y rate limit — todo en una sola función.
- Elimina una pieza extra del stack (un edge runtime más que mantener y desplegar).

## Documentación viva

El flujo actual está documentado en [`docs/ORDERS.md`](../../../docs/ORDERS.md).
