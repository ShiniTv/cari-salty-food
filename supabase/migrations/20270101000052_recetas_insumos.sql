-- Fase 3: base de insumos y recetas/escandallos para cálculo de Food Cost y margen bruto.
-- Migración aditiva y compatible.

create table if not exists public.insumos (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (char_length(trim(nombre)) between 2 and 120),
  unidad text not null check (unidad in ('g', 'kg', 'ml', 'l', 'unidad')),
  costo_unitario_usd numeric(14, 4) not null default 0 check (costo_unitario_usd >= 0),
  stock_actual numeric(14, 3) not null default 0,
  stock_minimo numeric(14, 3) not null default 0 check (stock_minimo >= 0),
  activo boolean not null default true,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists public.receta_items (
  id uuid primary key default gen_random_uuid(),
  item_id text not null references public.items (id) on delete cascade,
  insumo_id uuid not null references public.insumos (id) on delete restrict,
  cantidad numeric(14, 4) not null check (cantidad > 0),
  created_at timestamptz not null default now(),
  unique (item_id, insumo_id)
);

create index if not exists idx_receta_items_item on public.receta_items (item_id);
create index if not exists idx_receta_items_insumo on public.receta_items (insumo_id);

alter table public.insumos enable row level security;
alter table public.receta_items enable row level security;

drop policy if exists insumos_gm_all on public.insumos;
create policy insumos_gm_all on public.insumos
  for all to authenticated
  using ((select public.is_gm()))
  with check ((select public.is_gm()));

drop policy if exists receta_items_gm_all on public.receta_items;
create policy receta_items_gm_all on public.receta_items
  for all to authenticated
  using ((select public.is_gm()))
  with check ((select public.is_gm()));

drop policy if exists mfa_admin_insert on public.insumos;
create policy mfa_admin_insert on public.insumos as restrictive
  for insert to authenticated
  with check (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ));

drop policy if exists mfa_admin_update on public.insumos;
create policy mfa_admin_update on public.insumos as restrictive
  for update to authenticated
  using (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ))
  with check (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ));

drop policy if exists mfa_admin_delete on public.insumos;
create policy mfa_admin_delete on public.insumos as restrictive
  for delete to authenticated
  using (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ));

drop policy if exists mfa_admin_insert on public.receta_items;
create policy mfa_admin_insert on public.receta_items as restrictive
  for insert to authenticated
  with check (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ));

drop policy if exists mfa_admin_update on public.receta_items;
create policy mfa_admin_update on public.receta_items as restrictive
  for update to authenticated
  using (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ))
  with check (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ));

drop policy if exists mfa_admin_delete on public.receta_items;
create policy mfa_admin_delete on public.receta_items as restrictive
  for delete to authenticated
  using (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ));

drop trigger if exists ops_auditoria on public.insumos;
create trigger ops_auditoria after insert or update or delete on public.insumos
for each row execute function public.ops_auditar(
  '["nombre","unidad","costo_unitario_usd","stock_actual","stock_minimo","activo"]'
);

drop trigger if exists ops_auditoria on public.receta_items;
create trigger ops_auditoria after insert or update or delete on public.receta_items
for each row execute function public.ops_auditar(
  '["item_id","insumo_id","cantidad"]'
);
