-- Hybrid order desk: codigo, tipo/direccion, richer estados, payment proof fields
-- Keeps WhatsApp as notification channel; system is source of truth.

-- Drop old estado check and expand
alter table public.pedidos drop constraint if exists pedidos_estado_check;

alter table public.pedidos
  add column if not exists codigo text,
  add column if not exists tipo text check (tipo is null or tipo in ('delivery', 'pickup')),
  add column if not exists direccion text,
  add column if not exists comprobante_url text,
  add column if not exists comprobante_at timestamptz,
  add column if not exists pago_referencia text,
  add column if not exists motivo text;

-- Backfill codigo for existing rows
update public.pedidos
set codigo = 'CARI-' || upper(substr(replace(id::text, '-', ''), 1, 4))
where codigo is null;

alter table public.pedidos alter column codigo set not null;

create unique index if not exists pedidos_codigo_uidx on public.pedidos (codigo);

alter table public.pedidos
  add constraint pedidos_estado_check check (
    estado in (
      'nuevo',
      'disponible',
      'no_disponible',
      'esperando_pago',
      'pago_en_revision',
      'pagado',
      'en_preparacion',
      'listo',
      'entregado',
      'cancelado',
      -- legacy during transition
      'confirmado'
    )
  );

-- Map legacy confirmado → disponible for new ops language
update public.pedidos set estado = 'disponible' where estado = 'confirmado';

-- Payment instructions (editable from GM contenido or seed)
insert into public.site_content (section_key, field_key, value_text) values
  ('pago', 'titular', 'Cari Salty Food'),
  ('pago', 'pago_movil', '0426-0478368'),
  ('pago', 'banco', 'Consultar por el panel / WhatsApp'),
  ('pago', 'instrucciones', 'Realizá el pago por Pago Móvil o transferencia y subí el comprobante en tu enlace de pedido.')
on conflict (section_key, field_key) do nothing;

-- Storage for payment proofs
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'payment-proofs',
  'payment-proofs',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- GM can read proofs via signed URLs / service role; no public anon read
drop policy if exists "payment_proofs_gm_read" on storage.objects;
create policy "payment_proofs_gm_read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'payment-proofs'
    and public.is_gm()
  );
