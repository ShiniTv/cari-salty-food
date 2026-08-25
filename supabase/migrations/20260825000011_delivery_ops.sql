-- Phase 2: delivery zones, order fee columns, ops hours content

-- Delivery zones (GM-managed)
create table if not exists public.delivery_zonas (
  id text primary key,
  nombre text not null,
  costo_usd numeric(10, 2) not null default 0 check (costo_usd >= 0),
  activa boolean not null default true,
  orden integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.delivery_zonas enable row level security;

drop policy if exists "delivery_zonas_public_read" on public.delivery_zonas;
create policy "delivery_zonas_public_read" on public.delivery_zonas
  for select using (activa = true);

drop policy if exists "delivery_zonas_gm_all" on public.delivery_zonas;
create policy "delivery_zonas_gm_all" on public.delivery_zonas
  for all to authenticated
  using (public.is_gm())
  with check (public.is_gm());

insert into public.delivery_zonas (id, nombre, costo_usd, activa, orden) values
  ('centro', 'Centro / Casco', 1.50, true, 1),
  ('barrios', 'Barrios cercanos', 2.00, true, 2),
  ('afuera', 'Zonas alejadas', 3.00, true, 3)
on conflict (id) do nothing;

-- Order monetary breakdown
alter table public.pedidos
  add column if not exists subtotal numeric(10, 2),
  add column if not exists descuento numeric(10, 2) default 0,
  add column if not exists descuento_pct numeric(5, 2) default 0,
  add column if not exists costo_envio numeric(10, 2) default 0,
  add column if not exists zona_id text references public.delivery_zonas (id);

-- Ops hours (manual close + editable schedule)
insert into public.site_content (section_key, field_key, value_text) values
  ('ops', 'horario', 'Mo-Su 17:00-23:00'),
  ('ops', 'cerrado', '0')
on conflict (section_key, field_key) do nothing;
