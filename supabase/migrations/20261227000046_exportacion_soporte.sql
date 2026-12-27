-- Fase 2: exportación del negocio y acceso temporal de soporte de solo lectura.
begin;
set local lock_timeout = '10s';

create or replace function public.saas_clave_secreta(p_key text)
returns boolean language sql immutable set search_path = '' as $$
  with k as (
    select lower(coalesce(p_key, '')) as raw,
           lower(regexp_replace(coalesce(p_key, ''), '[^a-zA-Z0-9]', '', 'g')) as norm
  )
  select
    norm ~ '(token|secret|password|passwd|contrasena|contraseña|apikey|privatekey|credential|authorization|cookie|servicerole|jwt|sessionid)'
    or norm in ('pin','pins','pinhash','cajapin','hash','solicitudhash','otp','mfa','totp','recoverycodes','salt')
    or raw ~ '(^|[_\-. ])pin([_\-. ]|$)'
    or raw ~ '(^|[_\-. ])(hash|clave_privada|clave_secreta)([_\-. ]|$)'
    or raw ~ 'contraseña'
  from k;
$$;

create or replace function public.saas_limpiar(p jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  r jsonb;
  v text;
  parsed jsonb;
begin
  if p is null then return null; end if;
  case jsonb_typeof(p)
    when 'object' then
      select coalesce(jsonb_object_agg(e.key, public.saas_limpiar(e.value)), '{}'::jsonb)
        into r
        from jsonb_each(p) e
       where not public.saas_clave_secreta(e.key);
      return r;
    when 'array' then
      select coalesce(jsonb_agg(public.saas_limpiar(e.value) order by e.ord), '[]'::jsonb)
        into r
        from jsonb_array_elements(p) with ordinality e(value, ord);
      return r;
    when 'string' then
      v := p #>> '{}';
      if (left(btrim(v), 1) = '{' and right(btrim(v), 1) = '}')
         or (left(btrim(v), 1) = '[' and right(btrim(v), 1) = ']') then
        begin
          parsed := v::jsonb;
          return to_jsonb(public.saas_limpiar(parsed)::text);
        exception when others then
          null;
        end;
      end if;
      v := regexp_replace(v, 'pt_[0-9a-fA-F]{32,}', '[oculto]', 'g');
      v := regexp_replace(v, 'sp_[0-9a-fA-F]{32,}', '[oculto]', 'g');
      v := regexp_replace(v, 'sb_(secret|publishable)_[A-Za-z0-9_-]+', '[oculto]', 'g');
      v := regexp_replace(v, 'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+', '[oculto]', 'g');
      v := regexp_replace(v, '([?&](token|access_token|apikey|key|signature)=)[^&#[:space:]]+', '\1[oculto]', 'gi');
      return to_jsonb(v);
    else
      return p;
  end case;
end;
$$;

create table public.saas_soporte (
  id uuid primary key default gen_random_uuid(),
  organizacion_id uuid not null references public.organizaciones(id),
  sucursal_id uuid not null,
  agente text not null check (char_length(btrim(agente)) between 1 and 120),
  motivo text not null check (char_length(btrim(motivo)) between 1 and 500),
  alcance text not null check (alcance in ('diagnostico','pedidos')),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  otorgado_por uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  revocado_at timestamptz,
  revocado_por text,
  foreign key (organizacion_id, sucursal_id) references public.sucursales(organizacion_id, id),
  check (expires_at > created_at and expires_at <= created_at + interval '24 hours')
);
alter table public.saas_soporte enable row level security;
revoke all on public.saas_soporte from public, anon, authenticated, service_role;

create or replace function public.saas_exportar_tablas()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(c.relname order by c.relname), '[]'::jsonb)
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r','p')
     and c.relname in (
       'auditoria','caja_turnos','cajas','categorias','categorias_gasto','clientes',
       'combo_componentes','combos','cupones','delivery_zonas','exchange_rates',
       'facturas_compra','gastos','items','media_assets','membresias','mesas','metodos_pago',
       'organizaciones','pagos','pagos_turno_diferido','pedidos','profiles','promotions',
       'proveedores','repartidor_ubicaciones','resenas','saas_auditoria','saas_pagos',
       'saas_soporte','saas_suscripcion','site_content','stock_movimientos','sucursales'
     );
$$;

