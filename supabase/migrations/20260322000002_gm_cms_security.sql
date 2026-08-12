-- Harden RLS + GM profiles + media + promotions + storage
-- Replaces blanket authenticated policies with role-gated GM access

-- ---------------------------------------------------------------------------
-- Profiles (GM role)
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null default 'viewer' check (role in ('gm', 'viewer')),
  display_name text,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create or replace function public.is_gm()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.user_id = auth.uid() and p.role = 'gm'
  )
  or coalesce((auth.jwt() -> 'app_metadata' ->> 'role'), '') = 'gm';
$$;

revoke all on function public.is_gm() from public;
grant execute on function public.is_gm() to authenticated, anon;

drop policy if exists "profiles_self_read" on public.profiles;
create policy "profiles_self_read" on public.profiles
  for select to authenticated
  using (user_id = auth.uid() or public.is_gm());

drop policy if exists "profiles_gm_write" on public.profiles;
create policy "profiles_gm_write" on public.profiles
  for all to authenticated
  using (public.is_gm())
  with check (public.is_gm());

-- ---------------------------------------------------------------------------
-- Drop insecure policies
-- ---------------------------------------------------------------------------
drop policy if exists "categorias_admin_all" on public.categorias;
drop policy if exists "items_admin_all" on public.items;
drop policy if exists "site_content_admin_all" on public.site_content;
drop policy if exists "pedidos_admin_all" on public.pedidos;
drop policy if exists "pedidos_anon_insert" on public.pedidos;

-- GM-only writes
drop policy if exists "categorias_gm_write" on public.categorias;
create policy "categorias_gm_write" on public.categorias
  for all to authenticated using (public.is_gm()) with check (public.is_gm());

drop policy if exists "items_gm_write" on public.items;
create policy "items_gm_write" on public.items
  for all to authenticated using (public.is_gm()) with check (public.is_gm());

drop policy if exists "site_content_gm_write" on public.site_content;
create policy "site_content_gm_write" on public.site_content
  for all to authenticated using (public.is_gm()) with check (public.is_gm());

drop policy if exists "pedidos_gm_read" on public.pedidos;
create policy "pedidos_gm_read" on public.pedidos
  for select to authenticated using (public.is_gm());

drop policy if exists "pedidos_gm_update" on public.pedidos;
create policy "pedidos_gm_update" on public.pedidos
  for update to authenticated using (public.is_gm()) with check (public.is_gm());

-- Inserts solo vía service role (API server). Sin policy anon insert.

-- ---------------------------------------------------------------------------
-- Extend items
-- ---------------------------------------------------------------------------
alter table public.items
  add column if not exists slug text,
  add column if not exists alt_text text,
  add column if not exists media_id uuid;

-- ---------------------------------------------------------------------------
-- Media assets
-- ---------------------------------------------------------------------------
create table if not exists public.media_assets (
  id uuid primary key default gen_random_uuid(),
  path text not null,
  public_url text not null,
  kind text not null check (kind in ('image', 'video')),
  alt text,
  width int,
  height int,
  bytes int,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);

alter table public.media_assets enable row level security;

drop policy if exists "media_public_read" on public.media_assets;
create policy "media_public_read" on public.media_assets for select using (true);
drop policy if exists "media_gm_write" on public.media_assets;
create policy "media_gm_write" on public.media_assets
  for all to authenticated using (public.is_gm()) with check (public.is_gm());

do $$ begin
  if not exists (
    select 1 from pg_constraint where conname = 'items_media_id_fkey'
  ) then
    alter table public.items
      add constraint items_media_id_fkey
      foreign key (media_id) references public.media_assets (id) on delete set null;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Promotions
-- ---------------------------------------------------------------------------
create table if not exists public.promotions (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  copy text,
  imagen_url text,
  media_id uuid references public.media_assets (id) on delete set null,
  descuento_pct numeric(5, 2),
  banner boolean not null default true,
  activo boolean not null default false,
  starts_at timestamptz,
  ends_at timestamptz,
  orden int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.promotions enable row level security;

drop policy if exists "promotions_public_read" on public.promotions;
create policy "promotions_public_read" on public.promotions
  for select using (
    activo = true
    and (starts_at is null or starts_at <= now())
    and (ends_at is null or ends_at >= now())
  );

drop policy if exists "promotions_gm_read_all" on public.promotions;
create policy "promotions_gm_read_all" on public.promotions
  for select to authenticated using (public.is_gm());

drop policy if exists "promotions_gm_write" on public.promotions;
create policy "promotions_gm_write" on public.promotions
  for all to authenticated using (public.is_gm()) with check (public.is_gm());

-- ---------------------------------------------------------------------------
-- Storage bucket menu-media
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'menu-media',
  'menu-media',
  true,
  52428800,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'video/mp4', 'video/webm']
)
on conflict (id) do update set public = true;

drop policy if exists "menu_media_public_read" on storage.objects;
drop policy if exists "menu_media_gm_insert" on storage.objects;
drop policy if exists "menu_media_gm_update" on storage.objects;
drop policy if exists "menu_media_gm_delete" on storage.objects;

create policy "menu_media_public_read" on storage.objects
  for select using (bucket_id = 'menu-media');

create policy "menu_media_gm_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'menu-media' and public.is_gm());

create policy "menu_media_gm_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'menu-media' and public.is_gm())
  with check (bucket_id = 'menu-media' and public.is_gm());

create policy "menu_media_gm_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'menu-media' and public.is_gm());

-- ---------------------------------------------------------------------------
-- Auto profile on signup (viewer by default — GM must be promoted manually)
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (user_id, role, display_name)
  values (
    new.id,
    coalesce(new.raw_app_meta_data->>'role', 'viewer'),
    coalesce(new.raw_user_meta_data->>'full_name', new.email)
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
