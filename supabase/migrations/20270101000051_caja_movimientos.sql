-- POS Pro v2: movimientos de caja chica (ingresos, egresos y retiros/sangrías) por turno.
-- Migración aditiva y compatible con la versión anterior.

create table if not exists public.caja_movimientos (
  id uuid primary key default gen_random_uuid(),
  turno_id uuid not null references public.caja_turnos (id) on delete cascade,
  tipo text not null check (tipo in ('ingreso', 'egreso', 'retiro')),
  moneda text not null check (moneda in ('USD', 'VES')),
  monto numeric(14, 2) not null check (monto > 0),
  concepto text not null check (char_length(trim(concepto)) between 2 and 160),
  usuario_id uuid,
  usuario_nombre text,
  created_at timestamptz not null default now()
);

create index if not exists idx_caja_movimientos_turno on public.caja_movimientos (turno_id, created_at desc);

alter table public.caja_movimientos enable row level security;

drop policy if exists caja_movimientos_staff_read on public.caja_movimientos;
create policy caja_movimientos_staff_read on public.caja_movimientos
  for select to authenticated
  using ((select public.is_gm()) or (select public.staff_role()) = 'recepcion');

drop policy if exists caja_movimientos_staff_insert on public.caja_movimientos;
create policy caja_movimientos_staff_insert on public.caja_movimientos
  for insert to authenticated
  with check ((select public.is_gm()) or (select public.staff_role()) = 'recepcion');

drop policy if exists mfa_admin_insert on public.caja_movimientos;
create policy mfa_admin_insert on public.caja_movimientos as restrictive
  for insert to authenticated
  with check (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ));

drop policy if exists mfa_admin_update on public.caja_movimientos;
create policy mfa_admin_update on public.caja_movimientos as restrictive
  for update to authenticated
  using (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ))
  with check (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ));

drop policy if exists mfa_admin_delete on public.caja_movimientos;
create policy mfa_admin_delete on public.caja_movimientos as restrictive
  for delete to authenticated
  using (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ));

drop trigger if exists ops_auditoria on public.caja_movimientos;
create trigger ops_auditoria after insert or update or delete on public.caja_movimientos
for each row execute function public.ops_auditar(
  '["turno_id","tipo","moneda","monto","concepto","usuario_id"]'
);