create or replace function public.saas_exportar_pagina(
  p_tabla text, p_cursor jsonb default null, p_limite integer default 500
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_cols text[];
  v_left text;
  v_right text;
  v_order text;
  v_cursor text;
  v_sql text;
  v_rows jsonb := '[]'::jsonb;
  v_next jsonb;
  r record;
  v_count integer := 0;
  v_more boolean := false;
  v_row jsonb;
begin
  if p_tabla is null or not (public.saas_exportar_tablas() ? p_tabla) then
    perform public.ops_error('Tabla no disponible para exportación', 400);
  end if;
  if p_limite is null or p_limite < 1 or p_limite > 500 then
    perform public.ops_error('Límite de exportación inválido', 400);
  end if;

  select array_agg(a.attname::text order by k.ord) into v_cols
    from pg_index i
    cross join lateral unnest(i.indkey::smallint[]) with ordinality k(attnum, ord)
    join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
   where i.indrelid = format('public.%I', p_tabla)::regclass and i.indisprimary;

  if v_cols is null then perform public.ops_error('La tabla no tiene una clave primaria', 500); end if;

  select string_agg(format('t.%I', c), ', ' order by ord),
         string_agg(format('x.%I', c), ', ' order by ord),
         string_agg(format('t.%I asc', c), ', ' order by ord),
         string_agg(format('%L, t.%I', c, c), ', ' order by ord)
    into v_left, v_right, v_order, v_cursor
    from unnest(v_cols) with ordinality u(c, ord);

  if p_cursor is not null then
    if jsonb_typeof(p_cursor) <> 'object'
       or (select count(*) from jsonb_object_keys(p_cursor)) <> array_length(v_cols, 1)
       or exists (select 1 from unnest(v_cols) c where not (p_cursor ? c) or p_cursor -> c = 'null'::jsonb) then
      perform public.ops_error('Cursor de exportación inválido', 400);
    end if;
  end if;

  v_sql := format(
    'select to_jsonb(t) as fila, jsonb_build_object(%s) as cursor from public.%I t %s order by %s limit %s',
    v_cursor, p_tabla,
    case when p_cursor is null then ''
         else format('cross join jsonb_populate_record(null::public.%I, $1) x where (%s) > (%s)', p_tabla, v_left, v_right)
    end,
    v_order, p_limite + 1
  );

  for r in execute v_sql using p_cursor loop
    if v_count = p_limite then
      v_more := true;
      exit;
    end if;
    v_row := r.fila;
    if p_tabla = 'site_content'
       and (public.saas_clave_secreta(v_row ->> 'field_key') or public.saas_clave_secreta(v_row ->> 'section_key')) then
      v_row := v_row - 'value_text' - 'value_image_url';
    end if;
    v_rows := v_rows || jsonb_build_array(public.saas_limpiar(v_row));
    v_next := r.cursor;
    v_count := v_count + 1;
  end loop;

  return jsonb_build_object(
    'tabla', p_tabla,
    'filas', v_rows,
    'cursor', case when v_more then v_next else null end
  );
end;
$$;

-- Inventario de archivos; el contenido binario se obtiene mediante los respaldos de Storage.
create or replace function public.saas_exportar_archivos(p_cursor uuid default null, p_limite integer default 500)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_rows jsonb;
  v_next uuid;
  v_count integer;
begin
  if p_limite is null or p_limite < 1 or p_limite > 500 then
    perform public.ops_error('Límite de exportación inválido', 400);
  end if;
  select coalesce(jsonb_agg(public.saas_limpiar(q.fila) order by q.id), '[]'::jsonb), count(*)
    into v_rows, v_count
    from (
      select o.id, jsonb_build_object(
        'id', o.id, 'bucket', o.bucket_id, 'nombre', o.name,
        'created_at', o.created_at, 'updated_at', o.updated_at,
        'tamano', o.metadata -> 'size', 'tipo', o.metadata -> 'mimetype'
      ) as fila
      from storage.objects o
      where p_cursor is null or o.id > p_cursor
      order by o.id
      limit p_limite
    ) q;
  if v_count = p_limite then
    v_next := (v_rows -> (v_count - 1) ->> 'id')::uuid;
    if not exists (select 1 from storage.objects o where o.id > v_next) then v_next := null; end if;
  end if;
  return jsonb_build_object('archivos', v_rows, 'cursor', v_next);
end;
$$;

revoke all on function public.saas_exportar_archivos(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.saas_exportar_archivos(uuid, integer) to service_role;

create or replace function public.saas_registrar_exportacion(p_actor uuid, p_detalle jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles where user_id = p_actor and role = 'gm') then
    perform public.ops_error('Solo un administrador puede exportar los datos', 403);
  end if;
  perform public.saas_auditar('datos.exportar', 'usuario:' || p_actor::text, public.saas_limpiar(p_detalle));
end;
$$;

create or replace function public.saas_soporte_administrar(p_accion text, p_datos jsonb, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c record;
  s public.saas_soporte%rowtype;
  v_min integer;
  v_result jsonb;
begin
  if not exists (select 1 from public.profiles where user_id = p_actor and role = 'gm') then
    perform public.ops_error('Solo un administrador puede gestionar el acceso de soporte', 403);
  end if;

  if p_accion = 'listar' then
    select coalesce(jsonb_agg(to_jsonb(x) - 'token_hash' order by x.created_at desc), '[]'::jsonb)
      into v_result
      from (select * from public.saas_soporte order by created_at desc limit 100) x;
    return v_result;

  elsif p_accion = 'otorgar' then
    v_min := (p_datos ->> 'minutos')::integer;
    if v_min is null or v_min < 5 or v_min > 1440 then
      perform public.ops_error('La duración debe estar entre 5 minutos y 24 horas', 400);
    end if;
    select * into c from public.saas_contexto();
    insert into public.saas_soporte(organizacion_id, sucursal_id, agente, motivo, alcance, token_hash, otorgado_por, expires_at)
    values (
      c.organizacion_id, c.sucursal_id, btrim(p_datos ->> 'agente'), btrim(p_datos ->> 'motivo'),
      p_datos ->> 'alcance', p_datos ->> 'token_hash', p_actor,
      clock_timestamp() + make_interval(mins => v_min)
    ) returning * into s;
    perform public.saas_auditar('soporte.otorgar', 'usuario:' || p_actor::text,
      jsonb_build_object('acceso_id', s.id, 'agente', s.agente, 'motivo', s.motivo,
                         'alcance', s.alcance, 'expires_at', s.expires_at));
    return to_jsonb(s) - 'token_hash';

  elsif p_accion = 'revocar' then
    select * into s from public.saas_soporte where id = (p_datos ->> 'id')::uuid for update;
    if not found then perform public.ops_error('Acceso de soporte no encontrado', 404); end if;
    if s.revocado_at is null then
      update public.saas_soporte set revocado_at = clock_timestamp(), revocado_por = p_actor::text
       where id = s.id returning * into s;
      perform public.saas_auditar('soporte.revocar', 'usuario:' || p_actor::text,
        jsonb_build_object('acceso_id', s.id, 'agente', s.agente));
    end if;
    return to_jsonb(s) - 'token_hash';
  end if;
  perform public.ops_error('Acción desconocida', 400);
  return null;
end;
$$;

create or replace function public.saas_soporte_leer(p_token_hash text, p_recurso text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s public.saas_soporte%rowtype;
  v_data jsonb;
begin
  select * into s from public.saas_soporte where token_hash = p_token_hash for share;
  if not found or s.revocado_at is not null or s.expires_at <= clock_timestamp()
     or not exists (select 1 from public.profiles p where p.user_id = s.otorgado_por and p.role = 'gm') then
    return jsonb_build_object('ok', false, 'status', 401);
  end if;

  if p_recurso = 'diagnostico' then
    v_data := jsonb_build_object(
      'suscripcion', (select jsonb_build_object('estado', public.saas_estado())),
      'pedidos_por_estado', (
        select coalesce(jsonb_object_agg(q.estado, q.total), '{}'::jsonb)
          from (select estado, count(*) as total from public.pedidos group by estado) q
      ),
      'cajas_abiertas', (select count(*) from public.caja_turnos where estado = 'abierto'),
      'productos', (select count(*) from public.items),
      'ultima_tasa', (select max(fecha) from public.exchange_rates)
    );
  elsif p_recurso = 'pedidos' and s.alcance = 'pedidos' then
    select coalesce(jsonb_agg(public.saas_limpiar(to_jsonb(q)) order by q.created_at desc), '[]'::jsonb)
      into v_data
      from (
        select id, codigo, estado, tipo, canal, total_estimado, created_at, pagado_at, entregado_at
          from public.pedidos order by created_at desc, id desc limit 100
      ) q;
  else
    perform public.saas_auditar('soporte.denegado', 'soporte:' || s.agente,
      jsonb_build_object('acceso_id', s.id, 'recurso', left(coalesce(p_recurso,''), 80)));
    return jsonb_build_object('ok', false, 'status', 403);
  end if;

  perform public.saas_auditar('soporte.leer', 'soporte:' || s.agente,
    jsonb_build_object('acceso_id', s.id, 'recurso', p_recurso));
  return jsonb_build_object('ok', true, 'expires_at', s.expires_at, 'datos', v_data);
end;
$$;

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in (
         'saas_clave_secreta','saas_limpiar','saas_exportar_tablas','saas_exportar_pagina',
         'saas_registrar_exportacion','saas_soporte_administrar','saas_soporte_leer'
       )
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.sig);
  end loop;
end $$;

grant execute on function public.saas_exportar_tablas() to service_role;
grant execute on function public.saas_exportar_pagina(text, jsonb, integer) to service_role;
grant execute on function public.saas_registrar_exportacion(uuid, jsonb) to service_role;
grant execute on function public.saas_soporte_administrar(text, jsonb, uuid) to service_role;
grant execute on function public.saas_soporte_leer(text, text) to service_role;

commit;
