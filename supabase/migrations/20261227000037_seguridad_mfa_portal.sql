-- Fase 1: MFA obligatorio para administradores y tokens largos del portal.
-- Los tokens viven en una tabla separada para no aparecer en select * ni en Realtime.

begin;
set local lock_timeout = '10s';

create or replace function public.is_gm()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
    and exists (
      select 1 from public.profiles p
      where p.user_id = auth.uid() and p.role = 'gm'
    );
$$;

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.user_id = auth.uid()
      and (
        p.role in ('recepcion', 'cocina', 'mesero')
        or (p.role = 'gm' and coalesce(auth.jwt() ->> 'aal', '') = 'aal2')
      )
  );
$$;

create or replace function public.staff_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select case
        when p.role = 'gm' and coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then 'viewer'
        else p.role
      end
      from public.profiles p
      where p.user_id = auth.uid()
    ),
    'viewer'
  );
$$;

create or replace function public.es_propietario_organizacion(p_organizacion_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
    and exists (
      select 1
      from public.membresias m
      join public.organizaciones o on o.id = m.organizacion_id
      where m.organizacion_id = p_organizacion_id
        and m.user_id = auth.uid()
        and m.activa
        and o.activa
        and m.rol = 'propietario'
    );
$$;

create or replace function public.puede_ver_sucursal(p_organizacion_id uuid, p_sucursal_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.membresias m
    join public.organizaciones o on o.id = m.organizacion_id
    where m.organizacion_id = p_organizacion_id
      and m.user_id = auth.uid()
      and m.activa
      and o.activa
      and (
        (m.rol = 'propietario' and coalesce(auth.jwt() ->> 'aal', '') = 'aal2')
        or (m.rol not in ('propietario', 'viewer') and m.sucursal_id = p_sucursal_id)
      )
  );
$$;

create or replace function public.puede_ver_organizacion(p_organizacion_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.membresias m
    join public.organizaciones o on o.id = m.organizacion_id
    where m.organizacion_id = p_organizacion_id
      and m.user_id = auth.uid()
      and m.activa
      and o.activa
      and m.rol <> 'viewer'
      and (m.rol <> 'propietario' or coalesce(auth.jwt() ->> 'aal', '') = 'aal2')
  );
$$;

-- Defensa adicional: ninguna escritura directa de un administrador sin segundo factor.
create or replace function public.admin_mfa_pendiente()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal', '') <> 'aal2'
    and (
      exists (
        select 1 from public.profiles p
        where p.user_id = auth.uid() and p.role = 'gm'
      )
      or exists (
        select 1 from public.membresias m
        where m.user_id = auth.uid() and m.activa and m.rol = 'propietario'
      )
    );
$$;

revoke all on function public.is_gm() from public;
grant execute on function public.is_gm() to anon, authenticated, service_role;
revoke all on function public.is_staff() from public, anon;
grant execute on function public.is_staff() to authenticated, service_role;
revoke all on function public.staff_role() from public, anon;
grant execute on function public.staff_role() to authenticated, service_role;
revoke all on function public.es_propietario_organizacion(uuid) from public, anon, authenticated;
revoke all on function public.puede_ver_sucursal(uuid, uuid) from public, anon, authenticated;
revoke all on function public.puede_ver_organizacion(uuid) from public, anon, authenticated;
revoke all on function public.admin_mfa_pendiente() from public, anon, authenticated;
grant execute on function public.es_propietario_organizacion(uuid) to authenticated, service_role;
grant execute on function public.puede_ver_sucursal(uuid, uuid) to authenticated, service_role;
grant execute on function public.puede_ver_organizacion(uuid) to authenticated, service_role;
grant execute on function public.admin_mfa_pendiente() to authenticated, service_role;

do $$
declare
  t record;
begin
  for t in
    select n.nspname, c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r', 'p')
      and c.relrowsecurity
      and (n.nspname = 'public' or (n.nspname = 'storage' and c.relname = 'objects'))
  loop
    execute format(
      'create policy mfa_admin_insert on %I.%I as restrictive for insert to authenticated with check (not (select public.admin_mfa_pendiente()))',
      t.nspname, t.relname
    );
    execute format(
      'create policy mfa_admin_update on %I.%I as restrictive for update to authenticated using (not (select public.admin_mfa_pendiente())) with check (not (select public.admin_mfa_pendiente()))',
      t.nspname, t.relname
    );
    execute format(
      'create policy mfa_admin_delete on %I.%I as restrictive for delete to authenticated using (not (select public.admin_mfa_pendiente()))',
      t.nspname, t.relname
    );
  end loop;
end;
$$;

-- Estas funciones solo se invocan desde otras funciones SECURITY DEFINER.
revoke all on function public.reponer_stock_borrado(jsonb, uuid) from public, anon, authenticated;
grant execute on function public.reponer_stock_borrado(jsonb, uuid) to service_role;
revoke all on function public.sync_item_disponible(text) from public, anon, authenticated;
grant execute on function public.sync_item_disponible(text) to service_role;

-- ---------------------------------------------------------------------------
-- Tokens del portal: 256 bits aleatorios.
-- ---------------------------------------------------------------------------
lock table public.pedidos in share row exclusive mode;

create or replace function public.pedido_portal_generar_token()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_schema text;
  v_bytes bytea;
begin
  select n.nspname into v_schema
  from pg_catalog.pg_extension e
  join pg_catalog.pg_namespace n on n.oid = e.extnamespace
  where e.extname = 'pgcrypto';

  if v_schema is null then
    raise exception 'pgcrypto es necesario para generar tokens del portal';
  end if;

  execute format('select %I.gen_random_bytes(32)', v_schema) into v_bytes;
  return 'pt_' || encode(v_bytes, 'hex');
end;
$$;

create table public.pedido_portal_tokens (
  organizacion_id uuid not null default '00000000-0000-4000-8000-000000000001'
    references public.organizaciones(id),
  sucursal_id uuid not null default '00000000-0000-4000-8000-000000000002',
  pedido_id uuid primary key references public.pedidos(id) on delete cascade,
  token text not null unique default public.pedido_portal_generar_token()
    check (token ~ '^pt_[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  foreign key (organizacion_id, sucursal_id)
    references public.sucursales (organizacion_id, id)
);

alter table public.pedido_portal_tokens enable row level security;
revoke all on public.pedido_portal_tokens from public, anon, authenticated;
grant select, insert, update, delete on public.pedido_portal_tokens to service_role;

comment on table public.pedido_portal_tokens is
  'Credenciales del portal del cliente. Solo service_role; se conservan para que el personal pueda reenviar el enlace.';

create or replace function public.pedidos_crear_portal_token()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.pedido_portal_tokens (pedido_id)
  values (new.id)
  on conflict (pedido_id) do nothing;
  return new;
end;
$$;

create trigger pedidos_crear_portal_token
  after insert on public.pedidos
  for each row execute function public.pedidos_crear_portal_token();

insert into public.pedido_portal_tokens (pedido_id)
select p.id from public.pedidos p
on conflict (pedido_id) do nothing;

revoke all on function public.pedido_portal_generar_token() from public, anon, authenticated;
revoke all on function public.pedidos_crear_portal_token() from public, anon, authenticated;
grant execute on function public.pedido_portal_generar_token() to service_role;
grant execute on function public.pedidos_crear_portal_token() to service_role;

commit;
