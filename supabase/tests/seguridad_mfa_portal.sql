-- MFA de administradores y privacidad de tokens del portal. Todo se revierte.
begin;

create function pg_temp.afirmar(condicion boolean, mensaje text) returns void
language plpgsql as $$
begin
  if condicion is distinct from true then
    raise exception 'Prueba fallida: %', mensaje;
  end if;
end;
$$;

create function pg_temp.como(usuario uuid, nivel text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(usuario::text, ''), true);
  perform set_config(
    'request.jwt.claims',
    case when usuario is null then '{"role":"anon"}'
         else json_strip_nulls(json_build_object('sub', usuario, 'role', 'authenticated', 'aal', nivel))::text end,
    true
  );
end;
$$;

insert into auth.users (id, email) values
  ('37000000-0000-4000-8000-000000000001', 'mfa-gm@example.com'),
  ('37000000-0000-4000-8000-000000000002', 'mfa-recepcion@example.com'),
  ('37000000-0000-4000-8000-000000000003', 'mfa-cocina@example.com');

insert into public.profiles (user_id, role) values
  ('37000000-0000-4000-8000-000000000001', 'gm'),
  ('37000000-0000-4000-8000-000000000002', 'recepcion'),
  ('37000000-0000-4000-8000-000000000003', 'cocina')
on conflict (user_id) do update set role = excluded.role;

insert into public.pedidos (id, items_json, total_estimado, codigo, tipo, estado) values
  ('50000000-0000-4000-8000-000000000001', '[]', 1, 'CARI-S001', 'pickup', 'nuevo'),
  ('50000000-0000-4000-8000-000000000002', '[]', 1, 'CARI-S002', 'pickup', 'nuevo');

do $$
begin
  perform pg_temp.afirmar(
    (select count(*) from public.pedido_portal_tokens
      where pedido_id in ('50000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000002')
        and token ~ '^pt_[0-9a-f]{64}$') = 2,
    'cada pedido nuevo recibe un token de 256 bits'
  );
  perform pg_temp.afirmar(
    (select count(distinct token) from public.pedido_portal_tokens
      where pedido_id in ('50000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000002')) = 2,
    'los tokens son distintos'
  );
  perform pg_temp.afirmar(
    not exists (
      select 1 from public.pedidos p
      where not exists (select 1 from public.pedido_portal_tokens t where t.pedido_id = p.id)
    ),
    'todos los pedidos tienen token'
  );
  perform pg_temp.afirmar(
    not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'pedido_portal_tokens'
    ),
    'los tokens no se publican por Realtime'
  );
  perform pg_temp.afirmar(
    not has_function_privilege('anon', 'public.reponer_stock_borrado(jsonb,uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.reponer_stock_borrado(jsonb,uuid)', 'execute')
    and not has_function_privilege('anon', 'public.sync_item_disponible(text)', 'execute')
    and not has_function_privilege('authenticated', 'public.pedido_portal_generar_token()', 'execute'),
    'las funciones internas no están expuestas'
  );
  perform pg_temp.afirmar(
    not exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname in (
          'is_gm', 'is_staff', 'staff_role', 'es_propietario_organizacion', 'puede_ver_sucursal',
          'puede_ver_organizacion', 'admin_mfa_pendiente', 'pedido_portal_generar_token',
          'pedidos_crear_portal_token'
        )
        and not coalesce(p.proconfig @> array['search_path=""'], false)
    ),
    'las funciones fijan search_path'
  );
end;
$$;

-- Administrador con solo contraseña: puede leer su perfil para completar el registro.
set local role authenticated;
select pg_temp.como('37000000-0000-4000-8000-000000000001', 'aal1');
do $$
declare
  afectados integer;
  denegado boolean := false;
