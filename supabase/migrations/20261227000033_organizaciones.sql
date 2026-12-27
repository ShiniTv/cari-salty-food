-- Fase 0: modelo inicial de organizaciones, sucursales, cajas y membresías.
-- Migración aditiva: no agrega columnas a las tablas existentes (fase 3).
-- Durante la transición, public.profiles sigue siendo la fuente de verdad de los roles.

begin;

lock table public.profiles in share row exclusive mode;

create table public.organizaciones (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (char_length(btrim(nombre)) between 1 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 63),
  activa boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.sucursales (
  id uuid primary key default gen_random_uuid(),
  organizacion_id uuid not null references public.organizaciones (id) on delete restrict,
  nombre text not null check (char_length(btrim(nombre)) between 1 and 120),
  es_predeterminada boolean not null default false,
  direccion text,
  zona_horaria text not null default 'America/Caracas',
  horarios jsonb not null default '{}'::jsonb check (jsonb_typeof(horarios) = 'object'),
  activa boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sucursales_organizacion_id_id_key unique (organizacion_id, id)
);

create unique index sucursales_una_predeterminada
  on public.sucursales (organizacion_id)
  where es_predeterminada;

-- El lanzamiento admite una sola sucursal por organización.
-- Retirar este índice cuando se habiliten varias sucursales.
create unique index sucursales_una_por_organizacion_lanzamiento
  on public.sucursales (organizacion_id);

create table public.cajas (
  id uuid primary key default gen_random_uuid(),
  organizacion_id uuid not null references public.organizaciones (id) on delete restrict,
  sucursal_id uuid not null,
  nombre text not null check (char_length(btrim(nombre)) between 1 and 120),
  es_predeterminada boolean not null default false,
  activa boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cajas_sucursal_misma_organizacion
    foreign key (organizacion_id, sucursal_id)
    references public.sucursales (organizacion_id, id) on delete restrict,
  constraint cajas_organizacion_sucursal_id_key unique (organizacion_id, sucursal_id, id)
);

create index cajas_organizacion_sucursal_idx on public.cajas (organizacion_id, sucursal_id);
create unique index cajas_una_predeterminada
  on public.cajas (organizacion_id, sucursal_id)
  where es_predeterminada;

create table public.membresias (
  id uuid primary key default gen_random_uuid(),
  organizacion_id uuid not null references public.organizaciones (id) on delete restrict,
  sucursal_id uuid,
  user_id uuid not null references auth.users (id) on delete cascade,
  rol text not null check (rol in ('propietario', 'recepcion', 'cocina', 'mesero', 'repartidor', 'viewer')),
  activa boolean not null default true,
  -- true: copia transitoria de public.profiles en CARI.
  sincronizada_perfil boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint membresias_sucursal_misma_organizacion
    foreign key (organizacion_id, sucursal_id)
    references public.sucursales (organizacion_id, id) on delete restrict,
  constraint membresias_alcance_rol check (
    (rol = 'propietario' and sucursal_id is null)
    or (rol <> 'propietario' and sucursal_id is not null)
  ),
  constraint membresias_sincronizacion_cari check (
    not sincronizada_perfil
    or organizacion_id = '00000000-0000-4000-8000-000000000001'::uuid
  )
);

create unique index membresias_un_propietario_por_usuario
  on public.membresias (organizacion_id, user_id)
  where sucursal_id is null;
create unique index membresias_un_rol_por_sucursal
  on public.membresias (organizacion_id, sucursal_id, user_id)
  where sucursal_id is not null;
create unique index membresias_una_sincronizada_por_usuario
  on public.membresias (user_id)
  where sincronizada_perfil;
create index membresias_user_id_idx on public.membresias (user_id);

comment on table public.organizaciones is
  'Negocio. Comparte catálogo base, clientes y cupones entre sus sucursales.';
comment on table public.sucursales is
  'Local. Agrupa pedidos, mesas, existencias, horarios y zonas de entrega.';
comment on table public.cajas is
  'Caja de una sucursal. Admite un solo turno abierto; en la transición lo garantiza idx_caja_turnos_unico_abierto.';
comment on table public.membresias is
  'Propietario: toda la organización (sucursal_id nulo). Empleado: un rol por sucursal. viewer no concede acceso.';

-- Impide mover registros entre organizaciones o cambiar sus identificadores.
create or replace function public.organizaciones_proteger_identidad()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id then
    raise exception 'El identificador no se puede cambiar' using errcode = '23514';
  end if;
  if tg_table_name <> 'organizaciones' then
    if new.organizacion_id is distinct from old.organizacion_id then
      raise exception 'La organización de un registro no se puede cambiar' using errcode = '23514';
    end if;
  end if;
  if tg_table_name = 'cajas' then
    if new.sucursal_id is distinct from old.sucursal_id then
      raise exception 'La sucursal de una caja no se puede cambiar' using errcode = '23514';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger organizaciones_proteger_identidad before update on public.organizaciones
  for each row execute function public.organizaciones_proteger_identidad();
create trigger sucursales_proteger_identidad before update on public.sucursales
  for each row execute function public.organizaciones_proteger_identidad();
create trigger cajas_proteger_identidad before update on public.cajas
  for each row execute function public.organizaciones_proteger_identidad();
create trigger membresias_proteger_identidad before update on public.membresias
  for each row execute function public.organizaciones_proteger_identidad();

-- Toda organización nueva recibe una sucursal y una caja predeterminadas.
create or replace function public.organizaciones_crear_predeterminados()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sucursal uuid;
begin
  v_sucursal := case
    when new.id = '00000000-0000-4000-8000-000000000001'::uuid
      then '00000000-0000-4000-8000-000000000002'::uuid
    else gen_random_uuid()
  end;

  insert into public.sucursales (id, organizacion_id, nombre, es_predeterminada)
  values (v_sucursal, new.id, 'Sucursal principal', true);

  insert into public.cajas (id, organizacion_id, sucursal_id, nombre, es_predeterminada)
  values (
    case
      when new.id = '00000000-0000-4000-8000-000000000001'::uuid
        then '00000000-0000-4000-8000-000000000003'::uuid
      else gen_random_uuid()
    end,
    new.id, v_sucursal, 'Caja principal', true
  );
  return new;
end;
$$;

create trigger organizaciones_crear_predeterminados
  after insert on public.organizaciones
  for each row execute function public.organizaciones_crear_predeterminados();

-- Verifica al final de la transacción que cada organización conserve su sucursal predeterminada.
create or replace function public.organizaciones_verificar_predeterminada()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  if tg_table_name = 'organizaciones' then
    v_org := new.id;
  elsif tg_op = 'DELETE' then
    v_org := old.organizacion_id;
  else
    v_org := new.organizacion_id;
  end if;

  if exists (select 1 from public.organizaciones o where o.id = v_org)
     and not exists (
       select 1 from public.sucursales s
       where s.organizacion_id = v_org and s.es_predeterminada
     ) then
    raise exception 'La organización necesita una sucursal predeterminada'
      using errcode = '23514', constraint = 'organizaciones_sucursal_predeterminada_requerida';
  end if;
  return null;
end;
$$;

create constraint trigger organizaciones_requieren_sucursal
  after insert on public.organizaciones
  deferrable initially deferred
  for each row execute function public.organizaciones_verificar_predeterminada();

create constraint trigger sucursales_conservan_predeterminada
  after update or delete on public.sucursales
  deferrable initially deferred
  for each row execute function public.organizaciones_verificar_predeterminada();

insert into public.organizaciones (id, nombre, slug)
values ('00000000-0000-4000-8000-000000000001', 'Cari Salty Food', 'cari');

-- Sincronización transitoria: solo afecta las membresías derivadas de profiles en CARI.
create or replace function public.membresias_sincronizar_perfil()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org constant uuid := '00000000-0000-4000-8000-000000000001';
  v_sucursal uuid;
  v_rol text;
begin
  if tg_op = 'DELETE' then
    delete from public.membresias
    where user_id = old.user_id and sincronizada_perfil;
    return old;
  end if;

  if tg_op = 'UPDATE' then
    if new.user_id is distinct from old.user_id then
      delete from public.membresias
      where user_id = old.user_id and sincronizada_perfil;
    end if;
  end if;

  select s.id into v_sucursal
  from public.sucursales s
  where s.organizacion_id = v_org and s.es_predeterminada;

  v_rol := case when new.role = 'gm' then 'propietario' else new.role end;

  insert into public.membresias (organizacion_id, sucursal_id, user_id, rol, sincronizada_perfil)
  values (
    v_org,
    case when v_rol = 'propietario' then null else v_sucursal end,
    new.user_id,
    v_rol,
    true
  )
  on conflict (user_id) where sincronizada_perfil
  do update set
    sucursal_id = excluded.sucursal_id,
    rol = excluded.rol,
    activa = true;

  return new;
end;
$$;

insert into public.membresias (organizacion_id, sucursal_id, user_id, rol, sincronizada_perfil)
select
  '00000000-0000-4000-8000-000000000001'::uuid,
  case when p.role = 'gm' then null else '00000000-0000-4000-8000-000000000002'::uuid end,
  p.user_id,
  case when p.role = 'gm' then 'propietario' else p.role end,
  true
from public.profiles p;

create trigger profiles_sincronizar_membresias
  after insert or delete or update of user_id, role on public.profiles
  for each row execute function public.membresias_sincronizar_perfil();

-- Funciones de autorización basadas exclusivamente en membresías de la organización consultada.
create or replace function public.es_propietario_organizacion(p_organizacion_id uuid)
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
        m.rol = 'propietario'
        or (m.rol <> 'viewer' and m.sucursal_id = p_sucursal_id)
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
  );
