-- Pruebas transaccionales de pagos, auditoría, inventario e idempotencia.
begin;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);

create function pg_temp.verificar(p_ok boolean, p_mensaje text) returns void
language plpgsql as $$
begin
  if p_ok is distinct from true then raise exception 'Prueba fallida: %', p_mensaje; end if;
end $$;

insert into public.items(id, categoria, titulo, precio, stock)
values ('e2e-sql-item', 'burgers', 'Prueba SQL', 10, 5);

do $$
declare
  a jsonb;
  b jsonb;
  v_id uuid;
  v_turno uuid;
  v_arqueo jsonb;
  v_fallo boolean;
begin
  a := public.ops_ejecutar('crear_pedido_web',
    '{"row":{"codigo":"E2E-SQL1","items_json":[{"id":"e2e-sql-item","qty":2}],"total_estimado":20,"estado":"en_preparacion","canal":"web"}}',
    null, 'e2e-sql-create-1', 'hash1');
  b := public.ops_ejecutar('crear_pedido_web',
    '{"row":{"codigo":"E2E-SQL1","items_json":[{"id":"e2e-sql-item","qty":2}],"total_estimado":20,"estado":"en_preparacion","canal":"web"}}',
    null, 'e2e-sql-create-1', 'hash1');
  perform pg_temp.verificar(a = b, 'el reintento devuelve la respuesta anterior');
  v_id := (a ->> 'id')::uuid;
  perform pg_temp.verificar((select stock = 3 from public.items where id = 'e2e-sql-item'), 'el stock se descuenta una sola vez');

  v_fallo := false;
  begin
    perform public.ops_ejecutar('crear_pedido_web', '{"row":{}}', null, 'e2e-sql-create-1', 'otro');
  exception when others then v_fallo := true;
  end;
  perform pg_temp.verificar(v_fallo, 'la misma clave con otros datos se rechaza');

  -- Cobro sin turno abierto.
  perform public.ops_ejecutar('cobrar', jsonb_build_object(
    'metodo_pago', 'otro',
    'pedidos', jsonb_build_array(jsonb_build_object('id', v_id, 'esperado', jsonb_build_object('total_estimado', 20), 'patch', '{}'::jsonb)),
    'partes', '[{"metodo_pago":"efectivo_usd","monto_usd":12},{"metodo_pago":"pago_movil","monto_usd":8}]'::jsonb
  ), null, 'e2e-sql-pay-1', 'pay1');
  perform pg_temp.verificar((select count(*) = 2 and sum(monto_usd) = 20 from public.pagos where pedido_id = v_id), 'pago mixto registrado');

  insert into public.caja_turnos(estado, fondo_usd) values ('abierto', 5) returning id into v_turno;
  v_arqueo := public.ops_arqueo(v_turno, 40);
  perform pg_temp.verificar((v_arqueo ->> 'ventas_usd')::numeric = 20, 'el siguiente turno incorpora cobros anteriores');

  v_fallo := false;
  begin
    perform public.ops_ejecutar('editar_item', '{"item_id":"e2e-sql-item","patch":{},"stock":9,"stock_anterior":5}');
  exception when others then v_fallo := true;
  end;
  perform pg_temp.verificar(v_fallo, 'no se sobrescribe un stock que cambió');

  perform public.ops_ejecutar('editar_item', '{"item_id":"e2e-sql-item","patch":{"precio":11}}');
  perform pg_temp.verificar((select stock = 3 and precio = 11 from public.items where id = 'e2e-sql-item'), 'editar precio conserva el stock');

  perform public.ops_ejecutar('anular', '{"codigo":"E2E-SQL1","devolver":true}', null, 'e2e-sql-cancel-1', 'cancel1');
  perform pg_temp.verificar((select sum(monto_usd) = 0 and count(*) = 4 from public.pagos where pedido_id = v_id), 'la devolución conserva los movimientos');
  perform pg_temp.verificar((select anulado_at is not null and estado = 'cancelado' from public.pedidos where id = v_id), 'el pedido anulado se conserva');
  perform pg_temp.verificar((select stock = 5 from public.items where id = 'e2e-sql-item'), 'la anulación repone el stock');

  perform public.ops_ejecutar('stock', '{"item_id":"e2e-sql-item","delta":-1,"motivo":"merma"}', null, 'e2e-sql-stock-1', 'stock1');
  perform public.ops_ejecutar('stock', '{"item_id":"e2e-sql-item","delta":-1,"motivo":"merma"}', null, 'e2e-sql-stock-1', 'stock1');
  perform pg_temp.verificar((select stock = 4 from public.items where id = 'e2e-sql-item'), 'ajuste de inventario idempotente');

  perform public.ops_ejecutar('cerrar_caja', jsonb_build_object(
    'turno_id', v_turno, 'tasa', 40, 'nombre', 'Prueba', 'contado', '{"efectivo_usd":5}'::jsonb));
  perform pg_temp.verificar((select estado = 'cerrado' from public.caja_turnos where id = v_turno), 'cierre de caja');

  perform pg_temp.verificar(exists(select 1 from public.auditoria where tabla = 'items' and registro_id = 'e2e-sql-item' and cambios ? 'precio'), 'cambio de precio auditado');

  v_fallo := false;
  begin
    delete from public.pagos where pedido_id = v_id;
  exception when others then v_fallo := true;
  end;
  perform pg_temp.verificar(v_fallo, 'el registro de pagos es de solo agregado');

  perform pg_temp.verificar(not has_function_privilege('anon', 'public.ops_ejecutar(text,jsonb,uuid,text,text)', 'execute'), 'anon no ejecuta operaciones');
  perform pg_temp.verificar(not has_function_privilege('authenticated', 'public.ops_ejecutar(text,jsonb,uuid,text,text)', 'execute'), 'authenticated no ejecuta operaciones');
end $$;

rollback;
