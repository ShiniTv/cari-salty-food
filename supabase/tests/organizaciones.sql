-- Pruebas de RLS, sincronización y aislamiento. Todo se revierte al final.
begin;

create function pg_temp.afirmar(condicion boolean, mensaje text) returns void
language plpgsql as $$
begin
  if condicion is distinct from true then
    raise exception 'Prueba fallida: %', mensaje;
  end if;
end;
$$;

create function pg_temp.como(usuario uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(usuario::text, ''), true);
  perform set_config(
    'request.jwt.claims',
    case when usuario is null then '{"role":"anon"}'
         else json_build_object('sub', usuario, 'role', 'authenticated', 'aal', 'aal2')::text end,
    true
  );
end;
$$;

insert into auth.users (id, email) values
  ('20000000-0000-4000-8000-000000000001', 'rls-gm@example.com'),
  ('20000000-0000-4000-8000-000000000002', 'rls-cocina@example.com'),
  ('20000000-0000-4000-8000-000000000003', 'rls-otro@example.com'),
  ('20000000-0000-4000-8000-000000000004', 'rls-viewer@example.com'),
  ('20000000-0000-4000-8000-000000000005', 'rls-recepcion@example.com');

update public.profiles set role = 'gm' where user_id = '20000000-0000-4000-8000-000000000001';
update public.profiles set role = 'cocina' where user_id = '20000000-0000-4000-8000-000000000002';
update public.profiles set role = 'recepcion' where user_id = '20000000-0000-4000-8000-000000000005';

insert into public.organizaciones (id, nombre, slug)
values ('30000000-0000-4000-8000-000000000001', 'Organización ficticia B', 'prueba-organizacion-b');

insert into public.membresias (organizacion_id, sucursal_id, user_id, rol)
values ('30000000-0000-4000-8000-000000000001', null, '20000000-0000-4000-8000-000000000003', 'propietario');

do $$
declare
  v_count integer;
  v_sucursal_b uuid;
  v_denied boolean;
begin
  perform pg_temp.afirmar(
    exists (select 1 from public.organizaciones where id = '00000000-0000-4000-8000-000000000001'),
    'existe la organización CARI'
  );
  perform pg_temp.afirmar(
    exists (
      select 1 from public.cajas c join public.sucursales s on s.id = c.sucursal_id
      where c.id = '00000000-0000-4000-8000-000000000003'
        and s.id = '00000000-0000-4000-8000-000000000002'
        and s.es_predeterminada and c.es_predeterminada
        and c.organizacion_id = '00000000-0000-4000-8000-000000000001'
    ),
    'existen la sucursal y la caja predeterminadas de CARI'
  );
  perform pg_temp.afirmar(
    exists (
      select 1 from public.membresias
      where user_id = '20000000-0000-4000-8000-000000000001'
        and rol = 'propietario' and sucursal_id is null
    ),
    'gm se sincroniza como propietario'
  );
  perform pg_temp.afirmar(
    exists (
      select 1 from public.membresias
      where user_id = '20000000-0000-4000-8000-000000000002'
        and rol = 'cocina' and sucursal_id = '00000000-0000-4000-8000-000000000002'
    ),
    'el empleado se sincroniza con la sucursal predeterminada'
  );

  select id into v_sucursal_b from public.sucursales
  where organizacion_id = '30000000-0000-4000-8000-000000000001' and es_predeterminada;
  perform pg_temp.afirmar(v_sucursal_b is not null, 'una organización nueva recibe sucursal predeterminada');

  v_denied := false;
  begin
    insert into public.cajas (organizacion_id, sucursal_id, nombre)
    values ('00000000-0000-4000-8000-000000000001', v_sucursal_b, 'Caja cruzada');
  exception when foreign_key_violation then v_denied := true;
  end;
  perform pg_temp.afirmar(v_denied, 'no se permite una caja entre organizaciones distintas');

  v_denied := false;
  begin
    insert into public.sucursales (organizacion_id, nombre)
    values ('30000000-0000-4000-8000-000000000001', 'Segunda sucursal');
  exception when unique_violation then v_denied := true;
  end;
  perform pg_temp.afirmar(v_denied, 'el lanzamiento admite una sucursal por organización');

  v_denied := false;
  begin
    update public.cajas set organizacion_id = '30000000-0000-4000-8000-000000000001'
    where id = '00000000-0000-4000-8000-000000000003';
  exception when check_violation then v_denied := true;
  end;
  perform pg_temp.afirmar(v_denied, 'no se puede cambiar la organización de una caja');

  v_denied := false;
  begin
    update public.sucursales set es_predeterminada = false where id = v_sucursal_b;
    set constraints sucursales_conservan_predeterminada immediate;
  exception when check_violation then v_denied := true;
  end;
  perform pg_temp.afirmar(v_denied, 'cada organización conserva una sucursal predeterminada');
  set constraints sucursales_conservan_predeterminada deferred;

  select count(*) into v_count
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname in ('organizaciones', 'sucursales', 'cajas', 'membresias')
    and c.relrowsecurity;
  perform pg_temp.afirmar(v_count = 4, 'RLS está activo en las cuatro tablas');
end;
$$;

-- Anónimo
set local role anon;
select pg_temp.como(null);
do $$
declare
  t text;
  denied boolean;
begin
  foreach t in array array['organizaciones', 'sucursales', 'cajas', 'membresias'] loop
    denied := false;
    begin
      execute format('select 1 from public.%I limit 1', t);
    exception when insufficient_privilege then denied := true;
    end;
    perform pg_temp.afirmar(denied, 'anónimo sin acceso a ' || t);
  end loop;
