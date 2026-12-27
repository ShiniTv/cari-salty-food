begin;

create function pg_temp.ok(p boolean, msg text) returns void language plpgsql as $$
begin
  if p is distinct from true then raise exception 'Prueba fallida: %', msg; end if;
end $$;

create function pg_temp.falla(p_sql text, p_msg text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm ilike '%' || p_msg || '%' then return; end if;
    raise exception 'Error inesperado: % (se esperaba %)', sqlerrm, p_msg;
  end;
  raise exception 'Se esperaba un error: %', p_msg;
end $$;

insert into auth.users(id, email, raw_app_meta_data) values
 ('45000000-0000-4000-8000-000000000001','saas-gm@example.com','{"role":"gm"}'),
 ('45000000-0000-4000-8000-000000000002','saas-caja@example.com','{"role":"recepcion"}');

select pg_temp.ok(public.saas_consultar() ->> 'estado' = 'sin_configurar', 'la migración no configura ni suspende la instalación');

select set_config('request.jwt.claims','{"role":"service_role"}',true);

insert into public.items(id, categoria, titulo, precio, disponible, disponible_manual, stock)
select 'saas-item', c.id, 'Producto de prueba SaaS', 10, true, true, 5
  from public.categorias c limit 1;

insert into public.pedidos(id, codigo, items_json, total_estimado, estado, canal, tipo)
values
 ('45000000-0000-4000-8000-000000000011','SAAS-0001','[{"id":"saas-item","qty":1}]',10,'en_preparacion','pos','local'),
 ('45000000-0000-4000-8000-000000000012','SAAS-0002','[{"id":"saas-item","qty":1}]',12,'en_camino','web','delivery'),
 ('45000000-0000-4000-8000-000000000013','SAAS-0003','[]',8,'nuevo','web','pickup');

select pg_temp.ok(
  not has_table_privilege('authenticated','public.saas_suscripcion','UPDATE')
  and not has_table_privilege('anon','public.saas_suscripcion','SELECT')
  and not has_function_privilege('authenticated','public.saas_administrar(text,jsonb,text)','EXECUTE')
  and not has_function_privilege('anon','public.saas_administrar(text,jsonb,text)','EXECUTE')
  and not has_function_privilege('authenticated','public.saas_exportar_pagina(text,jsonb,integer)','EXECUTE')
  and not has_function_privilege('authenticated','public.saas_soporte_leer(text,text)','EXECUTE'),
  'el navegador no controla la suscripción ni exporta directamente'
);

set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);

select public.saas_administrar('configurar', jsonb_build_object(
  'vencimiento', now() + interval '20 days',
  'precio_mensual_usd', 100,
  'precio_instalacion_usd', 200,
  'contrato_referencia', 'prueba-ficticia',
  'piloto_inicio', (now() at time zone 'America/Caracas')::date,
  'piloto_dias', 30,
  'version', '0.2.0'
), 'operador-prueba');

select pg_temp.ok(public.saas_consultar() ->> 'estado' = 'activa', 'suscripción activa');

select public.saas_administrar('configurar', jsonb_build_object('vencimiento', now() + interval '2 days'), 'operador-prueba');
select pg_temp.ok(public.saas_consultar() ->> 'estado' = 'aviso', 'aviso previo');
select public.saas_administrar('configurar', jsonb_build_object('vencimiento', now() - interval '1 day'), 'operador-prueba');
select pg_temp.ok(public.saas_consultar() ->> 'estado' = 'gracia', 'período de gracia');
update public.items set titulo = 'Producto durante gracia' where id = 'saas-item';

select public.saas_administrar('configurar', jsonb_build_object('vencimiento', now() - interval '6 days'), 'operador-prueba');
select pg_temp.ok(public.saas_consultar() ->> 'estado' = 'bloqueo_pedidos', 'bloqueo después de la gracia');
select pg_temp.falla(
 $$insert into public.pedidos(codigo, items_json, total_estimado, estado, canal) values ('SAAS-0004','[]',10,'nuevo','web')$$,
 'no permite crear pedidos nuevos');
update public.items set titulo = 'Catálogo aún editable' where id = 'saas-item';
select pg_temp.falla(
 $$update public.pedidos set items_json='[{"id":"saas-item","qty":2}]', total_estimado=20 where codigo='SAAS-0001'$$,
 'no permite crear pedidos nuevos');

select public.saas_administrar('configurar', jsonb_build_object('vencimiento', now() - interval '11 days'), 'operador-prueba');
select pg_temp.ok(public.saas_consultar() ->> 'estado' = 'solo_lectura', 'solo lectura después del bloqueo');
select pg_temp.falla($$update public.items set titulo='Cambio bloqueado' where id='saas-item'$$, 'solo lectura');

