-- GPS del repartidor: una fila por cuenta (última posición conocida), no historial.
--
-- Solo el propio repartidor escribe su fila. Lee el admin (gm) y caja (recepcion).
-- El resto del staff (cocina, mesero) no ve la ubicación de los repartidores.
-- El cliente nunca lee esta tabla: consulta /api/pedidos/[codigo]/ubicacion, que
-- redondea la posición y solo la devuelve con el pedido en camino.

create table if not exists public.repartidor_ubicaciones (
  user_id uuid primary key references auth.users (id) on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  precision_m real check (precision_m is null or (precision_m >= 0 and precision_m <= 100000)),
  heading real check (heading is null or (heading >= 0 and heading < 360)),
  en_turno boolean not null default false,
  updated_at timestamptz not null default now()
);

-- El reloj lo pone el servidor: un cliente con la hora mal no puede hacer pasar una
-- posición vieja por reciente.
create or replace function public.repartidor_ubicaciones_touch()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists repartidor_ubicaciones_touch on public.repartidor_ubicaciones;
create trigger repartidor_ubicaciones_touch
  before insert or update on public.repartidor_ubicaciones
  for each row execute function public.repartidor_ubicaciones_touch();

alter table public.repartidor_ubicaciones enable row level security;

drop policy if exists "repartidor_ubicaciones_read" on public.repartidor_ubicaciones;
create policy "repartidor_ubicaciones_read" on public.repartidor_ubicaciones
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.staff_role() in ('gm', 'recepcion')
  );

drop policy if exists "repartidor_ubicaciones_own_insert" on public.repartidor_ubicaciones;
create policy "repartidor_ubicaciones_own_insert" on public.repartidor_ubicaciones
  for insert to authenticated
  with check (user_id = auth.uid() and public.staff_role() = 'repartidor');

drop policy if exists "repartidor_ubicaciones_own_update" on public.repartidor_ubicaciones;
create policy "repartidor_ubicaciones_own_update" on public.repartidor_ubicaciones
  for update to authenticated
  using (user_id = auth.uid() and public.staff_role() = 'repartidor')
  with check (user_id = auth.uid() and public.staff_role() = 'repartidor');

drop policy if exists "repartidor_ubicaciones_gm_delete" on public.repartidor_ubicaciones;
create policy "repartidor_ubicaciones_gm_delete" on public.repartidor_ubicaciones
  for delete to authenticated
  using (public.is_gm());

grant select, insert, update, delete on public.repartidor_ubicaciones to authenticated, service_role;

-- Limpieza: filas sin actualizar hace más de 1 día (repartidor que ya no está).
create or replace function public.purge_repartidor_ubicaciones()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  removed integer;
begin
  delete from public.repartidor_ubicaciones
  where updated_at < now() - interval '1 day';
  get diagnostics removed = row_count;
  return removed;
end;
$$;

revoke all on function public.purge_repartidor_ubicaciones() from public;

-- Programa la limpieza solo si pg_cron está habilitado en el proyecto.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $cron$
      select cron.schedule(
        'purge-repartidor-ubicaciones',
        '17 */6 * * *',
        'select public.purge_repartidor_ubicaciones()'
      )
    $cron$;
  end if;
end $$;

-- Realtime: el panel de reparto recibe cambios en vivo (RLS aplica igual).
alter table public.repartidor_ubicaciones replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'repartidor_ubicaciones'
  ) then
    alter publication supabase_realtime add table public.repartidor_ubicaciones;
  end if;
end $$;
