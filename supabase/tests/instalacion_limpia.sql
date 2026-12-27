-- Circuito completo de un negocio nuevo. Se ejecuta sobre una instalación limpia desechable.
begin;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);

create function pg_temp.verificar(p_ok boolean, p_mensaje text) returns void
language plpgsql as $$
begin
  if p_ok is distinct from true then raise exception 'Prueba fallida: %', p_mensaje; end if;
end $$;

do $$
declare
  gm uuid := gen_random_uuid();
  cajero uuid := gen_random_uuid();
  imp jsonb;
  repetida jsonb;
  pedido jsonb;
  real_pedido jsonb;
  v_item text;
  v_turno uuid;
  v_turno_real uuid;
  fallo boolean;
  confirmaciones jsonb := '{"pagos":true,"whatsapp":true,"horarios":true,"entrega":true}';
  filas jsonb := '[{"titulo":"Pizza margarita","categoria":"Pizzas","precio":8.5,"stock":5,"disponible":true}]';
begin
  perform pg_temp.verificar((select modo = 'clean' and publicado_at is null from public.instalacion), 'negocio nuevo sin publicar');
  perform pg_temp.verificar(not exists(select 1 from public.items), 'catálogo inicial vacío');
  perform pg_temp.verificar((select version_app is not null from public.instalacion), 'versión registrada');

  insert into auth.users(id, email) values (gm, 'dueno-' || gm || '@example.com'), (cajero, 'caja-' || cajero || '@example.com');
  insert into public.profiles(user_id, role, display_name) values (gm, 'gm', 'Dueño'), (cajero, 'recepcion', 'Caja')
    on conflict (user_id) do update set role = excluded.role;

  fallo := false;
  begin
    perform public.ops_ejecutar('crear_pedido_web',
      '{"row":{"codigo":"PIZZ-0000","items_json":[],"total_estimado":1,"estado":"nuevo","canal":"web"}}', null);
  exception when others then fallo := true;
  end;
  perform pg_temp.verificar(fallo, 'pedido público bloqueado antes de publicar');

  fallo := false;
  begin
    perform public.instalacion_publicar(gm, confirmaciones, null);
  exception when others then fallo := true;
  end;
  perform pg_temp.verificar(fallo, 'no se publica sin configuración');

  fallo := false;
  begin
    perform public.catalogo_importar(cajero, filas, 'importacion-cajero', 'h');
  exception when others then fallo := true;
  end;
  perform pg_temp.verificar(fallo, 'solo el administrador importa');

  imp := public.catalogo_importar(gm, filas, 'importacion-0001', 'h1');
  repetida := public.catalogo_importar(gm, filas, 'importacion-0001', 'h1');
  perform pg_temp.verificar(imp = repetida, 'importación idempotente');
  v_item := imp -> 'ids' ->> 0;
  perform pg_temp.verificar(v_item like 'p-%', 'identificador independiente');

  perform public.instalacion_guardar(gm, '{
    "contenido":{"brand.nombre":"Pizza Norte","brand.whatsapp":"0414-1112233","ops.horario":"Mo-Su 09:00-22:00",
      "ops.delivery_local":"1","ops.delivery_externo":"0","ops.pickup":"1"},
    "zonas":[{"nombre":"Norte","costo_usd":2}]
  }');
  insert into public.metodos_pago(tipo, nombre, moneda, datos_json, activo)
  values ('efectivo_usd', 'Efectivo USD', 'USD', '{}', true);

  fallo := false;
  begin
    perform public.instalacion_publicar(gm, '{"pagos":true,"whatsapp":true,"horarios":true}', null);
  exception when others then fallo := true;
  end;
  perform pg_temp.verificar(fallo, 'se requieren todas las confirmaciones');

  insert into public.caja_turnos(estado, fondo_usd) values ('abierto', 0) returning id into v_turno;
  perform pg_temp.verificar((select es_prueba from public.caja_turnos where id = v_turno), 'turno previo marcado como prueba');

  pedido := public.ops_ejecutar('crear_pedido_pos', jsonb_build_object(
    'row', jsonb_build_object(
      'codigo', 'PIZZ-0001',
      'items_json', jsonb_build_array(jsonb_build_object('id', v_item, 'qty', 2, 'price', 8.5)),
      'total_estimado', 17, 'estado', 'en_preparacion', 'canal', 'pos', 'tipo', 'local')), gm);
  perform pg_temp.verificar((select es_prueba from public.pedidos where id = (pedido ->> 'id')::uuid), 'pedido previo marcado como prueba');

  perform public.ops_ejecutar('actualizar_pedido',
    jsonb_build_object('id', pedido ->> 'id', 'patch', jsonb_build_object('estado', 'listo')), gm);
  perform public.ops_ejecutar('cobrar', jsonb_build_object(
    'metodo_pago', 'efectivo_usd',
    'pedidos', jsonb_build_array(jsonb_build_object('id', pedido ->> 'id', 'patch', '{}'::jsonb))), gm);
  perform public.ops_ejecutar('actualizar_pedido',
    jsonb_build_object('id', pedido ->> 'id', 'patch', jsonb_build_object('estado', 'entregado')), gm);
  perform public.ops_ejecutar('cerrar_caja', jsonb_build_object(
    'turno_id', v_turno, 'tasa', 40, 'nombre', 'Dueño', 'contado', '{"efectivo_usd":17}'::jsonb), gm);
  perform pg_temp.verificar((select estado = 'cerrado' from public.caja_turnos where id = v_turno), 'cierre de caja de prueba');

  perform public.instalacion_publicar(gm, confirmaciones, public.instalacion_configuracion());
  perform pg_temp.verificar((select publicado_at is not null from public.instalacion), 'negocio publicado');

  insert into public.caja_turnos(estado, fondo_usd) values ('abierto', 0) returning id into v_turno_real;
  perform pg_temp.verificar((select not es_prueba from public.caja_turnos where id = v_turno_real), 'turno real');
  real_pedido := public.ops_ejecutar('crear_pedido_web', jsonb_build_object(
    'row', jsonb_build_object(
      'codigo', 'PIZZ-0002',
      'items_json', jsonb_build_array(jsonb_build_object('id', v_item, 'qty', 1, 'price', 8.5)),
      'total_estimado', 8.5, 'estado', 'nuevo', 'canal', 'web')), null);
  perform pg_temp.verificar((select not es_prueba from public.pedidos where id = (real_pedido ->> 'id')::uuid), 'pedido real');

  fallo := false;
  begin
    perform public.instalacion_limpiar_pruebas(gm, array[(pedido ->> 'id')::uuid, (real_pedido ->> 'id')::uuid], array[v_turno]);
  exception when others then fallo := true;
  end;
  perform pg_temp.verificar(fallo, 'la limpieza rechaza una selección con pedidos reales');
  perform pg_temp.verificar((select count(*) = 2 from public.pedidos), 'ningún pedido se borró');

  fallo := false;
  begin
    perform public.ops_limpiar_pedidos_prueba(true);
  exception when others then fallo := true;
  end;
  perform pg_temp.verificar(fallo, 'restablecimiento general bloqueado');

  perform pg_temp.verificar((select stock = 3 from public.items where id = v_item), 'el pedido de prueba descuenta inventario');

  perform public.instalacion_limpiar_pruebas(gm, array[(pedido ->> 'id')::uuid], array[v_turno]);
  perform pg_temp.verificar(not exists(select 1 from public.pedidos where es_prueba), 'pedido de prueba borrado');
  perform pg_temp.verificar(exists(select 1 from public.pedidos where id = (real_pedido ->> 'id')::uuid), 'pedido real conservado');
  perform pg_temp.verificar(exists(select 1 from public.caja_turnos where id = v_turno_real), 'turno real conservado');
  perform pg_temp.verificar((select stock = 5 from public.items where id = v_item), 'inventario de prueba devuelto');

  perform pg_temp.verificar(not has_function_privilege('anon', 'public.instalacion_publicar(uuid,jsonb,jsonb)', 'execute'), 'anon no publica');
  perform pg_temp.verificar(not has_function_privilege('authenticated', 'public.instalacion_limpiar_pruebas(uuid,uuid[],uuid[])', 'execute'), 'authenticated no limpia');
  perform pg_temp.verificar(not has_function_privilege('authenticated', 'public.instalacion_guardar(uuid,jsonb)', 'execute'), 'authenticated no configura directamente');
  perform pg_temp.verificar(not has_function_privilege('service_role', 'public.instalacion_inicializar(text,text,text,text,text,text,text,jsonb)', 'execute'), 'solo el instalador inicializa');
end $$;

rollback;
