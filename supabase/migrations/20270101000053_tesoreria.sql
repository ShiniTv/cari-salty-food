-- Tesorería y conciliación bancaria/billeteras (Efectivo USD/Bs, Pago Móvil, Zelle, Binance USDT).
-- Migración aditiva y compatible.

create table if not exists public.tesoreria_cuentas (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (char_length(trim(nombre)) between 2 and 100),
  tipo text not null check (tipo in ('efectivo', 'banco', 'pago_movil', 'zelle', 'binance', 'otro')),
  moneda text not null check (moneda in ('USD', 'VES', 'USDT')),
  saldo_inicial numeric(14, 2) not null default 0,
  titular text,
  numero_cuenta text,
  activa boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.tesoreria_movimientos (
  id uuid primary key default gen_random_uuid(),
  cuenta_id uuid not null references public.tesoreria_cuentas (id) on delete restrict,
  cuenta_destino_id uuid references public.tesoreria_cuentas (id) on delete restrict,
  fecha date not null,
  tipo text not null check (tipo in ('ingreso', 'egreso', 'transferencia', 'comision', 'ajuste')),
  monto numeric(14, 2) not null check (monto > 0),
  tasa numeric(14, 4) check (tasa is null or tasa > 0),
  referencia text,
  concepto text not null check (char_length(trim(concepto)) between 2 and 200),
  conciliado boolean not null default false,
  conciliado_at timestamptz,
  usuario_id uuid,
  created_at timestamptz not null default now()
);

create index if not exists idx_tesoreria_movimientos_cuenta_fecha
  on public.tesoreria_movimientos (cuenta_id, fecha desc);

alter table public.tesoreria_cuentas enable row level security;
alter table public.tesoreria_movimientos enable row level security;

drop policy if exists tesoreria_cuentas_gm_all on public.tesoreria_cuentas;
create policy tesoreria_cuentas_gm_all on public.tesoreria_cuentas
  for all to authenticated
  using ((select public.is_gm()))
  with check ((select public.is_gm()));

drop policy if exists tesoreria_movimientos_gm_all on public.tesoreria_movimientos;
create policy tesoreria_movimientos_gm_all on public.tesoreria_movimientos
  for all to authenticated
  using ((select public.is_gm()))
  with check ((select public.is_gm()));

drop policy if exists mfa_admin_insert on public.tesoreria_cuentas;
create policy mfa_admin_insert on public.tesoreria_cuentas as restrictive
  for insert to authenticated
  with check (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ));

drop policy if exists mfa_admin_update on public.tesoreria_cuentas;
create policy mfa_admin_update on public.tesoreria_cuentas as restrictive
  for update to authenticated
  using (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ))
  with check (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ));

drop policy if exists mfa_admin_delete on public.tesoreria_cuentas;
create policy mfa_admin_delete on public.tesoreria_cuentas as restrictive
  for delete to authenticated
  using (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ));

drop policy if exists mfa_admin_insert on public.tesoreria_movimientos;
create policy mfa_admin_insert on public.tesoreria_movimientos as restrictive
  for insert to authenticated
  with check (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ));

drop policy if exists mfa_admin_update on public.tesoreria_movimientos;
create policy mfa_admin_update on public.tesoreria_movimientos as restrictive
  for update to authenticated
  using (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ))
  with check (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ));

drop policy if exists mfa_admin_delete on public.tesoreria_movimientos;
create policy mfa_admin_delete on public.tesoreria_movimientos as restrictive
  for delete to authenticated
  using (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ));

drop trigger if exists ops_auditoria on public.tesoreria_cuentas;
create trigger ops_auditoria after insert or update or delete on public.tesoreria_cuentas
for each row execute function public.ops_auditar(
  '["nombre","tipo","moneda","saldo_inicial","activa"]'
);

drop trigger if exists ops_auditoria on public.tesoreria_movimientos;
create trigger ops_auditoria after insert or update or delete on public.tesoreria_movimientos
for each row execute function public.ops_auditar(
  '["cuenta_id","cuenta_destino_id","fecha","tipo","monto","tasa","referencia","conciliado"]'
);
