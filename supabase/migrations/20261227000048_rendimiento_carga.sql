-- Rendimiento bajo carga: RLS evaluado una vez por consulta, parches por clave
-- primaria, stock sin bloquear productos sin existencias y arqueo en un solo recorrido.
-- Compatible con la versión anterior: no cambia columnas, permisos ni el resultado de las funciones.

begin;
set local lock_timeout = '10s';

-- ---------------------------------------------------------------------------
-- 1. Políticas: las funciones de rol se evalúan una vez, no fila por fila.
-- ---------------------------------------------------------------------------
alter policy auditoria_gm_read on public.auditoria
  using ((select public.is_gm()));

alter policy caja_turnos_staff_read on public.caja_turnos
  using ((select public.staff_role()) in ('gm', 'recepcion'));

alter policy cajas_miembros_read on public.cajas
  using (
    public.es_propietario_organizacion(organizacion_id)
    or exists (
      select 1 from public.membresias m
      where m.organizacion_id = cajas.organizacion_id
        and m.sucursal_id = cajas.sucursal_id
        and m.user_id = (select auth.uid())
        and m.activa
        and m.rol = 'recepcion'
        and public.puede_ver_sucursal(cajas.organizacion_id, cajas.sucursal_id)
    )
  );

alter policy categorias_gm_write on public.categorias
  using ((select public.is_gm())) with check ((select public.is_gm()));
alter policy categorias_gasto_gm_all on public.categorias_gasto
  using ((select public.is_gm())) with check ((select public.is_gm()));
alter policy clientes_staff_read on public.clientes
  using ((select public.staff_role()) in ('gm', 'recepcion'));
alter policy combo_componentes_gm_write on public.combo_componentes
  using ((select public.is_gm())) with check ((select public.is_gm()));
alter policy combos_gm_write on public.combos
  using ((select public.is_gm())) with check ((select public.is_gm()));
alter policy combos_public_read on public.combos
  using (disponible = true or (select public.is_gm()));
alter policy cupones_gm_all on public.cupones
  using ((select public.is_gm())) with check ((select public.is_gm()));
alter policy delivery_zonas_gm_all on public.delivery_zonas
  using ((select public.is_gm())) with check ((select public.is_gm()));
alter policy facturas_compra_gm_all on public.facturas_compra
  using ((select public.is_gm())) with check ((select public.is_gm()));
alter policy gastos_gm_all on public.gastos
  using ((select public.is_gm())) with check ((select public.is_gm()));
alter policy items_gm_write on public.items
  using ((select public.is_gm())) with check ((select public.is_gm()));
alter policy media_gm_write on public.media_assets
  using ((select public.is_gm())) with check ((select public.is_gm()));

alter policy membresias_propias_o_propietario_read on public.membresias
  using (user_id = (select auth.uid()) or public.es_propietario_organizacion(organizacion_id));

alter policy mesas_gm_all on public.mesas
  using ((select public.is_gm())) with check ((select public.is_gm()));
alter policy mesas_staff_read on public.mesas
  using ((select public.is_staff()));
alter policy metodos_pago_gm_all on public.metodos_pago
  using ((select public.is_gm())) with check ((select public.is_gm()));
alter policy pagos_staff_read on public.pagos
  using ((select public.staff_role()) in ('gm', 'recepcion'));
alter policy pagos_diferidos_staff_read on public.pagos_turno_diferido
  using ((select public.staff_role()) in ('gm', 'recepcion'));

alter policy pedidos_staff_read on public.pedidos
  using (
    (select public.is_staff())
    and (
      (select public.staff_role()) in ('gm', 'recepcion')
      or ((select public.staff_role()) = 'mesero' and tipo = 'local')
      or (
        (select public.staff_role()) = 'cocina'
        and estado in ('pagado', 'disponible', 'en_preparacion', 'listo')
        and created_at >= now() - interval '48 hours'
      )
    )
  );
alter policy pedidos_staff_update on public.pedidos
  using (
    (select public.is_staff())
    and ((select public.staff_role()) <> 'mesero' or tipo = 'local')
  )
  with check (
    (select public.is_staff())
    and ((select public.staff_role()) <> 'mesero' or tipo = 'local')
  );
alter policy pedidos_repartidor_read on public.pedidos
  using (
    (select public.staff_role()) = 'repartidor'
    and repartidor_id = (select auth.uid())
  );
alter policy pedidos_repartidor_update on public.pedidos
  using (
    (select public.staff_role()) = 'repartidor'
    and repartidor_id = (select auth.uid())
    and estado in ('listo', 'en_camino')
  )
  with check (
    (select public.staff_role()) = 'repartidor'
    and repartidor_id = (select auth.uid())
  );

alter policy profiles_gm_write on public.profiles
  using ((select public.is_gm())) with check ((select public.is_gm()));
alter policy profiles_self_read on public.profiles
  using (user_id = (select auth.uid()) or (select public.is_gm()));
alter policy promotions_gm_read_all on public.promotions
  using ((select public.is_gm()));
alter policy promotions_gm_write on public.promotions
  using ((select public.is_gm())) with check ((select public.is_gm()));
alter policy proveedores_gm_all on public.proveedores
  using ((select public.is_gm())) with check ((select public.is_gm()));
alter policy repartidor_ubicaciones_gm_delete on public.repartidor_ubicaciones
  using ((select public.is_gm()));
alter policy repartidor_ubicaciones_own_insert on public.repartidor_ubicaciones
  with check (user_id = (select auth.uid()) and (select public.staff_role()) = 'repartidor');
alter policy repartidor_ubicaciones_own_update on public.repartidor_ubicaciones
  using (user_id = (select auth.uid()) and (select public.staff_role()) = 'repartidor')
  with check (user_id = (select auth.uid()) and (select public.staff_role()) = 'repartidor');
