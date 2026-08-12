-- Cari Salty Food schema
create extension if not exists "pgcrypto";

create table if not exists public.categorias (
  id text primary key,
  nombre text not null,
  orden int not null default 0,
  highlight boolean default false
);

create table if not exists public.items (
  id text primary key,
  categoria text not null references public.categorias (id) on delete cascade,
  titulo text not null,
  descripcion text,
  imagen_url text,
  precio numeric(10, 2) not null,
  disponible boolean not null default true,
  orden int not null default 0,
  destacado boolean not null default false,
  nuevo boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.pedidos (
  id uuid primary key default gen_random_uuid(),
  items_json jsonb not null,
  total_estimado numeric(10, 2) not null,
  nombre_cliente text,
  telefono text,
  notas text,
  estado text not null default 'nuevo' check (estado in ('nuevo', 'confirmado', 'entregado', 'cancelado')),
  created_at timestamptz not null default now()
);

create table if not exists public.site_content (
  id uuid primary key default gen_random_uuid(),
  section_key text not null,
  field_key text not null,
  value_text text,
  value_image_url text,
  updated_at timestamptz not null default now(),
  unique (section_key, field_key)
);

alter table public.categorias enable row level security;
alter table public.items enable row level security;
alter table public.pedidos enable row level security;
alter table public.site_content enable row level security;

-- Public read for catalog & content
drop policy if exists "categorias_public_read" on public.categorias;
create policy "categorias_public_read" on public.categorias for select using (true);
drop policy if exists "items_public_read" on public.items;
create policy "items_public_read" on public.items for select using (true);
drop policy if exists "site_content_public_read" on public.site_content;
create policy "site_content_public_read" on public.site_content for select using (true);

-- Authenticated admin write (reemplazadas por políticas GM en 0002)
drop policy if exists "categorias_admin_all" on public.categorias;
create policy "categorias_admin_all" on public.categorias for all to authenticated using (true) with check (true);
drop policy if exists "items_admin_all" on public.items;
create policy "items_admin_all" on public.items for all to authenticated using (true) with check (true);
drop policy if exists "site_content_admin_all" on public.site_content;
create policy "site_content_admin_all" on public.site_content for all to authenticated using (true) with check (true);
drop policy if exists "pedidos_admin_all" on public.pedidos;
create policy "pedidos_admin_all" on public.pedidos for all to authenticated using (true) with check (true);

-- Allow anon insert on pedidos (from website checkout)
drop policy if exists "pedidos_anon_insert" on public.pedidos;
create policy "pedidos_anon_insert" on public.pedidos for insert to anon with check (true);

-- Seed categorías
insert into public.categorias (id, nombre, orden, highlight) values
  ('burgers', 'CariBurgers', 1, false),
  ('extras', 'Extras', 2, true),
  ('raciones', 'Raciones', 3, false),
  ('salchipapas', 'Salchipapas', 4, false),
  ('hotdogs', 'Hot Dogs', 5, false),
  ('especial', 'Especial crunchy', 6, true),
  ('bebidas', 'Bebidas', 7, false)
on conflict (id) do update set nombre = excluded.nombre, orden = excluded.orden, highlight = excluded.highlight;

-- Seed site content
insert into public.site_content (section_key, field_key, value_text) values
  ('contacto', 'horarios', 'Consulta horarios por WhatsApp o Instagram'),
  ('contacto', 'zonas_delivery', 'Consultar por WhatsApp al pedir'),
  ('home', 'tagline', 'Creadores de las burgers #1 de la ciudad'),
  ('home', 'slogan', 'Aquí serás un poco FELIZ')
on conflict (section_key, field_key) do nothing;