-- Escritura directa desde el navegador.
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"45000000-0000-4000-8000-000000000001","aal":"aal2"}',true);
select pg_temp.falla($$update public.items set precio=1 where id='saas-item'$$, 'solo lectura');
select pg_temp.falla($$update public.saas_suscripcion set estado_manual='activa'$$, 'permission denied');
update public.pedidos set estado='listo' where codigo='SAAS-0001';

reset role;
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);

-- Cancelación: conserva exportación y permite terminar pedidos.
select public.saas_administrar('cancelar','{"motivo":"Prueba de cancelación"}','operador-prueba');
select pg_temp.ok(public.saas_consultar() ->> 'estado' = 'cancelada', 'cancelación');

insert into public.caja_turnos(id, estado) values ('45000000-0000-4000-8000-000000000021','abierto');
select public.ops_ejecutar('cobrar',
 '{"metodo_pago":"efectivo_usd","pedidos":[{"id":"45000000-0000-4000-8000-000000000011","patch":{}}]}',
 '45000000-0000-4000-8000-000000000001', null, null);
update public.pedidos set estado='entregado' where codigo='SAAS-0001';
select public.ops_ejecutar('cobrar',
 '{"metodo_pago":"efectivo_usd","pedidos":[{"id":"45000000-0000-4000-8000-000000000012","patch":{}}]}',
 '45000000-0000-4000-8000-000000000001', null, null);
update public.pedidos set estado='entregado' where codigo='SAAS-0002';
select public.ops_ejecutar('anular','{"codigo":"SAAS-0003","motivo":"Prueba"}',
 '45000000-0000-4000-8000-000000000001',null,null);
select public.ops_ejecutar('cerrar_caja',
 '{"turno_id":"45000000-0000-4000-8000-000000000021","contado":{}}',
 '45000000-0000-4000-8000-000000000001',null,null);

select pg_temp.ok((select estado='entregado' and pagado_at is not null from public.pedidos where codigo='SAAS-0001'), 'cuenta cerrada');
select pg_temp.ok((select estado='entregado' from public.pedidos where codigo='SAAS-0002'), 'entrega completada');
select pg_temp.falla($$update public.pedidos set estado='en_preparacion' where codigo='SAAS-0001'$$, 'solo lectura');
select pg_temp.ok(jsonb_array_length(public.saas_exportar_pagina('pedidos',null,500) -> 'filas') >= 3, 'exportación durante cancelación');
select pg_temp.falla($$select public.saas_exportar_pagina('pedido_portal_tokens',null,10)$$, 'Tabla no disponible');
select pg_temp.falla($$select public.saas_exportar_pagina('caja_pin',null,10)$$, 'Tabla no disponible');

-- Soporte temporal.
select public.saas_soporte_administrar('otorgar', jsonb_build_object(
 'agente','Agente de prueba','motivo','Diagnóstico','alcance','diagnostico',
 'minutos',30,'token_hash',repeat('a',64)), '45000000-0000-4000-8000-000000000001');
select pg_temp.ok((public.saas_soporte_leer(repeat('a',64),'diagnostico') ->> 'ok')::boolean, 'soporte vigente');
select pg_temp.ok((public.saas_soporte_leer(repeat('a',64),'pedidos') ->> 'status') = '403', 'alcance de soporte');
select pg_temp.falla(
 $$select public.saas_soporte_administrar('listar','{}','45000000-0000-4000-8000-000000000002')$$,
 'Solo un administrador');

reset role;
update public.saas_soporte
   set created_at = clock_timestamp() - interval '2 hours',
       expires_at = clock_timestamp() - interval '1 hour'
 where token_hash = repeat('a',64);
select pg_temp.ok((public.saas_soporte_leer(repeat('a',64),'diagnostico') ->> 'status') = '401', 'soporte vencido');

set local role service_role;
select public.saas_soporte_administrar('otorgar', jsonb_build_object(
 'agente','Agente de prueba','motivo','Diagnóstico','alcance','pedidos',
 'minutos',30,'token_hash',repeat('b',64)), '45000000-0000-4000-8000-000000000001');
select pg_temp.ok((public.saas_soporte_leer(repeat('b',64),'pedidos') ->> 'ok')::boolean, 'soporte puede leer pedidos autorizados');
select public.saas_soporte_administrar('revocar',
 jsonb_build_object('id',(select e ->> 'id' from jsonb_array_elements(
   public.saas_soporte_administrar('listar','{}','45000000-0000-4000-8000-000000000001')) e
   where e ->> 'alcance' = 'pedidos' limit 1)),
 '45000000-0000-4000-8000-000000000001');
select pg_temp.ok((public.saas_soporte_leer(repeat('b',64),'pedidos') ->> 'status') = '401', 'soporte revocado');
select pg_temp.ok((select count(*) from public.saas_auditoria where accion like 'soporte.%') >= 6, 'soporte auditado');