$$;

-- Ejecutar las verificaciones diferidas antes de cambiar las tablas.
set constraints all immediate;

alter table public.organizaciones enable row level security;
alter table public.sucursales enable row level security;
alter table public.cajas enable row level security;
alter table public.membresias enable row level security;

revoke all on public.organizaciones, public.sucursales, public.cajas, public.membresias
  from public, anon, authenticated;
grant select on public.organizaciones, public.sucursales, public.cajas, public.membresias
  to authenticated;
grant all on public.organizaciones, public.sucursales, public.cajas, public.membresias to service_role;

create policy organizaciones_miembros_read on public.organizaciones
  for select to authenticated
  using (public.puede_ver_organizacion(id));

create policy sucursales_miembros_read on public.sucursales
  for select to authenticated
  using (public.puede_ver_sucursal(organizacion_id, id));

create policy cajas_miembros_read on public.cajas
  for select to authenticated
  using (
    public.es_propietario_organizacion(organizacion_id)
    or exists (
      select 1 from public.membresias m
      where m.organizacion_id = cajas.organizacion_id
        and m.sucursal_id = cajas.sucursal_id
        and m.user_id = auth.uid()
        and m.activa
        and m.rol = 'recepcion'
        and public.puede_ver_sucursal(cajas.organizacion_id, cajas.sucursal_id)
    )
  );

create policy membresias_propias_o_propietario_read on public.membresias
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.es_propietario_organizacion(organizacion_id)
  );

-- Sin políticas de escritura para anon/authenticated: los cambios pasan por el servidor.
-- Durante la transición, los roles se administran mediante public.profiles.

revoke all on function public.organizaciones_proteger_identidad() from public, anon, authenticated;
revoke all on function public.organizaciones_crear_predeterminados() from public, anon, authenticated;
revoke all on function public.organizaciones_verificar_predeterminada() from public, anon, authenticated;
revoke all on function public.membresias_sincronizar_perfil() from public, anon, authenticated;

revoke all on function public.es_propietario_organizacion(uuid) from public, anon, authenticated;
revoke all on function public.puede_ver_sucursal(uuid, uuid) from public, anon, authenticated;
revoke all on function public.puede_ver_organizacion(uuid) from public, anon, authenticated;
grant execute on function public.es_propietario_organizacion(uuid) to authenticated, service_role;
grant execute on function public.puede_ver_sucursal(uuid, uuid) to authenticated, service_role;
grant execute on function public.puede_ver_organizacion(uuid) to authenticated, service_role;

commit;
