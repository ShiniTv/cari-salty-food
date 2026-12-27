-- Pruebas de reportes SQL. Ejecutar solo en una base local desechable.
begin;

select set_config('request.jwt.claim.role', 'service_role', true);

do $$
begin
  if exists (select 1 from public.caja_turnos where estado = 'abierto') then
    raise exception 'La prueba requiere que no haya un turno abierto';
  end if;
end $$;

insert into auth.users (id, email)
values ('36000000-0000-4000-8000-000000000030', 'reportes-gm@example.com');
insert into public.profiles (user_id, role, display_name)
values ('36000000-0000-4000-8000-000000000030', 'gm', 'GM prueba')
on conflict (user_id) do update set role = 'gm', display_name = 'GM prueba';

insert into public.caja_turnos (id, estado, fondo_usd, tasa_bcv, abierto_at)
values ('36000000-0000-4000-8000-000000000001', 'abierto', 10, 50, '2026-11-10 08:00:00-04');

-- 2.500 pedidos con la misma fecha para comprobar el desempate de la paginación.
insert into public.pedidos (id, codigo, items_json, total_estimado, total_bs, tasa_usd_ves,
                            estado, canal, tipo, metodo_pago, pagado_at)
select md5('reporte-masivo-' || n)::uuid,
       'RT-' || n,
       '[{"id":"rt-item","title":"Producto prueba","qty":1,"price":2}]'::jsonb,
       2, 100, 50, 'pagado', 'pos', 'local', 'efectivo_usd', now()
from generate_series(1, 2500) n;

insert into public.pedidos (id, codigo, items_json, total_estimado, total_bs, tasa_usd_ves,
                            estado, canal, tipo, metodo_pago, pagado_at)
values
 ('36000000-0000-4000-8000-00000000000a', 'RT-A', '[]', 10, 500, 50, 'nuevo', 'pos', 'local', null, null),
 ('36000000-0000-4000-8000-00000000000b', 'RT-B', '[]', 7, 350, 50, 'pagado', 'web', 'delivery', 'efectivo_usd', now()),
 ('36000000-0000-4000-8000-00000000000c', 'RT-C', '[]', 8, 400, 50, 'pagado', 'web', 'delivery', 'efectivo_usd', now()),
 ('36000000-0000-4000-8000-00000000000d', 'RT-D', '[]', 9, 450, 50, 'pagado', 'web', 'delivery', 'efectivo_usd', now()),
 ('36000000-0000-4000-8000-00000000000e', 'RT-E', '[]', 11, 550, 50, 'pagado', 'web', 'pickup', 'tarjeta', now()),
 ('36000000-0000-4000-8000-00000000000f', 'RT-F', '[]', 5, 250, 50, 'pagado', 'web', 'pickup', 'efectivo_usd', now());

select public.ops_ejecutar(
  'cobrar',
  '{"pedidos":[{"id":"36000000-0000-4000-8000-00000000000a","patch":{"estado":"pagado"}}],
    "tasa":50,
    "partes":[{"metodo_pago":"efectivo_usd","monto_usd":4},{"metodo_pago":"pago_movil","monto_usd":6}]}'::jsonb,
  '36000000-0000-4000-8000-000000000030'
);

select public.ops_ejecutar('actualizar_pedido',
  '{"id":"36000000-0000-4000-8000-00000000000b","patch":{"estado":"cancelado"},"devolver":false}'::jsonb, '36000000-0000-4000-8000-000000000030');
select public.ops_ejecutar('actualizar_pedido',
  '{"id":"36000000-0000-4000-8000-00000000000c","patch":{"estado":"cancelado"},"devolver":true}'::jsonb, '36000000-0000-4000-8000-000000000030');
select public.ops_ejecutar('actualizar_pedido',
  '{"id":"36000000-0000-4000-8000-00000000000d","patch":{"estado":"cancelado"},"devolver":true}'::jsonb, '36000000-0000-4000-8000-000000000030');
select public.ops_ejecutar('actualizar_pedido',
  '{"id":"36000000-0000-4000-8000-00000000000f","patch":{"estado":"cancelado"},"devolver":false}'::jsonb, '36000000-0000-4000-8000-000000000030');

