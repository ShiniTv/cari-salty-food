-- Comprueba que las políticas de carga evalúan el rol una vez y que el arqueo
-- y los parches conservan el resultado anterior.
begin;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);

create function pg_temp.verificar(p_ok boolean, p_mensaje text) returns void
language plpgsql as $$
begin
  if p_ok is distinct from true then raise exception 'Prueba fallida: %', p_mensaje; end if;
end $$;

do $$
declare
  v_qual text;
  v_id uuid;
  v_item text := 'e2e-rls-libre';
  v_turno uuid;
  v_arqueo jsonb;
begin
  select qual into v_qual from pg_policies
   where schemaname = 'public' and tablename = 'pedidos' and policyname = 'pedidos_staff_read';
  perform pg_temp.verificar(v_qual ~* 'select', 'pedidos_staff_read evalúa el rol una vez por consulta');

  select qual into v_qual from pg_policies
   where schemaname = 'public' and tablename = 'pagos' and policyname = 'pagos_staff_read';
  perform pg_temp.verificar(v_qual ~* 'select', 'pagos_staff_read evalúa el rol una vez por consulta');

  perform pg_temp.verificar(
    (select prosrc from pg_proc where proname = 'ops_aplicar_patch' and pronamespace = 'public'::regnamespace) !~ 'id::text',
    'ops_aplicar_patch usa la clave primaria'
  );

  insert into public.items(id, categoria, titulo, precio, stock)
  select v_item, id, 'Sin control', 4, null from public.categorias order by id limit 1;
  if not found then
    insert into public.categorias(id, nombre) values ('e2e-rls', 'Prueba');
    insert into public.items(id, categoria, titulo, precio, stock)
    values (v_item, 'e2e-rls', 'Sin control', 4, null);
  end if;

  v_id := (public.ops_ejecutar(
    'crear_pedido_pos',
    jsonb_build_object('row', jsonb_build_object(
      'codigo', 'E2E-RLS1',
      'items_json', jsonb_build_array(jsonb_build_object('id', v_item, 'qty', 1, 'price', 4)),
      'total_estimado', 4,
      'estado', 'en_preparacion',
      'canal', 'pos',
      'tipo', 'pickup'
    )),
    null, 'e2e-rls-create', 'hash-rls'
  ) ->> 'id')::uuid;
  perform pg_temp.verificar((select stock is null from public.items where id = v_item), 'un producto sin control de stock no cambia de existencias');
  perform pg_temp.verificar((select stock_reservado from public.pedidos where id = v_id), 'el pedido queda marcado como reservado');

  perform public.ops_ejecutar(
    'actualizar_pedido',
    jsonb_build_object('id', v_id, 'patch', jsonb_build_object('estado', 'listo')),
    null, 'e2e-rls-patch', 'hash-patch'
  );
  perform pg_temp.verificar((select estado = 'listo' from public.pedidos where id = v_id), 'el parche actualiza el pedido por id');

  insert into public.caja_turnos(estado, fondo_usd, fondo_ves) values ('abierto', 5, 100) returning id into v_turno;
  insert into public.pagos(organizacion_id, pedido_id, pedido_codigo, tipo, metodo_pago, moneda, importe, tasa, monto_usd, turno_id, origen)
  values
    ('00000000-0000-4000-8000-000000000001', v_id, 'E2E-RLS1', 'cobro', 'efectivo_usd', 'USD', 4, null, 4, v_turno, 'pos'),
    ('00000000-0000-4000-8000-000000000001', v_id, 'E2E-RLS1', 'cobro', 'efectivo_ves', 'VES', 200, 50, 4, v_turno, 'pos');

  v_arqueo := public.ops_arqueo(v_turno, 50);
  perform pg_temp.verificar((v_arqueo ->> 'ventas_usd')::numeric = 8, 'el arqueo suma las ventas del turno');
  perform pg_temp.verificar((v_arqueo -> 'esperado_map' ->> 'efectivo_usd')::numeric = 9, 'el arqueo suma el fondo en dólares');
  perform pg_temp.verificar((v_arqueo -> 'esperado_map' ->> 'efectivo_ves')::numeric = 300, 'el arqueo suma el fondo y el efectivo en bolívares');
  perform pg_temp.verificar((v_arqueo ->> 'total_pedidos')::integer = 1, 'el arqueo cuenta el pedido una vez');
end $$;

rollback;
