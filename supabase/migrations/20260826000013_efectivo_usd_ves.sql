-- Split cash into USD vs bolívares so the POS can record which drawer took the money.
-- Keep legacy `efectivo` so existing paid rows still satisfy the check.

alter table public.pedidos drop constraint if exists pedidos_metodo_pago_check;
alter table public.pedidos
  add constraint pedidos_metodo_pago_check check (
    metodo_pago is null
    or metodo_pago in (
      'efectivo',
      'efectivo_usd',
      'efectivo_ves',
      'pago_movil',
      'transferencia',
      'tarjeta',
      'otro'
    )
  );
