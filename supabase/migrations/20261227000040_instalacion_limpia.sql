-- Instalación dedicada de cada negocio, publicación y registro de versiones.
-- Las bases existentes conservan el modo original y siguen publicadas.
begin;
set local lock_timeout = '10s';

create table public.instalacion (
  id boolean primary key default true check (id),
  organizacion_id uuid not null default '00000000-0000-4000-8000-000000000001' references public.organizaciones(id),
  sucursal_id uuid not null default '00000000-0000-4000-8000-000000000002' references public.sucursales(id),
  modo text not null default 'cari' check (modo in ('cari', 'clean')),
  publicado_at timestamptz,
  publicado_por uuid,
  primera_publicacion_at timestamptz,
  confirmaciones jsonb not null default '{}'::jsonb check (jsonb_typeof(confirmaciones) = 'object'),
  configuracion_confirmada jsonb,
  version_app text,
  commit_git text,
  version_migracion text,
  dominio text,
  titularidad jsonb not null default '{}'::jsonb check (jsonb_typeof(titularidad) = 'object'),
  instalado_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
insert into public.instalacion(id, modo, publicado_at, primera_publicacion_at)
values (true, 'cari', now(), now());

create table public.instalacion_versiones (
  id bigint generated always as identity primary key,
  organizacion_id uuid not null default '00000000-0000-4000-8000-000000000001' references public.organizaciones(id),
  sucursal_id uuid not null default '00000000-0000-4000-8000-000000000002' references public.sucursales(id),
  version_app text not null check (char_length(version_app) between 1 and 80),
  commit_git text check (commit_git is null or commit_git ~ '^[0-9a-f]{7,40}$'),
  version_migracion text,
  origen text not null check (origen in ('instalacion', 'actualizacion', 'despliegue')),
  usuario_id uuid,
  created_at timestamptz not null default now()
);
create index instalacion_versiones_fecha_idx on public.instalacion_versiones(organizacion_id, created_at desc);

alter table public.instalacion enable row level security;
alter table public.instalacion_versiones enable row level security;
revoke all on public.instalacion, public.instalacion_versiones from public, anon, authenticated, service_role;
grant select on public.instalacion, public.instalacion_versiones to service_role;

alter table public.pedidos add column es_prueba boolean not null default false;
create index pedidos_es_prueba_idx on public.pedidos(id) where es_prueba;
alter table public.caja_turnos add column es_prueba boolean not null default false;

-- El modo de una instalación no cambia después de inicializarla.
create or replace function public.instalacion_proteger()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'La configuración de instalación no se puede eliminar';
  end if;
  if new.modo is distinct from old.modo
     and not (old.modo = 'cari' and new.modo = 'clean'
              and coalesce(current_setting('app.instalacion_limpia', true), '') = '1') then
    raise exception 'El modo de instalación no se puede cambiar';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger instalacion_proteger before update or delete on public.instalacion
for each row execute function public.instalacion_proteger();

-- Solo la ejecuta el instalador, como propietario de la base, sobre una base nueva.
-- No elimina ningún dato: exige que el esquema se haya creado sin semillas.
create or replace function public.instalacion_inicializar(
  p_nombre text,
  p_slug text,
  p_prefijo text,
  p_version text,
  p_commit text default null,
  p_migracion text default null,
  p_dominio text default null,
  p_titularidad jsonb default '{}'::jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_inst public.instalacion%rowtype;
begin
  if coalesce(current_setting('app.instalacion_limpia', true), '') <> '1' then
    perform public.ops_error('La inicialización solo la realiza el instalador de negocios nuevos', 403);
  end if;

  perform public.ops_lock_caja(true);
  select * into v_inst from public.instalacion where id for update;
  if v_inst.modo <> 'cari' then
    perform public.ops_error('Esta instalación ya fue inicializada', 409);
  end if;

  if exists (select 1 from auth.users)
     or exists (select 1 from public.profiles)
     or exists (select 1 from public.pedidos)
     or exists (select 1 from public.pagos)
     or exists (select 1 from public.caja_turnos)
     or exists (select 1 from public.clientes)
     or exists (select 1 from public.auditoria)
     or exists (select 1 from public.media_assets)
     or exists (select 1 from storage.objects) then
    perform public.ops_error('La base contiene datos de un negocio existente; no se modificó', 409);
  end if;

  if exists (select 1 from public.items)
     or exists (select 1 from public.categorias)
     or exists (select 1 from public.site_content)
     or exists (select 1 from public.resenas)
     or exists (select 1 from public.delivery_zonas)
     or exists (select 1 from public.mesas) then
    perform public.ops_error('La base contiene datos iniciales; usá la instalación limpia sobre una base vacía', 409);
  end if;

  if p_nombre is null or char_length(btrim(p_nombre)) not between 1 and 120 then
    perform public.ops_error('Nombre de negocio inválido', 400);
  end if;
  if p_slug is null or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(p_slug) > 63 then
    perform public.ops_error('Identificador de negocio inválido', 400);
  end if;
  if p_prefijo is null or p_prefijo !~ '^[A-Z0-9]{2,6}$' then
    perform public.ops_error('Prefijo de pedidos inválido', 400);
  end if;

  update public.organizaciones set nombre = btrim(p_nombre), slug = p_slug
   where id = v_inst.organizacion_id;

  insert into public.site_content(section_key, field_key, value_text) values
    ('brand', 'nombre', btrim(p_nombre)),
    ('brand', 'prefijo_pedido', p_prefijo),
    ('ops', 'cerrado', '0'),
    ('ops', 'delivery_local', '0'),
    ('ops', 'delivery_externo', '0'),
    ('ops', 'pickup', '1');

  update public.instalacion set
    modo = 'clean',
    publicado_at = null,
    publicado_por = null,
    primera_publicacion_at = null,
    version_app = p_version,
    commit_git = p_commit,
    version_migracion = p_migracion,
    dominio = p_dominio,
    titularidad = coalesce(p_titularidad, '{}'::jsonb),
    instalado_at = now()
  where id;

  insert into public.instalacion_versiones(version_app, commit_git, version_migracion, origen)
  values (p_version, p_commit, p_migracion, 'instalacion');

  return jsonb_build_object('ok', true, 'modo', 'clean', 'slug', p_slug);
end;
$$;

create or replace function public.instalacion_registrar_version(
  p_version text,
  p_commit text,
  p_migracion text,
  p_origen text,
  p_actor uuid default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_inst public.instalacion%rowtype;
begin
  select * into v_inst from public.instalacion where id for update;
  if p_actor is not null and not exists (
    select 1 from public.profiles where user_id = p_actor and role = 'gm'
  ) then
    perform public.ops_error('Solo un administrador puede registrar versiones', 403);
  end if;

  if v_inst.version_app is distinct from p_version
     or v_inst.commit_git is distinct from p_commit
     or v_inst.version_migracion is distinct from coalesce(p_migracion, v_inst.version_migracion) then
    update public.instalacion set
      version_app = p_version,
      commit_git = p_commit,
      version_migracion = coalesce(p_migracion, version_migracion)
    where id;
    insert into public.instalacion_versiones(version_app, commit_git, version_migracion, origen, usuario_id)
    values (p_version, p_commit, coalesce(p_migracion, v_inst.version_migracion), p_origen, p_actor);
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- Configuración relevante para publicar. Se guarda una copia al confirmar.
create or replace function public.instalacion_configuracion()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'contenido', coalesce((
      select jsonb_object_agg(s.section_key || '.' || s.field_key, s.value_text)
      from public.site_content s
      where (s.section_key = 'brand' and s.field_key in ('nombre', 'whatsapp'))
         or (s.section_key = 'ops' and s.field_key in ('horario', 'delivery_local', 'delivery_externo', 'pickup'))
         or s.section_key = 'pago'
    ), '{}'::jsonb),
    'pagos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'tipo', m.tipo, 'nombre', m.nombre, 'moneda', m.moneda, 'datos', m.datos_json
      ) order by m.id)
      from public.metodos_pago m where m.activo
    ), '[]'::jsonb),
    'zonas', coalesce((
      select jsonb_agg(jsonb_build_object('id', z.id, 'nombre', z.nombre, 'costo_usd', z.costo_usd) order by z.id)
      from public.delivery_zonas z where z.activa
    ), '[]'::jsonb)
  );