end;
$$;
reset role;

-- Si la fase 1 ya exige MFA, el propietario sin segundo factor no debe ver la organización.
do $$
begin
  if to_regprocedure('public.admin_mfa_pendiente()') is not null then
    perform set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000001', true);
    perform set_config(
      'request.jwt.claims',
      '{"sub":"20000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}',
      true
    );
    set local role authenticated;
    perform pg_temp.afirmar((select count(*) from public.organizaciones) = 0, 'propietario sin MFA no ve la organización');
    reset role;
  end if;
end;
$$;

-- Propietario de CARI
set local role authenticated;
select pg_temp.como('20000000-0000-4000-8000-000000000001');
do $$
declare denied boolean := false;
begin
  perform pg_temp.afirmar(
    (select count(*) from public.organizaciones) = 1
    and exists (select 1 from public.organizaciones where id = '00000000-0000-4000-8000-000000000001'),
    'el propietario solo ve su organización'
  );
  perform pg_temp.afirmar(
    not exists (select 1 from public.membresias where organizacion_id <> '00000000-0000-4000-8000-000000000001'),
    'el propietario no ve membresías de otra organización'
  );
  perform pg_temp.afirmar(
    exists (select 1 from public.membresias where user_id = '20000000-0000-4000-8000-000000000002'),
    'el propietario ve a sus empleados'
  );
  begin
    insert into public.membresias (organizacion_id, user_id, rol)
    values ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'propietario');
  exception when insufficient_privilege then denied := true;
  end;
  perform pg_temp.afirmar(denied, 'un usuario no puede crear membresías directamente');
end;
$$;
reset role;

-- Cocina de CARI
set local role authenticated;
select pg_temp.como('20000000-0000-4000-8000-000000000002');
do $$
begin
  perform pg_temp.afirmar((select count(*) from public.sucursales) = 1, 'cocina ve su sucursal');
  perform pg_temp.afirmar((select count(*) from public.cajas) = 0, 'cocina no ve cajas');
  perform pg_temp.afirmar((select count(*) from public.membresias) = 1, 'cocina solo ve su membresía');
end;
$$;
reset role;

-- Recepción de CARI
set local role authenticated;
select pg_temp.como('20000000-0000-4000-8000-000000000005');
do $$
begin
  perform pg_temp.afirmar(
    (select count(*) from public.cajas) = 1
    and exists (select 1 from public.cajas where id = '00000000-0000-4000-8000-000000000003'),
    'recepción ve la caja de su sucursal'
  );
end;
$$;
reset role;

-- Propietario de otra organización
set local role authenticated;
select pg_temp.como('20000000-0000-4000-8000-000000000003');
do $$
begin
  perform pg_temp.afirmar(
    (select count(*) from public.organizaciones) = 1
    and exists (select 1 from public.organizaciones where id = '30000000-0000-4000-8000-000000000001'),
    'el otro propietario solo ve su organización'
  );
  perform pg_temp.afirmar(
    not exists (select 1 from public.sucursales where organizacion_id = '00000000-0000-4000-8000-000000000001'),
    'el otro propietario no ve sucursales de CARI'
  );
  perform pg_temp.afirmar(
    not exists (select 1 from public.cajas where organizacion_id = '00000000-0000-4000-8000-000000000001'),
    'el otro propietario no ve cajas de CARI'
  );
end;
$$;
reset role;

-- Viewer
set local role authenticated;
select pg_temp.como('20000000-0000-4000-8000-000000000004');
do $$
begin
  perform pg_temp.afirmar((select count(*) from public.organizaciones) = 0, 'viewer no ve organizaciones');
  perform pg_temp.afirmar((select count(*) from public.sucursales) = 0, 'viewer no ve sucursales');
end;
$$;
reset role;

-- Revocación y borrado sincronizados; otras organizaciones se conservan.
update public.profiles set role = 'gm' where user_id = '20000000-0000-4000-8000-000000000003';
update public.profiles set role = 'viewer' where user_id = '20000000-0000-4000-8000-000000000001';

set local role authenticated;
select pg_temp.como('20000000-0000-4000-8000-000000000001');
do $$
begin
  perform pg_temp.afirmar((select count(*) from public.organizaciones) = 0, 'revocar el rol retira el acceso');
end;
$$;
reset role;

delete from public.profiles where user_id = '20000000-0000-4000-8000-000000000003';
do $$
begin
  perform pg_temp.afirmar(
    not exists (
      select 1 from public.membresias
      where user_id = '20000000-0000-4000-8000-000000000003' and sincronizada_perfil
    ),
    'borrar el perfil elimina su membresía sincronizada'
  );
  perform pg_temp.afirmar(
    exists (
      select 1 from public.membresias
      where user_id = '20000000-0000-4000-8000-000000000003'
        and organizacion_id = '30000000-0000-4000-8000-000000000001'
    ),
    'la sincronización conserva membresías de otras organizaciones'
  );
end;
$$;

delete from auth.users where id = '20000000-0000-4000-8000-000000000002';
do $$
begin
  perform pg_temp.afirmar(
    not exists (select 1 from public.membresias where user_id = '20000000-0000-4000-8000-000000000002'),
    'borrar un usuario elimina sus membresías'
  );
end;
$$;

-- RLS general: ninguna tabla pública debe quedar sin RLS.
do $$
declare tablas text;
begin
  select string_agg(c.relname, ', ') into tablas
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity;
  perform pg_temp.afirmar(tablas is null, 'tablas públicas sin RLS: ' || coalesce(tablas, ''));
end;
$$;

rollback;