-- Ajuste histórico de F, equivalente al que crea la migración del libro.
insert into public.pagos (
  pedido_id, pedido_codigo, tipo, pago_original_id, metodo_pago, moneda, importe,
  tasa, monto_usd, turno_id, origen, motivo
)
select pedido_id, pedido_codigo, 'ajuste_historico', id, metodo_pago, moneda, -importe,
       tasa, -monto_usd, turno_id, 'historico', 'Ajuste de prueba'
from public.pagos
where pedido_codigo = 'RT-F' and tipo = 'cobro';

-- Fijar fechas dentro de la transacción de prueba.
alter table public.pagos disable trigger ops_solo_agregar;

update public.pagos
   set created_at = '2026-11-10 12:00:00.123456-04'
 where pedido_codigo like 'RT-%';
update public.pagos
   set created_at = '2026-11-11 00:00:00-04'
 where pedido_codigo = 'RT-E'
    or (pedido_codigo = 'RT-D' and tipo = 'devolucion');

alter table public.pagos enable trigger ops_solo_agregar;

update public.pedidos
   set pagado_at = '2026-11-10 12:00:00.123456-04'
 where codigo like 'RT-%';
update public.pedidos
   set pagado_at = '2026-11-11 00:00:00-04'
 where codigo = 'RT-E';

-- Movimiento de otra organización: no debe aparecer.
insert into public.organizaciones (id, nombre, slug)
values ('36000000-0000-4000-8000-000000000099', 'Otra organización', 'otra-reportes-test');
insert into public.pagos (organizacion_id, sucursal_id, pedido_id, pedido_codigo, tipo,
                          metodo_pago, moneda, importe, monto_usd, origen, created_at)
select '36000000-0000-4000-8000-000000000099', s.id, gen_random_uuid(), 'OTRA-1', 'cobro',
       'efectivo_usd', 'USD', 999, 999, 'caja', '2026-11-10 12:00:00-04'
from public.sucursales s
where s.organizacion_id = '36000000-0000-4000-8000-000000000099';

insert into public.proveedores (id, nombre)
values ('36000000-0000-4000-8000-000000000020', 'Proveedor prueba');
insert into public.facturas_compra (id, proveedor_id, numero, fecha, categoria_id, moneda, monto, monto_usd, estado)
values ('36000000-0000-4000-8000-000000000021', '36000000-0000-4000-8000-000000000020',
        'F-RT', '2026-11-10', 'insumos', 'USD', 100, 100, 'parcial');

insert into public.gastos (fecha, categoria_id, concepto, moneda, monto, monto_usd, metodo_pago, anulado)
select '2026-11-10', 'insumos', 'Gasto prueba', 'USD', 1, 1, 'efectivo_usd', false
from generate_series(1, 1205);

insert into public.gastos (fecha, categoria_id, concepto, moneda, monto, monto_usd, metodo_pago, factura_id, anulado)
values
 ('2026-11-10', 'insumos', 'Abono 1', 'USD', 30, 30, 'efectivo_usd', '36000000-0000-4000-8000-000000000021', false),
 ('2026-11-10', 'insumos', 'Abono 2', 'USD', 20, 20, 'efectivo_usd', '36000000-0000-4000-8000-000000000021', false),
 ('2026-11-10', 'insumos', 'Anulado', 'USD', 500, 500, 'efectivo_usd', '36000000-0000-4000-8000-000000000021', true);

create function pg_temp.comprobar(p_ok boolean, p_mensaje text) returns void
language plpgsql as $$
begin
  if p_ok is distinct from true then
    raise exception 'Prueba de reportes fallida: %', p_mensaje;
  end if;
end;
$$;

set local role service_role;

do $$
declare
  r jsonb;
  c jsonb;
  a jsonb;
  page jsonb;
  cursor_v jsonb;
  tipo_v text;
  total integer;
  unicos integer;
  suma numeric;
  ids text[];
  fila jsonb;