$$;

create or replace function public.instalacion_requisitos()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  c jsonb := public.instalacion_configuracion() -> 'contenido';
  v_wa text;
  v_pagos boolean;
  v_entrega boolean;
  v_local boolean;
begin
  v_wa := regexp_replace(coalesce(c ->> 'brand.whatsapp', ''), '[^0-9]', '', 'g');
  v_local := coalesce(c ->> 'ops.delivery_local', '0') = '1';

  select exists (select 1 from public.metodos_pago m where m.activo)
     and not exists (
       select 1 from public.metodos_pago m
       where m.activo and (
         (m.tipo = 'pago_movil' and (
           coalesce(btrim(m.datos_json ->> 'banco'), '') = ''
           or coalesce(btrim(m.datos_json ->> 'cedula'), '') = ''
           or coalesce(btrim(m.datos_json ->> 'telefono'), '') = ''))
         or (m.tipo = 'transferencia' and (
           coalesce(btrim(m.datos_json ->> 'banco'), '') = ''
           or coalesce(btrim(m.datos_json ->> 'cuenta'), '') = ''
           or coalesce(btrim(m.datos_json ->> 'cedula'), '') = ''))
         or (m.tipo = 'binance' and coalesce(btrim(m.datos_json ->> 'binance_id'), '') = ''
           and coalesce(btrim(m.datos_json ->> 'correo'), '') = '')
         or (m.tipo = 'zelle' and coalesce(btrim(m.datos_json ->> 'correo'), '') = ''
           and coalesce(btrim(m.datos_json ->> 'telefono'), '') = '')
       )
     )
    into v_pagos;

  v_entrega := (
      v_local
      or coalesce(c ->> 'ops.delivery_externo', '0') = '1'
      or coalesce(c ->> 'ops.pickup', '1') = '1'
    )
    and (not v_local or exists (select 1 from public.delivery_zonas z where z.activa));

  return jsonb_build_object(
    'marca', coalesce(btrim(c ->> 'brand.nombre'), '') <> '',
    'pagos', v_pagos,
    'whatsapp', coalesce(c ->> 'brand.whatsapp', '') ~ '^[+0-9 ()-]+$'
                and char_length(v_wa) between 7 and 15,
    'horarios', coalesce(c ->> 'ops.horario', '') ~
      '^(Mo|Tu|We|Th|Fr|Sa|Su)-(Mo|Tu|We|Th|Fr|Sa|Su) ([01]?[0-9]|2[0-3]):[0-5][0-9]-([01]?[0-9]|2[0-3]):[0-5][0-9]$',
    'entrega', v_entrega,
    'catalogo', exists (select 1 from public.items i where i.disponible)
  );
