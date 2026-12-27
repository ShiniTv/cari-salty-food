-- Operaciones atómicas e idempotentes. Solo el servidor puede ejecutarlas.
begin;

create or replace function public.reservar_stock_pedido(p_pedido_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  ped public.pedidos%rowtype;
  linea record;
  actual integer;
begin
  select * into ped from public.pedidos where id = p_pedido_id for update;
  if not found or ped.stock_reservado then
    return;
  end if;

  for linea in
    select item_id, sum(qty)::integer as qty
    from public.pedido_stock_lineas(ped.items_json)
    group by item_id
    order by item_id
  loop
    select stock into actual from public.items where id = linea.item_id for update;
    if not found then
      raise exception 'Ítem no válido: %', linea.item_id;
    end if;
    if actual is not null and actual < linea.qty then
      raise exception 'Sin stock suficiente';
    end if;
    if actual is not null then
      perform set_config('app.stock_registrado', '1', true);
      update public.items set stock = actual - linea.qty, updated_at = now() where id = linea.item_id;
      perform set_config('app.stock_registrado', '', true);
      insert into public.stock_movimientos (item_id, delta, motivo, pedido_id)
      values (linea.item_id, -linea.qty, 'reserva', p_pedido_id);
      perform public.sync_item_disponible(linea.item_id);
    end if;
  end loop;

  update public.pedidos set stock_reservado = true where id = p_pedido_id;
end;
$$;

create or replace function public.liberar_stock_pedido(p_pedido_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  ped public.pedidos%rowtype;
  linea record;
  actual integer;
begin
  select * into ped from public.pedidos where id = p_pedido_id for update;
  if not found or not ped.stock_reservado then
    return;
  end if;
  if ped.estado = 'entregado' then
    return;
  end if;

  for linea in
    select item_id, sum(qty)::integer as qty
    from public.pedido_stock_lineas(ped.items_json)
    group by item_id
    order by item_id
  loop
    select stock into actual from public.items where id = linea.item_id for update;
    if found and actual is not null then
      perform set_config('app.stock_registrado', '1', true);
      update public.items set stock = actual + linea.qty, updated_at = now() where id = linea.item_id;
      perform set_config('app.stock_registrado', '', true);
      insert into public.stock_movimientos (item_id, delta, motivo, pedido_id)
      values (linea.item_id, linea.qty, 'reposicion', p_pedido_id);
      perform public.sync_item_disponible(linea.item_id);
    end if;
  end loop;

  update public.pedidos set stock_reservado = false where id = p_pedido_id;
end;
$$;

create or replace function public.reponer_stock_borrado(p_items jsonb, p_pedido_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  linea record;
  actual integer;
begin
  for linea in
    select item_id, sum(qty)::integer as qty
    from public.pedido_stock_lineas(p_items)
    group by item_id
    order by item_id
  loop
    select stock into actual from public.items where id = linea.item_id for update;
    if found and actual is not null then
      perform set_config('app.stock_registrado', '1', true);
      update public.items set stock = actual + linea.qty, updated_at = now() where id = linea.item_id;
      perform set_config('app.stock_registrado', '', true);
      insert into public.stock_movimientos (item_id, delta, motivo, pedido_id)
      values (linea.item_id, linea.qty, 'reposicion', p_pedido_id);
      perform public.sync_item_disponible(linea.item_id);
    end if;
  end loop;
end;
$$;


-- Liberar el cupón una sola vez cuando se cancela el pedido.
create or replace function public.ops_pedido_cupon_cancelado()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.estado in ('cancelado','no_disponible')
     and old.estado not in ('cancelado','no_disponible')
     and old.cupon_codigo is not null then
    update public.cupones
       set usos_actuales = greatest(0, usos_actuales - 1)
     where codigo = old.cupon_codigo;
  end if;
  return null;
end;
$$;
create trigger pedidos_zz_cupon_cancelado
after update of estado on public.pedidos
for each row execute function public.ops_pedido_cupon_cancelado();

create or replace function public.ops_idempotencia_leer(
  p_operacion text, p_actor uuid, p_clave text, p_hash text
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v public.operaciones_idempotentes%rowtype;
begin
  if p_clave is null then return null; end if;
  select * into v from public.operaciones_idempotentes
   where organizacion_id = '00000000-0000-4000-8000-000000000001'
     and operacion = p_operacion
     and actor = coalesce(p_actor::text, 'publico')
     and clave = p_clave;
  if not found then return null; end if;
  if v.solicitud_hash is distinct from p_hash then
    perform public.ops_error('La clave de idempotencia ya se usó con otros datos', 409);
  end if;
  return v.respuesta;
end;
$$;

create view public.pagos_con_turno with (security_invoker = true) as
select g.*, coalesce(g.turno_id, d.turno_id) as turno_efectivo_id
from public.pagos g
left join public.pagos_turno_diferido d on d.pago_id = g.id;
revoke all on public.pagos_con_turno from public, anon, authenticated;
grant select on public.pagos_con_turno to service_role;

create or replace function public.ops_arqueo(p_turno_id uuid, p_tasa numeric)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  t public.caja_turnos%rowtype;
  v_tasa numeric := case when p_tasa > 0 then p_tasa else null end;
  v_metodos text[] := array['efectivo_usd','efectivo_ves','pago_movil','transferencia','tarjeta','binance','zelle','otro'];
  v_labels text[] := array['Efectivo USD','Efectivo Bs','Pago Móvil','Transferencia','Tarjeta','Binance Pay','Zelle','Otro'];
  v_map jsonb := '{}'::jsonb;
  v_lines jsonb := '[]'::jsonb;
  v_m text;
  v_sum numeric;
  v_count integer;
  v_usd numeric;
  v_total numeric := 0;
  v_ventas numeric;
  v_pedidos integer;
begin
  select * into t from public.caja_turnos where id = p_turno_id;
  if not found then perform public.ops_error('Turno no encontrado', 404); end if;

  select coalesce(sum(g.monto_usd), 0),
         count(distinct g.pedido_id) filter (where g.tipo = 'cobro')
    into v_ventas, v_pedidos
    from public.pagos_con_turno g
   where g.turno_efectivo_id = t.id and g.monto_usd <> 0;

  for i in 1..array_length(v_metodos, 1) loop
    v_m := v_metodos[i];
    select
      coalesce(sum(
        case when v_m = 'efectivo_ves' then
          case when g.moneda = 'VES' then g.importe
               when v_tasa is not null then round(g.monto_usd * v_tasa, 2)
               else 0 end
        else g.monto_usd end
      ), 0),
      count(*) filter (where g.tipo = 'cobro')
      into v_sum, v_count
      from public.pagos_con_turno g
     where g.turno_efectivo_id = t.id
       and g.monto_usd <> 0
       and (case
              when g.metodo_pago is null or g.metodo_pago = '' or g.metodo_pago = 'efectivo' then 'efectivo_usd'
              when g.metodo_pago = any(v_metodos) then g.metodo_pago
              else 'otro'
            end) = v_m;

    if v_m = 'efectivo_usd' then v_sum := v_sum + round(greatest(0, t.fondo_usd), 2); end if;
    if v_m = 'efectivo_ves' then v_sum := v_sum + round(greatest(0, t.fondo_ves), 2); end if;
    v_sum := round(v_sum, 2);
    v_usd := case when v_m = 'efectivo_ves'
                  then case when v_tasa is not null then round(v_sum / v_tasa, 2) else 0 end
                  else v_sum end;
    v_total := v_total + v_usd;
    v_map := v_map || jsonb_build_object(v_m, v_sum);
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'metodo', v_m, 'label', v_labels[i],
      'moneda', case when v_m = 'efectivo_ves' then 'VES' else 'USD' end,
      'esperado', v_sum, 'esperado_usd', v_usd, 'count', v_count
    ));
  end loop;

  return jsonb_build_object(
    'lines', v_lines, 'esperado_map', v_map, 'total_pedidos', v_pedidos,
    'ventas_usd', round(v_ventas, 2), 'total_esperado_usd', round(v_total, 2)
  );
end;
$$;

create or replace function public.ops_verificar_esperado(p_actual jsonb, p_esperado jsonb, p_tabla regclass)
returns void language plpgsql stable set search_path = public as $$
declare
  k text;
  v_norm jsonb;
begin
  if p_esperado is null or p_esperado = 'null'::jsonb then return; end if;
  execute format('select to_jsonb(jsonb_populate_record(null::%s, $1))', p_tabla)
    into v_norm using p_esperado;
  for k in select jsonb_object_keys(p_esperado) loop
    if (p_actual -> k) is distinct from (v_norm -> k) then
      perform public.ops_error('El registro cambió mientras se procesaba. Actualizá e intentá de nuevo.', 409);
    end if;
  end loop;
end;
$$;

create or replace function public.ops_aplicar_patch(
  p_tabla regclass, p_id text, p_patch jsonb, p_permitidos text[]
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_cols text;
begin
  if p_patch is null or p_patch = '{}'::jsonb then return; end if;
  if exists (select 1 from jsonb_object_keys(p_patch) k where not (k = any(p_permitidos))) then
    perform public.ops_error('Campo no permitido', 400);
  end if;
  select string_agg(format('%I', k), ', ' order by k) into v_cols from jsonb_object_keys(p_patch) k;
  execute format(
    'update %1$s set (%2$s) = (select %2$s from jsonb_populate_record(null::%1$s, $1)) where id::text = $2',
    p_tabla, v_cols
  ) using p_patch, p_id;
end;
$$;

create or replace function public.ops_ejecutar(
  p_operacion text,
  p_datos jsonb,
  p_actor uuid default null,
  p_clave text default null,
  p_hash text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_prev jsonb;
  v_res jsonb;
  v_row jsonb;
  v_cols text;
  v_ped public.pedidos%rowtype;
  v_item public.items%rowtype;
  v_turno public.caja_turnos%rowtype;
  v_id uuid;
  v_codigo text;
  v_cliente uuid;
  v_tel text;
  v_entry jsonb;
  v_ids uuid[];
  v_count integer;
  v_now timestamptz := now();
  v_patch jsonb;
  v_next integer;
  v_delta integer;
  v_arqueo jsonb;
  v_tasa numeric;
  v_contado numeric := 0;
  v_m text;
  v_partes jsonb := '[]'::jsonb;
  v_parte jsonb;
  v_restante numeric;
  v_asignar numeric;
  v_partes_restantes jsonb := '[]'::jsonb;
  v_total numeric;
  v_suma numeric;
  v_metodos text[];
  v_metodo text;
  v_primero public.pedidos%rowtype;
  v_patch_item jsonb;
begin
  if p_clave is not null then
    if char_length(p_clave) < 8 or char_length(p_clave) > 128 or p_hash is null then
      perform public.ops_error('Clave de idempotencia inválida', 400);
    end if;
    perform pg_advisory_xact_lock(hashtextextended(
      p_operacion || ':' || coalesce(p_actor::text, 'publico') || ':' || p_clave, 742002));
    v_prev := public.ops_idempotencia_leer(p_operacion, p_actor, p_clave, p_hash);
    if v_prev is not null then return v_prev; end if;
  end if;

  perform public.ops_lock_caja(p_operacion = 'cerrar_caja');
  perform set_config('app.actor_id', coalesce(p_actor::text, ''), true);
  perform set_config('app.actor_tipo', case when p_actor is not null then 'staff' else 'cliente' end, true);

  if p_operacion in ('crear_pedido_web', 'crear_pedido_pos') then
    v_row := p_datos -> 'row';

    if exists (
      select 1 from jsonb_object_keys(v_row) k
      where not exists (
        select 1 from pg_attribute a
        where a.attrelid = 'public.pedidos'::regclass and a.attnum > 0
          and not a.attisdropped and a.attname = k
      )
    ) then
      perform public.ops_error('Campo de pedido desconocido', 400);
    end if;

    select string_agg(format('%I', k), ', ' order by k) into v_cols from jsonb_object_keys(v_row) k;
    if p_operacion = 'crear_pedido_pos' then
      perform set_config('app.pago_origen', 'pos', true);
    end if;
    execute format(
      'insert into public.pedidos (%1$s) select %1$s from jsonb_populate_record(null::public.pedidos, $1) returning id, codigo',
      v_cols
    ) into v_id, v_codigo using v_row;

    if nullif(p_datos ->> 'cupon_id', '') is not null then
      if not public.redeem_cupon((p_datos ->> 'cupon_id')::uuid) then
        perform public.ops_error('Este cupón ya alcanzó su límite de usos o venció', 409);
      end if;
    end if;

    v_tel := nullif(p_datos ->> 'telefono_cliente', '');
    if v_tel is not null then
      insert into public.clientes(telefono, nombre)
      values (v_tel, nullif(trim(p_datos ->> 'nombre_cliente'), ''))
      on conflict (telefono) do nothing;
      select id into v_cliente from public.clientes where telefono = v_tel for update;
      if nullif(trim(p_datos ->> 'nombre_cliente'), '') is not null then
        update public.clientes set nombre = trim(p_datos ->> 'nombre_cliente')
         where id = v_cliente and coalesce(nombre, '') = '';
      end if;
      update public.pedidos set cliente_id = v_cliente where id = v_id;
    end if;

    v_res := coalesce(p_datos -> 'respuesta', '{}'::jsonb)
             || jsonb_build_object('ok', true, 'id', v_id, 'codigo', v_codigo);

  elsif p_operacion = 'cobrar' then
    select array_agg(distinct (e ->> 'id')::uuid order by (e ->> 'id')::uuid)
      into v_ids from jsonb_array_elements(p_datos -> 'pedidos') e;
    if v_ids is null then perform public.ops_error('Cobro inválido', 400); end if;

    perform 1 from public.pedidos where id = any(v_ids) order by id for update;
    select count(*) into v_count from public.pedidos where id = any(v_ids);
    if v_count <> array_length(v_ids, 1) then
      perform public.ops_error('Pedido no encontrado', 404);
    end if;

    for v_entry in select value from jsonb_array_elements(p_datos -> 'pedidos') loop
      select * into v_ped from public.pedidos where id = (v_entry ->> 'id')::uuid;
      if v_ped.pagado_at is not null then
        perform public.ops_error(v_ped.codigo || ' ya está cobrado', 409);
      end if;
      if v_ped.estado in ('cancelado','no_disponible') then
        perform public.ops_error(v_ped.codigo || ' ya no admite cobro', 409);
      end if;
      perform public.ops_verificar_esperado(to_jsonb(v_ped), v_entry -> 'esperado', 'public.pedidos');
    end loop;

    if array_length(v_ids, 1) > 1 then
      select * into v_primero from public.pedidos where id = v_ids[1];
      if v_primero.mesa_id is null or exists (
        select 1 from public.pedidos p where p.id = any(v_ids)
          and (p.mesa_id is distinct from v_primero.mesa_id or p.canal not in ('pos','salon','mesa'))
      ) then
        perform public.ops_error('Cobrar mesa pide rondas de la misma mesa', 400);
      end if;
    end if;

    v_tasa := nullif(p_datos ->> 'tasa', '')::numeric;

    if jsonb_typeof(p_datos -> 'partes') = 'array' then
      select coalesce(sum(total_estimado), 0) into v_total from public.pedidos where id = any(v_ids);
      select coalesce(sum((e ->> 'monto_usd')::numeric), 0) into v_suma
        from jsonb_array_elements(p_datos -> 'partes') e;
      if v_total <> v_suma then
        perform public.ops_error('La suma de los pagos no coincide con el total del pedido', 400);
      end if;
      v_partes_restantes := p_datos -> 'partes';

      -- Distribuir cada parte entre los pedidos del lote, en orden fijo.
      foreach v_id in array v_ids loop
        select total_estimado into v_restante from public.pedidos where id = v_id;
        for i in 0..jsonb_array_length(v_partes_restantes) - 1 loop
          exit when v_restante <= 0;
          v_parte := v_partes_restantes -> i;
          v_asignar := least(v_restante, (v_parte ->> 'monto_usd')::numeric);
          if v_asignar > 0 then
            v_partes := v_partes || jsonb_build_array(jsonb_build_object(
              'pedido_id', v_id,
              'metodo_pago', v_parte ->> 'metodo_pago',
              'monto_usd', v_asignar,
              'referencia', v_parte ->> 'referencia'
            ));
            v_restante := v_restante - v_asignar;
            v_partes_restantes := jsonb_set(
              v_partes_restantes, array[i::text, 'monto_usd'],
              to_jsonb((v_parte ->> 'monto_usd')::numeric - v_asignar)
            );
          end if;
        end loop;
        if v_restante <> 0 then
          perform public.ops_error('La suma de los pagos no coincide con el total del pedido', 400);
        end if;
      end loop;
      perform set_config('app.pagos_partes', v_partes::text, true);
    end if;

    perform set_config('app.tasa_cobro', coalesce(v_tasa::text, ''), true);
    perform set_config('app.pago_referencia', coalesce(p_datos ->> 'referencia', ''), true);

    v_res := jsonb_build_object('ok', true, 'cobrados', '[]'::jsonb);
    for v_entry in select value from jsonb_array_elements(p_datos -> 'pedidos') loop
      select * into v_ped from public.pedidos where id = (v_entry ->> 'id')::uuid;
      v_metodo := p_datos ->> 'metodo_pago';
      if jsonb_typeof(p_datos -> 'partes') = 'array' then
        select array_agg(distinct e ->> 'metodo_pago') into v_metodos
          from jsonb_array_elements(v_partes) e where (e ->> 'pedido_id')::uuid = v_ped.id;
        if coalesce(array_length(v_metodos, 1), 0) = 1 then v_metodo := v_metodos[1];
        elsif coalesce(array_length(v_metodos, 1), 0) > 1 then v_metodo := 'otro';
        end if;
      end if;

      perform set_config('app.pago_origen',
        case when v_ped.canal in ('web','mesa') then 'web' else 'caja' end, true);

      update public.pedidos
         set metodo_pago = v_metodo,
             pagado_at = v_now,
             estado = coalesce(v_entry -> 'patch' ->> 'estado', estado)
       where id = v_ped.id
       returning * into v_ped;

      v_res := jsonb_set(v_res, '{cobrados}', (v_res -> 'cobrados') || jsonb_build_array(
        jsonb_build_object('id', v_ped.id, 'codigo', v_ped.codigo, 'estado', v_ped.estado,
                           'metodo_pago', v_ped.metodo_pago, 'pagado_at', v_ped.pagado_at)
      ));
    end loop;

  elsif p_operacion = 'actualizar_pedido' then
    select * into v_ped from public.pedidos where id = (p_datos ->> 'id')::uuid for update;
    if not found then perform public.ops_error('Pedido no encontrado', 404); end if;
    perform public.ops_verificar_esperado(to_jsonb(v_ped), p_datos -> 'esperado', 'public.pedidos');
    v_patch := p_datos -> 'patch';
    if v_patch ->> 'estado' = 'pagado' and v_ped.pagado_at is null then
      perform public.ops_error('El cobro pasa por caja', 409);
    end if;
    perform set_config('app.devolver', case when coalesce((p_datos ->> 'devolver')::boolean, false) then '1' else '' end, true);
    perform public.ops_aplicar_patch(
      'public.pedidos', v_ped.id::text, v_patch,
      array['estado','motivo','ajuste_json','items_json','total_estimado','subtotal','descuento',
            'descuento_pct','costo_envio','total_bs','tasa_usd_ves','notas','tipo','retiro_tercero',
            'reparto_modo','repartidor_id','asignado_at','comprobante_url','comprobante_at',
            'pago_referencia','metodo_pago','metodo_pago_id','tasa_usdt_ves']
    );

    if jsonb_typeof(p_datos -> 'agotados') = 'array' then
      perform 1 from public.items
       where id in (select jsonb_array_elements_text(p_datos -> 'agotados'))
       order by id for update;
      update public.items set disponible = false, disponible_manual = false
       where id in (select jsonb_array_elements_text(p_datos -> 'agotados'));
    end if;

    select * into v_ped from public.pedidos where id = v_ped.id;
    v_res := jsonb_build_object('ok', true, 'pedido',
      jsonb_build_object('id', v_ped.id, 'codigo', v_ped.codigo, 'estado', v_ped.estado));
    if jsonb_typeof(p_datos -> 'respuesta') = 'object' then
      v_res := (p_datos -> 'respuesta') || v_res;
    end if;

  elsif p_operacion = 'anular' then
    select * into v_ped from public.pedidos where codigo = p_datos ->> 'codigo' for update;
    if not found then perform public.ops_error('Pedido no encontrado', 404); end if;
    if v_ped.anulado_at is null then
      perform set_config('app.devolver', case when coalesce((p_datos ->> 'devolver')::boolean, false) then '1' else '' end, true);
      update public.pedidos
         set estado = case when estado in ('cancelado','no_disponible') then estado else 'cancelado' end,
             motivo = coalesce(nullif(p_datos ->> 'motivo', ''), motivo, 'Anulado por el personal'),
             anulado_at = v_now,
             anulado_por = p_actor
       where id = v_ped.id;
      -- Si ya estaba cancelado, el cambio de estado no ocurre; permitir devolución posterior.
      if v_ped.estado in ('cancelado','no_disponible')
         and coalesce((p_datos ->> 'devolver')::boolean, false) then
        perform public.ops_revertir_pagos(v_ped.id, coalesce(nullif(p_datos ->> 'motivo', ''), 'Anulación del pedido'));
      end if;
    elsif coalesce((p_datos ->> 'devolver')::boolean, false) then
      perform public.ops_revertir_pagos(v_ped.id, coalesce(nullif(p_datos ->> 'motivo', ''), 'Anulación del pedido'));
    end if;
    v_res := jsonb_build_object('ok', true, 'codigo', v_ped.codigo, 'anulado', true);

  elsif p_operacion = 'devolver' then
    select * into v_ped from public.pedidos where id = (p_datos ->> 'id')::uuid for update;
    if not found then perform public.ops_error('Pedido no encontrado', 404); end if;
    if v_ped.estado not in ('cancelado','no_disponible') then
      perform public.ops_error('Cancelá el pedido antes de registrar la devolución', 409);
    end if;
    if not exists (
      select 1 from public.pagos g where g.pedido_id = v_ped.id and g.tipo = 'cobro'
        and not exists (select 1 from public.pagos r where r.pago_original_id = g.id)
    ) then
      perform public.ops_error('El pedido no tiene pagos pendientes de devolución', 409);
    end if;
    perform public.ops_revertir_pagos(v_ped.id, p_datos ->> 'motivo');
    v_res := jsonb_build_object('ok', true, 'codigo', v_ped.codigo);

  elsif p_operacion = 'stock' then
    select * into v_item from public.items where id = p_datos ->> 'item_id' for update;
    if not found then perform public.ops_error('Ítem no encontrado', 404); end if;
    if v_item.stock is null then perform public.ops_error('Ese ítem no tiene control de stock', 400); end if;
    v_delta := (p_datos ->> 'delta')::integer;
    if v_delta is null or v_delta = 0 then perform public.ops_error('Ajuste inválido', 400); end if;
    v_next := v_item.stock + v_delta;
    if v_next < 0 then perform public.ops_error('El stock no puede quedar negativo', 409); end if;
    perform set_config('app.stock_registrado', '1', true);
    update public.items
       set stock = v_next,
           disponible = coalesce(disponible_manual, true) and v_next > 0,
           updated_at = now()
     where id = v_item.id;
    perform set_config('app.stock_registrado', '', true);
    insert into public.stock_movimientos(item_id, delta, motivo, usuario_id)
    values (v_item.id, v_delta, p_datos ->> 'motivo', p_actor);
    v_res := jsonb_build_object('ok', true, 'stock', v_next);

  elsif p_operacion = 'editar_item' then
    select * into v_item from public.items where id = p_datos ->> 'item_id' for update;
    if not found then perform public.ops_error('Ítem no encontrado', 404); end if;
    v_patch_item := coalesce(p_datos -> 'patch', '{}'::jsonb);
    perform public.ops_aplicar_patch(
      'public.items', v_item.id, v_patch_item,
      array['titulo','descripcion','precio','categoria','disponible','disponible_manual',
            'destacado','nuevo','imagen_url','media_id','modificadores']
    );
    if p_datos ? 'stock' then
      if (p_datos ->> 'stock_anterior')::integer is distinct from v_item.stock then
        perform public.ops_error('El stock cambió mientras editabas el producto. Recargá e intentá de nuevo.', 409);
      end if;
      v_next := (p_datos ->> 'stock')::integer;
      if v_next < 0 then perform public.ops_error('El stock no puede quedar negativo', 409); end if;
      update public.items set stock = v_next where id = v_item.id;
    end if;
    update public.items set updated_at = now() where id = v_item.id returning * into v_item;
    v_res := jsonb_build_object('ok', true, 'stock', v_item.stock, 'disponible', v_item.disponible);

  elsif p_operacion = 'cerrar_caja' then
    select * into v_turno from public.caja_turnos
     where id = (p_datos ->> 'turno_id')::uuid and estado = 'abierto' for update;
    if not found then perform public.ops_error('El turno ya fue cerrado o no existe', 404); end if;
    v_tasa := coalesce(nullif(p_datos ->> 'tasa', '')::numeric, v_turno.tasa_bcv);
    v_arqueo := public.ops_arqueo(v_turno.id, v_tasa);
    foreach v_m in array array['efectivo_usd','efectivo_ves','pago_movil','transferencia','tarjeta','binance','zelle','otro'] loop
      if v_m = 'efectivo_ves' then
        if v_tasa > 0 then
          v_contado := v_contado + coalesce((p_datos -> 'contado' ->> v_m)::numeric, 0) / v_tasa;
        end if;
      else
        v_contado := v_contado + coalesce((p_datos -> 'contado' ->> v_m)::numeric, 0);
      end if;
    end loop;
    v_contado := round(v_contado, 2);
    update public.caja_turnos
       set estado = 'cerrado',
           cerrado_por = p_actor,
           cerrado_por_nombre = p_datos ->> 'nombre',
           cerrado_at = now(),
           esperado_json = v_arqueo -> 'esperado_map',
           contado_json = p_datos -> 'contado',
           total_esperado_usd = (v_arqueo ->> 'total_esperado_usd')::numeric,
           total_contado_usd = v_contado,
           diferencia_usd = round(v_contado - (v_arqueo ->> 'total_esperado_usd')::numeric, 2),
           tasa_bcv = v_tasa,
           notas = coalesce(p_datos ->> 'notas', v_turno.notas)
     where id = v_turno.id
     returning * into v_turno;
    v_res := jsonb_build_object('ok', true, 'turno', to_jsonb(v_turno), 'arqueo', v_arqueo);

  else
    perform public.ops_error('Operación desconocida', 400);
  end if;

  if p_clave is not null then
    insert into public.operaciones_idempotentes(operacion, clave, actor, solicitud_hash, respuesta)
    values (p_operacion, p_clave, coalesce(p_actor::text, 'publico'), p_hash, v_res);
  end if;

  perform set_config('app.actor_id', '', true);
  perform set_config('app.actor_tipo', '', true);
  perform set_config('app.pago_origen', '', true);
  perform set_config('app.pagos_partes', '', true);
  perform set_config('app.tasa_cobro', '', true);
  perform set_config('app.pago_referencia', '', true);
  perform set_config('app.devolver', '', true);
  return v_res;
end;
$$;

-- Restringir todas las funciones nuevas al servidor.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname like 'ops\_%'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- Los triggers de sentencias se ejecutan con los permisos de quien escribe.
grant execute on function public.ops_lock_caja(boolean) to anon, authenticated, service_role;

commit;