begin
  r := public.reporte_ventas('2026-11-10', '2026-11-10');
  c := r -> 'conciliacion';

  perform pg_temp.comprobar((r ->> 'cobros_usd')::numeric = 5039, 'cobros brutos: ' || (r ->> 'cobros_usd'));
  perform pg_temp.comprobar((r ->> 'devoluciones_usd')::numeric = 8, 'devoluciones del día');
  perform pg_temp.comprobar((r ->> 'ajustes_historicos_usd')::numeric = 5, 'ajuste histórico');
  perform pg_temp.comprobar((r ->> 'total_usd')::numeric = 5026, 'neto del día: ' || (r ->> 'total_usd'));
  perform pg_temp.comprobar((r ->> 'total_bs')::numeric = 251300, 'neto en Bs: ' || (r ->> 'total_bs'));
  perform pg_temp.comprobar((r ->> 'pedidos')::integer = 2501, 'cantidad de pedidos: ' || (r ->> 'pedidos'));
  perform pg_temp.comprobar((r ->> 'pedidos_cancelados')::integer = 4, 'cantidad de cancelados');

  perform pg_temp.comprobar(
    (select (x ->> 'total_usd')::numeric from jsonb_array_elements(r -> 'por_metodo') x where x ->> 'metodo' = 'pago_movil') = 6,
    'pago dividido: pago móvil');
  perform pg_temp.comprobar(
    (select (x ->> 'total_usd')::numeric from jsonb_array_elements(r -> 'por_metodo') x where x ->> 'metodo' = 'efectivo_usd') = 5020,
    'pago dividido: efectivo');
  perform pg_temp.comprobar(
    (select sum((x ->> 'usd')::numeric) from jsonb_array_elements(r -> 'por_canal') x) = 5026,
    'suma por canal');
  perform pg_temp.comprobar(
    (select sum((x ->> 'usd')::numeric) from jsonb_array_elements(r -> 'por_tipo') x) = 5026,
    'suma por modalidad');
  perform pg_temp.comprobar((r -> 'top_items' -> 0 ->> 'qty')::numeric = 2500, 'productos vendidos');

  perform pg_temp.comprobar((c ->> 'anterior_usd')::numeric = 5010, 'total anterior');
  perform pg_temp.comprobar((c ->> 'cancelados_retenidos_usd')::numeric = 7, 'cancelado retenido');
  perform pg_temp.comprobar((c ->> 'cobros_revertidos_usd')::numeric = 22, 'cobros revertidos');
  perform pg_temp.comprobar((c ->> 'diferencia_usd')::numeric = 16, 'diferencia de conciliación');
  perform pg_temp.comprobar((c ->> 'no_explicada_usd')::numeric = 0, 'sin diferencia no explicada');
  perform pg_temp.comprobar((c ->> 'pedidos_con_diferencia')::integer = 0, 'pedidos conciliados');

  r := public.reporte_ventas('2026-11-11', '2026-11-11');
  perform pg_temp.comprobar((r ->> 'total_usd')::numeric = 2, 'devolución en otro día y límite de zona horaria');
  perform pg_temp.comprobar((r -> 'conciliacion' ->> 'anterior_usd')::numeric = 11, 'anterior del segundo día');

  r := public.reporte_ventas('2026-11-12', '2026-11-12');
  perform pg_temp.comprobar((r ->> 'total_usd')::numeric = 0 and (r ->> 'movimientos')::integer = 0, 'período vacío');

  c := public.reporte_contabilidad('2026-11-10', '2026-11-10');
  perform pg_temp.comprobar((c ->> 'ingresos_usd')::numeric = 5026, 'ingresos contables');
  perform pg_temp.comprobar((c ->> 'egresos_usd')::numeric = 1255, 'egresos contables: ' || (c ->> 'egresos_usd'));
  perform pg_temp.comprobar((c ->> 'egresos_count')::integer = 1207, 'cantidad de egresos');
  perform pg_temp.comprobar((c ->> 'resultado_usd')::numeric = 3771, 'resultado contable');
  perform pg_temp.comprobar(
    (select (x ->> 'saldo_usd')::numeric from jsonb_array_elements(c -> 'facturas_por_pagar') x
      where x ->> 'id' = '36000000-0000-4000-8000-000000000021') = 50,
    'saldo de factura');

  a := public.ops_arqueo('36000000-0000-4000-8000-000000000001', 50);
  perform pg_temp.comprobar((a ->> 'ventas_usd')::numeric = 5028, 'arqueo de caja: ' || (a ->> 'ventas_usd'));
  perform pg_temp.comprobar((a ->> 'total_pedidos')::integer = 2506, 'pedidos del arqueo: ' || (a ->> 'total_pedidos'));

  foreach tipo_v in array array['pagos','pedidos','turnos','gastos','facturas','proveedores','auditoria'] loop
    cursor_v := null;
    total := 0;
    suma := 0;
    ids := array[]::text[];
    loop
      page := public.reporte_detalle(
        tipo_v,
        case when tipo_v = 'auditoria' then null else '2026-11-10'::date end,
        case when tipo_v = 'auditoria' then null else '2026-11-10'::date end,
        cursor_v,
        case when tipo_v = 'auditoria' then 400 else 500 end
      );
      for fila in select value from jsonb_array_elements(page -> 'rows') loop
        total := total + 1;
        ids := array_append(ids, fila ->> 'id');
        if tipo_v in ('pagos') then suma := suma + (fila ->> 'monto_usd')::numeric; end if;
        if tipo_v = 'pedidos' then suma := suma + (fila ->> 'neto_periodo_usd')::numeric; end if;
      end loop;
      cursor_v := nullif(page -> 'next', 'null'::jsonb);
      exit when cursor_v is null;
      -- La auditoría masiva es suficiente con las primeras páginas.
      exit when tipo_v = 'auditoria' and total >= 1200;
    end loop;

    select count(distinct x) into unicos from unnest(ids) x;
    perform pg_temp.comprobar(total = unicos, 'sin duplicados en ' || tipo_v);

    if tipo_v = 'pagos' then
      perform pg_temp.comprobar(total = 2508 and suma = 5026, format('detalle de pagos: %s filas, suma %s', total, suma));
    elsif tipo_v = 'pedidos' then
      perform pg_temp.comprobar(total = 2505 and suma = 5026, format('detalle de pedidos: %s filas, suma %s', total, suma));
    elsif tipo_v = 'gastos' then
      perform pg_temp.comprobar(total = 1208, 'detalle de gastos: ' || total);
    elsif tipo_v in ('turnos','facturas','proveedores') then
      perform pg_temp.comprobar(total >= 1, 'detalle de ' || tipo_v);
    elsif tipo_v = 'auditoria' then
      perform pg_temp.comprobar(total = 1200, 'detalle de auditoría');
    end if;
  end loop;