end;
$$;

create or replace function public.instalacion_publicar(
  p_actor uuid,
  p_confirmaciones jsonb,
  p_configuracion jsonb default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_inst public.instalacion%rowtype;
  v_req jsonb;
  v_conf jsonb;
  v_key text;
begin
  if p_actor is null or not exists (
    select 1 from public.profiles where user_id = p_actor and role = 'gm'
  ) then
    perform public.ops_error('Solo el dueño puede publicar el negocio', 403);
  end if;

  perform public.ops_lock_caja(true);
  select * into v_inst from public.instalacion where id for update;
  if v_inst.modo <> 'clean' then
    perform public.ops_error('Este negocio ya está publicado', 409);
  end if;

  lock table public.site_content, public.metodos_pago, public.delivery_zonas in share mode;

  foreach v_key in array array['pagos', 'whatsapp', 'horarios', 'entrega'] loop
    if coalesce(p_confirmaciones -> v_key, 'false'::jsonb) <> 'true'::jsonb then
      perform public.ops_error('Confirmá pagos, WhatsApp, horarios y entrega antes de publicar', 400);
    end if;
  end loop;

  v_req := public.instalacion_requisitos();
  for v_key in select jsonb_object_keys(v_req) loop
    if coalesce(v_req -> v_key, 'false'::jsonb) <> 'true'::jsonb then
      perform public.ops_error('Falta configurar: ' || v_key, 409);
    end if;
  end loop;

  v_conf := public.instalacion_configuracion();
  if p_configuracion is not null and p_configuracion is distinct from v_conf then
    perform public.ops_error('La configuración cambió. Revisala y confirmá de nuevo', 409);
  end if;

  update public.instalacion set
    publicado_at = now(),
    publicado_por = p_actor,
    primera_publicacion_at = coalesce(primera_publicacion_at, now()),
    confirmaciones = p_confirmaciones,
    configuracion_confirmada = v_conf
  where id;

  insert into public.auditoria(tabla, registro_id, accion, usuario_id, actor_tipo, cambios)
  values ('instalacion', v_inst.organizacion_id::text, 'publicar', p_actor, 'staff',
          jsonb_build_object('confirmaciones', p_confirmaciones));

  return jsonb_build_object('ok', true, 'publicado', true);
end;
$$;

create or replace function public.instalacion_retirar(p_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_inst public.instalacion%rowtype;
begin
  if p_actor is null or not exists (
    select 1 from public.profiles where user_id = p_actor and role = 'gm'
  ) then
    perform public.ops_error('Solo el dueño puede retirar la publicación', 403);
  end if;
  perform public.ops_lock_caja(true);
  select * into v_inst from public.instalacion where id for update;
  if v_inst.modo <> 'clean' then
    perform public.ops_error('Esta acción corresponde a una instalación nueva', 409);
  end if;
  update public.instalacion set publicado_at = null, publicado_por = null where id;
  insert into public.auditoria(tabla, registro_id, accion, usuario_id, actor_tipo, cambios)
  values ('instalacion', v_inst.organizacion_id::text, 'retirar', p_actor, 'staff', '{}'::jsonb);
  return jsonb_build_object('ok', true, 'publicado', false);
end;
$$;

-- Control de pedidos antes de publicar y protección de la marca de prueba.
create or replace function public.instalacion_pedidos_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_inst public.instalacion%rowtype;
  v_actor uuid := public.ops_actor();
begin
  if tg_op = 'UPDATE' then
    if new.es_prueba is distinct from old.es_prueba then
      perform public.ops_error('La marca de prueba se define al crear el pedido', 403);
    end if;
    return new;
  end if;

  select * into v_inst from public.instalacion where id;

  if v_inst.modo = 'clean' and v_inst.publicado_at is null then
    if v_actor is null or not exists (
      select 1 from public.profiles where user_id = v_actor and role = 'gm'
    ) then
      perform public.ops_error('El negocio todavía no está publicado', 403);
    end if;
    -- Los pedidos del administrador durante la vista previa son de prueba.
    new.es_prueba := true;
  end if;

  if new.es_prueba and (
    v_actor is null or not exists (
      select 1 from public.profiles where user_id = v_actor and role = 'gm'
    )
  ) then
    perform public.ops_error('Solo un administrador puede crear pedidos de prueba', 403);
  end if;
  return new;
end;
$$;

create trigger pedidos_a_instalacion before insert or update on public.pedidos
for each row execute function public.instalacion_pedidos_guard();

create or replace function public.instalacion_caja_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.es_prueba := coalesce((
      select i.modo = 'clean' and i.publicado_at is null
      from public.instalacion i where i.id
    ), false) or coalesce(new.es_prueba, false);
    if new.es_prueba and coalesce(auth.role(), '') in ('anon', 'authenticated')
       and not coalesce((select i.modo = 'clean' and i.publicado_at is null from public.instalacion i where i.id), false) then
      perform public.ops_error('No se puede marcar este turno como prueba', 403);
    end if;
  elsif new.es_prueba is distinct from old.es_prueba then
    perform public.ops_error('La marca de prueba del turno no se puede cambiar', 403);
  end if;
  return new;
end;
$$;
create trigger caja_turnos_instalacion before insert or update on public.caja_turnos
for each row execute function public.instalacion_caja_guard();

-- Evita leer el catálogo directamente desde Supabase antes de publicar.
create or replace function public.instalacion_lectura_publica()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select i.modo <> 'clean' or i.publicado_at is not null
    from public.instalacion i where i.id
  ), true);
