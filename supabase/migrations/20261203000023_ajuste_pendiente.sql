-- Phase 1: per-item availability adjustment while waiting on the customer.
-- Adds estado `ajuste_pendiente` and jsonb payload `ajuste_json`.

alter table public.pedidos drop constraint if exists pedidos_estado_check;

alter table public.pedidos
  add constraint pedidos_estado_check check (
    estado in (
      'nuevo',
      'disponible',
      'no_disponible',
      'ajuste_pendiente',
      'esperando_pago',
      'pago_en_revision',
      'pagado',
      'en_preparacion',
      'listo',
      'en_camino',
      'entregado',
      'cancelado',
      -- legacy during transition
      'confirmado'
    )
  );

alter table public.pedidos
  add column if not exists ajuste_json jsonb;

comment on column public.pedidos.ajuste_json is
  'When estado=ajuste_pendiente: { lineas:[{index,id,titulo,motivo}], sugerencias?:{ "<index>":[itemId...] }, asked_at }';