end $$;

reset role;

-- Una diferencia real entre el pedido y el libro debe quedar señalada.
insert into public.pagos (pedido_id, pedido_codigo, tipo, metodo_pago, moneda, importe, monto_usd, origen, created_at)
values ('36000000-0000-4000-8000-00000000000a', 'RT-A', 'cobro', 'efectivo_usd', 'USD', 1, 1,
        'caja', '2026-11-10 13:00:00-04');

do $$
declare
  c jsonb := public.reporte_ventas('2026-11-10', '2026-11-10') -> 'conciliacion';
  f record;
begin
  perform pg_temp.comprobar((c ->> 'no_explicada_usd')::numeric = 1, 'detecta diferencia no explicada');
  perform pg_temp.comprobar((c ->> 'pedidos_con_diferencia')::integer = 1, 'detecta pedido con diferencia');

  for f in
    select p.oid, p.proname, p.proconfig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('reporte_numero','reporte_monto_bs','reporte_ventas','reporte_contabilidad','reporte_detalle')
  loop
    perform pg_temp.comprobar(not has_function_privilege('anon', f.oid, 'execute'), 'anon sin permiso: ' || f.proname);
    perform pg_temp.comprobar(not has_function_privilege('authenticated', f.oid, 'execute'), 'authenticated sin permiso: ' || f.proname);
    perform pg_temp.comprobar(has_function_privilege('service_role', f.oid, 'execute'), 'service_role con permiso: ' || f.proname);
    perform pg_temp.comprobar(
      exists (select 1 from unnest(f.proconfig) x where x like 'search_path=%'),
      'search_path fijo: ' || f.proname
    );
  end loop;
end $$;

rollback;