begin
  perform pg_temp.afirmar(not public.is_gm(), 'gm aal1 no es administrador');
  perform pg_temp.afirmar(not public.is_staff(), 'gm aal1 no tiene permisos de personal');
  perform pg_temp.afirmar(public.staff_role() = 'viewer', 'gm aal1 queda como viewer');
  perform pg_temp.afirmar(
    not public.es_propietario_organizacion('00000000-0000-4000-8000-000000000001'),
    'propietario aal1 sin permisos'
  );
  perform pg_temp.afirmar(
    exists (select 1 from public.profiles where user_id = '37000000-0000-4000-8000-000000000001' and role = 'gm'),
    'gm aal1 lee su propio perfil para registrarse'
  );
  perform pg_temp.afirmar(
    not exists (select 1 from public.pedidos where codigo in ('CARI-S001', 'CARI-S002')),
    'gm aal1 no lee pedidos'
  );
  perform pg_temp.afirmar(
    not exists (select 1 from public.organizaciones),
    'gm aal1 no lee organizaciones'
  );
  update public.pedidos set notas = 'cambio no permitido' where codigo = 'CARI-S001';
  get diagnostics afectados = row_count;
  perform pg_temp.afirmar(afectados = 0, 'gm aal1 no modifica pedidos');

  begin
    insert into storage.objects (bucket_id, name) values ('menu-media', 'mfa-denegado.png');
  exception when insufficient_privilege then denegado := true;
  end;
  perform pg_temp.afirmar(denegado, 'gm aal1 no sube archivos');

  denegado := false;
  begin
    perform 1 from public.pedido_portal_tokens;
  exception when insufficient_privilege then denegado := true;
  end;
  perform pg_temp.afirmar(denegado, 'gm aal1 no lee tokens');
end;
$$;

-- Sin claim aal también se deniega.
select pg_temp.como('37000000-0000-4000-8000-000000000001', null);
select pg_temp.afirmar(not public.is_gm(), 'gm sin aal no tiene acceso');

-- Administrador verificado.
select pg_temp.como('37000000-0000-4000-8000-000000000001', 'aal2');
do $$
declare
  afectados integer;
  denegado boolean := false;
begin
  perform pg_temp.afirmar(public.is_gm() and public.is_staff() and public.staff_role() = 'gm', 'gm aal2 tiene acceso');
  perform pg_temp.afirmar(
    public.es_propietario_organizacion('00000000-0000-4000-8000-000000000001'),
    'propietario aal2 tiene acceso'
  );
  perform pg_temp.afirmar(
    (select count(*) from public.pedidos where codigo in ('CARI-S001', 'CARI-S002')) = 2,
    'gm aal2 lee pedidos'
  );
  update public.pedidos set notas = 'cambio permitido' where codigo = 'CARI-S001';
  get diagnostics afectados = row_count;
  perform pg_temp.afirmar(afectados = 1, 'gm aal2 modifica pedidos');

  insert into storage.objects (bucket_id, name) values ('menu-media', 'mfa-permitido.png');

  begin
    perform 1 from public.pedido_portal_tokens;
  exception when insufficient_privilege then denegado := true;
  end;
  perform pg_temp.afirmar(denegado, 'los tokens solo se obtienen mediante la API');
end;
$$;

-- El resto del personal conserva su acceso.
select pg_temp.como('37000000-0000-4000-8000-000000000002', 'aal1');
do $$
begin
  perform pg_temp.afirmar(public.is_staff() and not public.is_gm(), 'recepción conserva su rol');
  perform pg_temp.afirmar(
    (select count(*) from public.pedidos where codigo in ('CARI-S001', 'CARI-S002')) = 2,
    'recepción lee pedidos'
  );
end;
$$;

select pg_temp.como('37000000-0000-4000-8000-000000000003', 'aal1');
select pg_temp.afirmar(public.staff_role() = 'cocina' and public.is_staff(), 'cocina conserva su rol');

reset role;
set local role anon;
select pg_temp.como(null, null);
do $$
declare denegado boolean := false;
begin
  perform pg_temp.afirmar(not public.is_gm(), 'anónimo no es administrador');
  begin
    perform 1 from public.pedido_portal_tokens;
  exception when insufficient_privilege then denegado := true;
  end;
  perform pg_temp.afirmar(denegado, 'anónimo no lee tokens');
end;
$$;

reset role;
set local role service_role;
select pg_temp.afirmar(
  (select count(*) from public.pedido_portal_tokens
    where pedido_id in ('50000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000002')) = 2,
  'service_role lee tokens'
);

reset role;
select pg_temp.afirmar(
  exists (
    select 1 from pg_constraint
    where conrelid = 'public.pedido_portal_tokens'::regclass
      and confrelid = 'public.pedidos'::regclass
      and confdeltype = 'c'
  ),
  'borrar un pedido elimina su token'
);

rollback;