alter policy repartidor_ubicaciones_read on public.repartidor_ubicaciones
  using (user_id = (select auth.uid()) or (select public.staff_role()) in ('gm', 'recepcion'));
alter policy resenas_gm_read_all on public.resenas
  using ((select public.is_gm()));
alter policy resenas_gm_write on public.resenas
  using ((select public.is_gm())) with check ((select public.is_gm()));
alter policy site_content_gm_write on public.site_content
  using ((select public.is_gm())) with check ((select public.is_gm()));
alter policy site_content_public_read on public.site_content
  using (section_key <> 'pago' or (select public.is_gm()));
alter policy stock_movimientos_staff_read on public.stock_movimientos
  using ((select public.staff_role()) in ('gm', 'recepcion'));

alter policy menu_media_gm_delete on storage.objects
  using (bucket_id = 'menu-media' and (select public.is_gm()));
alter policy menu_media_gm_insert on storage.objects
  with check (bucket_id = 'menu-media' and (select public.is_gm()));
alter policy menu_media_gm_update on storage.objects
  using (bucket_id = 'menu-media' and (select public.is_gm()))
  with check (bucket_id = 'menu-media' and (select public.is_gm()));
alter policy payment_proofs_staff_read on storage.objects
  using (bucket_id = 'payment-proofs' and (select public.staff_role()) in ('gm', 'recepcion'));

-- ---------------------------------------------------------------------------
-- 2. Parches por clave primaria. pedidos.id es uuid; items.id es texto.
-- ---------------------------------------------------------------------------
create or replace function public.ops_aplicar_patch(
  p_tabla regclass, p_id text, p_patch jsonb, p_permitidos text[]
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_cols text;
  v_tipo text;
begin
  if p_patch is null or p_patch = '{}'::jsonb then return; end if;
  if exists (select 1 from jsonb_object_keys(p_patch) k where not (k = any(p_permitidos))) then
    perform public.ops_error('Campo no permitido', 400);
  end if;
  select format_type(a.atttypid, a.atttypmod) into v_tipo
    from pg_attribute a
   where a.attrelid = p_tabla and a.attname = 'id' and a.attnum > 0 and not a.attisdropped;
  if v_tipo is null then
    perform public.ops_error('Tabla sin identificador', 400);
  end if;
  select string_agg(format('%I', k), ', ' order by k) into v_cols from jsonb_object_keys(p_patch) k;
  execute format(
    'update %s set (%s) = (select %s from jsonb_populate_record(null::%s, $1)) where id = ($2)::%s',
    p_tabla, v_cols, v_cols, p_tabla, v_tipo
  ) using p_patch, p_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Solo se bloquean productos que controlan existencias.
-- ---------------------------------------------------------------------------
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
    if not exists (select 1 from public.items where id = linea.item_id) then
      raise exception 'Ítem no válido: %', linea.item_id;
    end if;
    select stock into actual
      from public.items
     where id = linea.item_id and stock is not null
     for update;
    if found then
      if actual < linea.qty then
        raise exception 'Sin stock suficiente';
      end if;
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
    select stock into actual
      from public.items
     where id = linea.item_id and stock is not null
     for update;
    if found then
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
    select stock into actual
      from public.items
     where id = linea.item_id and stock is not null
     for update;
    if found then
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

-- ---------------------------------------------------------------------------
-- 4. Arqueo: un recorrido de los pagos del turno, usando los índices de turno.
-- ---------------------------------------------------------------------------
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
  v_por_metodo jsonb;
begin
  select * into t from public.caja_turnos where id = p_turno_id;
  if not found then perform public.ops_error('Turno no encontrado', 404); end if;

  with mov as (
    select g.metodo_pago, g.moneda, g.importe, g.monto_usd, g.tipo, g.pedido_id
      from public.pagos g
     where g.turno_id = t.id and g.monto_usd <> 0
    union all
    select g.metodo_pago, g.moneda, g.importe, g.monto_usd, g.tipo, g.pedido_id
      from public.pagos g
      join public.pagos_turno_diferido d on d.pago_id = g.id
     where g.turno_id is null and d.turno_id = t.id and g.monto_usd <> 0
  ),
  clasificado as (
    select
      case
        when metodo_pago is null or metodo_pago = '' or metodo_pago = 'efectivo' then 'efectivo_usd'
        when metodo_pago = any(v_metodos) then metodo_pago
        else 'otro'
      end as metodo,
      moneda, importe, monto_usd, tipo, pedido_id
    from mov
  ),
  por_metodo as (
    select metodo,
           coalesce(sum(
             case when metodo = 'efectivo_ves' then
               case when moneda = 'VES' then importe
                    when v_tasa is not null then round(monto_usd * v_tasa, 2)
                    else 0 end
             else monto_usd end
           ), 0) as suma,
           count(*) filter (where tipo = 'cobro') as cobros
      from clasificado
     group by metodo
  )
  select
    (select coalesce(sum(monto_usd), 0) from mov),
    (select count(distinct pedido_id) filter (where tipo = 'cobro') from mov),
    coalesce((select jsonb_object_agg(metodo, jsonb_build_object('suma', suma, 'cobros', cobros)) from por_metodo), '{}'::jsonb)
  into v_ventas, v_pedidos, v_por_metodo;

  for i in 1..array_length(v_metodos, 1) loop
    v_m := v_metodos[i];
    v_sum := coalesce((v_por_metodo -> v_m ->> 'suma')::numeric, 0);
    v_count := coalesce((v_por_metodo -> v_m ->> 'cobros')::integer, 0);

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

commit;