$$;

do $$
declare t text;
begin
  foreach t in array array[
    'categorias', 'items', 'site_content', 'resenas', 'delivery_zonas',
    'promotions', 'combos', 'combo_componentes', 'media_assets'
  ] loop
    if to_regclass('public.' || t) is not null then
      execute format(
        'create policy instalacion_publicada_anon on public.%I as restrictive for select to anon using ((select public.instalacion_lectura_publica()))',
        t
      );
      execute format(
        'create policy instalacion_publicada_auth on public.%I as restrictive for select to authenticated using ((select public.instalacion_lectura_publica()) or (select public.is_staff()) or (select public.staff_role() = ''repartidor''))',
        t
      );
    end if;
  end loop;
end $$;

revoke all on function public.instalacion_proteger() from public, anon, authenticated, service_role;
revoke all on function public.instalacion_inicializar(text, text, text, text, text, text, text, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.instalacion_registrar_version(text, text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.instalacion_configuracion() from public, anon, authenticated;
revoke all on function public.instalacion_requisitos() from public, anon, authenticated;
revoke all on function public.instalacion_publicar(uuid, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.instalacion_retirar(uuid) from public, anon, authenticated;
revoke all on function public.instalacion_pedidos_guard() from public, anon, authenticated, service_role;
revoke all on function public.instalacion_caja_guard() from public, anon, authenticated, service_role;
revoke all on function public.instalacion_lectura_publica() from public, anon, authenticated;

grant execute on function public.instalacion_registrar_version(text, text, text, text, uuid) to service_role;
grant execute on function public.instalacion_configuracion() to service_role;
grant execute on function public.instalacion_requisitos() to service_role;
grant execute on function public.instalacion_publicar(uuid, jsonb, jsonb) to service_role;
grant execute on function public.instalacion_retirar(uuid) to service_role;
grant execute on function public.instalacion_lectura_publica() to anon, authenticated, service_role;

commit;