-- Pagos de suscripción, conversión y referencias duplicadas.
insert into public.exchange_rates(moneda, tasa, fecha, fuente)
values ('USD', 50, (now() at time zone 'America/Caracas')::date, 'BCV')
on conflict do nothing;

reset role;
update public.exchange_rates set tasa=50, fuente='BCV'
 where moneda='USD' and fecha=(now() at time zone 'America/Caracas')::date;
set local role service_role;

select public.saas_administrar('registrar_pago',
 '{"concepto":"mensualidad","metodo":"pago_movil","moneda":"VES","importe":5000,"referencia":"ab-1234","clave":"pago-prueba-1"}',
 'operador-prueba');
select pg_temp.ok((select monto_usd=100 and tasa=50 and renovado from public.saas_pagos where clave='pago-prueba-1'), 'conversión de bolívares');
select pg_temp.ok(public.saas_consultar() ->> 'estado' = 'cancelada', 'un pago no reactiva automáticamente una cancelación');
select pg_temp.ok((public.saas_administrar('registrar_pago',
 '{"concepto":"mensualidad","metodo":"pago_movil","moneda":"VES","importe":5000,"referencia":"ab-1234","clave":"pago-prueba-1"}',
 'operador-prueba') ->> 'repetido')::boolean, 'reintento del mismo pago');
select pg_temp.falla(
 $$select public.saas_administrar('registrar_pago',
 '{"concepto":"mensualidad","metodo":"transferencia","moneda":"USD","importe":100,"referencia":"AB 1234"}',
 'operador-prueba')$$, 'referencia de pago ya está registrada');

select public.saas_administrar('reactivar','{"motivo":"Pago verificado"}','operador-prueba');
select pg_temp.ok(public.saas_consultar() ->> 'estado' = 'activa', 'reactivación');
insert into public.pedidos(codigo, items_json, total_estimado, estado, canal)
values ('SAAS-0005','[]',10,'nuevo','web');

select pg_temp.falla(
 $$select public.saas_administrar('configurar','{"version":"otra"}','operador-prueba')$$,
 'versión del piloto');

-- Costos internos.
select public.saas_costos_administrar('registrar_costo',
 '{"categoria":"soporte","horas":2,"costo_hora_usd":10,"descripcion":"Soporte ficticio"}','operador-prueba');
select public.saas_costos_administrar('registrar_costo',
 '{"categoria":"mapas","moneda":"VES","importe":500,"descripcion":"Mapas ficticios"}','operador-prueba');
select pg_temp.ok(
 (public.saas_costos_administrar('resumen','{"meses":1,"margen_pct":50}','operador-prueba') ->> 'precio_calculado_mensual_usd')::numeric = 60,
 'resumen de costos');

-- Exportación paginada y eliminación de secretos.
reset role;
insert into public.clientes(telefono, nombre)
select '045' || lpad(g::text, 8, '0'), 'Cliente ficticio ' || g from generate_series(1, 1205) g;

insert into public.site_content(section_key, field_key, value_text)
values ('saas_prueba','api_token','secreto-ficticio');

create temp table saas_export_result(fila jsonb) on commit drop;
do $$
declare
  v_cursor jsonb := null;
  v_page jsonb;
  v_pages integer := 0;
begin
  loop
    v_page := public.saas_exportar_pagina('clientes', v_cursor, 500);
    insert into saas_export_result select value from jsonb_array_elements(v_page -> 'filas');
    v_pages := v_pages + 1;
    v_cursor := nullif(v_page -> 'cursor','null'::jsonb);
    exit when v_cursor is null;
  end loop;
  perform pg_temp.ok(v_pages >= 3, 'más de dos páginas');
  perform pg_temp.ok((select count(*) from saas_export_result) = (select count(*) from public.clientes), 'exportación completa');
  perform pg_temp.ok((select count(distinct fila ->> 'id') from saas_export_result) = (select count(*) from saas_export_result), 'sin duplicados');
end $$;

do $$
declare t jsonb;
begin
  for t in select value from jsonb_array_elements(public.saas_exportar_tablas()) loop
    perform public.saas_exportar_pagina(t #>> '{}', null, 1);
  end loop;
end $$;

select pg_temp.ok(
 not exists (
   select 1 from jsonb_array_elements(public.saas_exportar_pagina('mesas',null,500) -> 'filas') e
   where e ? 'qr_token'
 ), 'sin tokens de mesas');
select pg_temp.ok(
 public.saas_limpiar('{"a":{"pin_hash":"123","shipping":"ok"},"lista":[{"token":"x","n":1}]}'::jsonb)
 = '{"a":{"shipping":"ok"},"lista":[{"n":1}]}'::jsonb,
 'eliminación recursiva de secretos');
select pg_temp.ok(
 not exists (
   select 1 from jsonb_array_elements(public.saas_exportar_pagina('site_content',null,500) -> 'filas') e
   where e ->> 'value_text' = 'secreto-ficticio'
 ), 'sin contenido secreto');

rollback;


