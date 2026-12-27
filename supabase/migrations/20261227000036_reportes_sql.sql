-- Reportes de ventas y contabilidad calculados desde el registro de pagos.
-- Migración aditiva: no modifica tablas ni funciones existentes.
begin;

create index if not exists pedidos_pagado_at_reportes_idx on public.pedidos (pagado_at, id)
  where pagado_at is not null;
create index if not exists gastos_fecha_reportes_idx on public.gastos (fecha, id);
create index if not exists gastos_factura_reportes_idx on public.gastos (factura_id)
  where factura_id is not null;

create or replace function public.reporte_numero(p_valor jsonb)
returns numeric language sql immutable set search_path = '' as $$
  select case
    when p_valor is null then 0::numeric
    when jsonb_typeof(p_valor) = 'number' then (p_valor #>> '{}')::numeric
    when jsonb_typeof(p_valor) = 'string'
         and (p_valor #>> '{}') ~ '^\s*-?[0-9]+(\.[0-9]+)?\s*$'
      then btrim(p_valor #>> '{}')::numeric
    else 0::numeric
  end;
$$;

create or replace function public.reporte_monto_bs(
  p_moneda text, p_importe numeric, p_tasa numeric, p_monto_usd numeric,
  p_total_bs numeric, p_total_estimado numeric
)
returns numeric language sql immutable set search_path = '' as $$
  select case
    when p_moneda = 'VES' then p_importe
    when p_tasa > 0 then round(p_monto_usd * p_tasa, 2)
    when p_total_bs is not null and coalesce(p_total_estimado, 0) <> 0
      then round(p_total_bs * p_monto_usd / p_total_estimado, 2)
    else 0::numeric
  end;
$$;

create or replace function public.reporte_ventas(p_desde date, p_hasta date)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_org constant uuid := '00000000-0000-4000-8000-000000000001';
  v_start timestamptz;
  v_end timestamptz;
  v_result jsonb;
begin
  if p_desde is null or p_hasta is null or p_desde > p_hasta then
    raise exception 'Rango de fechas inválido' using errcode = '22023';
  end if;
  v_start := p_desde::timestamp at time zone 'America/Caracas';
  v_end := (p_hasta + 1)::timestamp at time zone 'America/Caracas';

  with mov as materialized (
    select g.*,
           p.id as pedido_existente,
           p.estado,
           p.canal,
           p.tipo as pedido_tipo,
           p.pagado_at,
           public.reporte_monto_bs(g.moneda, g.importe, g.tasa, g.monto_usd, p.total_bs, p.total_estimado) as monto_bs,
           exists (select 1 from public.pagos r where r.pago_original_id = g.id) as revertido
      from public.pagos g
      left join public.pedidos p on p.id = g.pedido_id
     where g.organizacion_id = v_org
       and g.created_at >= v_start and g.created_at < v_end
  ),
  anterior as materialized (
    select p.id, coalesce(p.total_estimado, 0) as total, coalesce(p.total_bs, 0) as total_bs
      from public.pedidos p
     where p.pagado_at >= v_start and p.pagado_at < v_end
       and p.estado not in ('cancelado', 'no_disponible')
  ),
  clasificado as materialized (
    select m.*,
      case
        when m.tipo <> 'cobro' then m.tipo
        when m.revertido then 'cobro_revertido'
        when m.pedido_existente is null then 'pedido_eliminado'
        when m.estado in ('cancelado', 'no_disponible') then 'cancelado_retenido'
        when m.pagado_at >= v_start and m.pagado_at < v_end then 'cobro_vigente'
        else 'otro'
      end as clase
    from mov m
  ),
  por_pedido as (
    select coalesce(a.id, c.pedido_id) as pedido_id,
           coalesce(c.vigente, 0) - coalesce(a.total, 0) as diferencia
      from anterior a
      full join (
        select pedido_id,
               coalesce(sum(monto_usd) filter (where clase in ('cobro_vigente', 'otro')), 0) as vigente,
               bool_or(clase in ('cobro_vigente', 'otro')) as tiene
          from clasificado
         group by pedido_id
      ) c on c.pedido_id = a.id
  ),
  totales as (
    select
      coalesce(sum(monto_usd), 0) as neto,
      coalesce(sum(monto_bs), 0) as neto_bs,
      coalesce(sum(monto_usd) filter (where tipo = 'cobro'), 0) as cobros,
      coalesce(-sum(monto_usd) filter (where tipo = 'devolucion'), 0) as devoluciones,
      coalesce(-sum(monto_usd) filter (where tipo = 'ajuste_historico'), 0) as ajustes,
      count(*) as movimientos,
      count(*) filter (where tipo = 'devolucion') as devoluciones_count,
      count(distinct pedido_id) filter (
        where tipo = 'cobro' and pedido_existente is not null
          and estado not in ('cancelado', 'no_disponible')
      ) as pedidos,
      count(distinct pedido_id) filter (
        where tipo = 'cobro' and estado in ('cancelado', 'no_disponible')
      ) as cancelados
    from mov
  ),
  efectivos as materialized (
    select p.id, p.items_json, p.estado
      from public.pedidos p
     where p.estado not in ('cancelado', 'no_disponible')
       and p.id in (select m.pedido_id from mov m where m.tipo = 'cobro')
  ),
  lineas as materialized (
    select l.value as l
      from efectivos e
      cross join lateral jsonb_array_elements(
        case when jsonb_typeof(e.items_json) = 'array' then e.items_json else '[]'::jsonb end
      ) l
     where jsonb_typeof(l.value) = 'object'
  ),
  productos as (
    select coalesce(nullif(l ->> 'title', ''), nullif(l ->> 'id', ''), 'Ítem') as title,
           sum(case when public.reporte_numero(l -> 'qty') = 0 then 1
                    else public.reporte_numero(l -> 'qty') end) as qty,
           sum((case when public.reporte_numero(l -> 'qty') = 0 then 1
                     else public.reporte_numero(l -> 'qty') end)
               * public.reporte_numero(l -> 'price')) as usd
      from lineas
     group by 1
  ),
  items_dashboard as (
    select coalesce(nullif(l ->> 'id', ''), nullif(l ->> 'title', ''), '?') as clave,
           coalesce(max(nullif(l ->> 'title', '')),
                    coalesce(nullif(l ->> 'id', ''), nullif(l ->> 'title', ''), '?')) as title,
           sum(public.reporte_numero(l -> 'qty')) as qty,
           sum(public.reporte_numero(l -> 'price') * public.reporte_numero(l -> 'qty')) as usd
      from lineas
     group by 1
  ),
  conciliacion as (
    select
      (select coalesce(sum(total), 0) from anterior) as anterior,
      (select count(*) from anterior) as anterior_count,
      (select coalesce(sum(total_bs), 0) from anterior) as anterior_bs,
      coalesce(sum(monto_usd) filter (where clase = 'cancelado_retenido'), 0) as retenido,
      coalesce(sum(monto_usd) filter (where clase = 'cobro_revertido'), 0) as revertido,
      coalesce(sum(monto_usd) filter (where clase = 'pedido_eliminado'), 0) as eliminado
    from clasificado
  ),
  conc as (
    select c.*,
           t.neto - c.anterior as diferencia,
           t.neto - (c.anterior + c.retenido + c.revertido + c.eliminado - t.devoluciones - t.ajustes)
             as no_explicada
      from conciliacion c cross join totales t
  )
  select jsonb_build_object(
    'desde', p_desde,
    'hasta', p_hasta,
    'generado_at', now(),
    'total_usd', round(t.neto, 2),
    'total_bs', round(t.neto_bs, 2),
    'cobros_usd', round(t.cobros, 2),
    'devoluciones_usd', round(t.devoluciones, 2),
    'ajustes_historicos_usd', round(t.ajustes, 2),
    'movimientos', t.movimientos,
    'devoluciones_count', t.devoluciones_count,
    'pedidos', t.pedidos,
    'pedidos_cancelados', t.cancelados,
    'ticket_promedio', case when t.pedidos > 0 then round(t.neto / t.pedidos, 2) else 0 end,
    'por_metodo', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.total_usd desc, x.metodo)
      from (
        select coalesce(nullif(m.metodo_pago, ''), 'sin_especificar') as metodo,
               round(sum(m.monto_usd), 2) as total_usd,
               round(sum(m.monto_bs), 2) as total_bs,
               round(coalesce(sum(m.monto_usd) filter (where m.tipo = 'cobro'), 0), 2) as cobros_usd,
               round(coalesce(-sum(m.monto_usd) filter (where m.tipo <> 'cobro'), 0), 2) as devoluciones_usd,
               count(distinct m.pedido_id) filter (where m.tipo = 'cobro') as count
          from mov m
         group by 1
      ) x
    ), '[]'::jsonb),
    'por_canal', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.usd desc, x.clave)
      from (
        select coalesce(nullif(m.canal, ''), case when m.pedido_existente is null then 'eliminado' else 'web' end) as clave,
               round(sum(m.monto_usd), 2) as usd,
               count(distinct m.pedido_id) filter (
                 where m.tipo = 'cobro' and m.pedido_existente is not null
                   and m.estado not in ('cancelado', 'no_disponible')) as count
          from mov m group by 1
      ) x
    ), '[]'::jsonb),
    'por_tipo', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.usd desc, x.clave)
      from (
        select coalesce(nullif(m.pedido_tipo, ''), '') as clave,
               round(sum(m.monto_usd), 2) as usd,
               count(distinct m.pedido_id) filter (
                 where m.tipo = 'cobro' and m.pedido_existente is not null
                   and m.estado not in ('cancelado', 'no_disponible')) as count
          from mov m group by 1
      ) x
    ), '[]'::jsonb),
    'por_estado', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.count desc, x.estado)
      from (
        select coalesce(m.estado, 'eliminado') as estado,
               count(distinct m.pedido_id) filter (where m.tipo = 'cobro') as count,
               round(sum(m.monto_usd), 2) as usd
          from mov m
         group by 1
      ) x
    ), '[]'::jsonb),
    'por_dia', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.fecha)
      from (
        select (m.created_at at time zone 'America/Caracas')::date as fecha,
               round(sum(m.monto_usd), 2) as total_usd,
               count(*) as movimientos
          from mov m group by 1
      ) x
    ), '[]'::jsonb),
    'productos', coalesce((
      select jsonb_agg(jsonb_build_object('title', x.title, 'qty', x.qty, 'usd', round(x.usd, 2))
                       order by x.usd desc, x.qty desc, x.title)
        from productos x
    ), '[]'::jsonb),
    'productos_total_usd', (select round(coalesce(sum(usd), 0), 2) from productos),
    'top_items', coalesce((
      select jsonb_agg(jsonb_build_object('clave', x.clave, 'title', x.title, 'qty', x.qty, 'usd', round(x.usd, 2))
                       order by x.qty desc, x.usd desc, x.clave)
        from (
          select * from items_dashboard
           order by qty desc, usd desc, clave
           limit 8
        ) x
    ), '[]'::jsonb),
    'recientes', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id desc)
        from (
          select m.id, m.pedido_codigo as codigo, m.tipo, m.monto_usd, m.metodo_pago, m.created_at
            from mov m
           order by m.created_at desc, m.id desc
           limit 30
        ) x
    ), '[]'::jsonb),
    'conciliacion', jsonb_build_object(
      'anterior_usd', round(c.anterior, 2),
      'anterior_bs', round(c.anterior_bs, 2),
      'anterior_pedidos', c.anterior_count,
      'cancelados_retenidos_usd', round(c.retenido, 2),
      'cobros_revertidos_usd', round(c.revertido, 2),
      'pedidos_eliminados_usd', round(c.eliminado, 2),
      'devoluciones_usd', round(-t.devoluciones, 2),
      'ajustes_historicos_usd', round(-t.ajustes, 2),
      'no_explicada_usd', round(c.no_explicada, 2),
      'pedidos_con_diferencia', (select count(*) from por_pedido where round(diferencia, 2) <> 0),
      'diferencia_usd', round(c.diferencia, 2),
      'libro_usd', round(t.neto, 2)
    )
  )
  into v_result
  from totales t cross join conc c;

  return v_result;
end;
$$;

create or replace function public.reporte_contabilidad(p_desde date, p_hasta date)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_ventas jsonb;
  v_result jsonb;
begin
  v_ventas := public.reporte_ventas(p_desde, p_hasta);

  with gastos_periodo as materialized (
    select g.* from public.gastos g
     where not g.anulado and g.fecha >= p_desde and g.fecha <= p_hasta
  ),
  pagos_facturas as (
    select g.factura_id, round(coalesce(sum(g.monto_usd), 0), 2) as pagado
      from public.gastos g
     where not g.anulado and g.factura_id is not null
     group by g.factura_id
  ),
  pendientes as materialized (
    select f.id, f.proveedor_id, f.numero, f.fecha, f.vencimiento,
           round(f.monto_usd, 2) as monto_usd,
           coalesce(pf.pagado, 0) as pagado_usd,
           round(greatest(0, f.monto_usd - coalesce(pf.pagado, 0)), 2) as saldo_usd,
           f.estado
      from public.facturas_compra f
      left join pagos_facturas pf on pf.factura_id = f.id
     where f.estado in ('pendiente', 'parcial')
       and round(greatest(0, f.monto_usd - coalesce(pf.pagado, 0)), 2) > 0
  ),
  egresos as (
    select round(coalesce(sum(monto_usd), 0), 2) as total, count(*) as cantidad
      from gastos_periodo
  )
  select jsonb_build_object(
    'ingresos_usd', (v_ventas ->> 'total_usd')::numeric,
    'ingresos_count', (v_ventas ->> 'pedidos')::integer,
    'cobros_usd', (v_ventas ->> 'cobros_usd')::numeric,
    'devoluciones_usd', (v_ventas ->> 'devoluciones_usd')::numeric,
    'ajustes_historicos_usd', (v_ventas ->> 'ajustes_historicos_usd')::numeric,
    'egresos_usd', e.total,
    'egresos_count', e.cantidad,
    'resultado_usd', round((v_ventas ->> 'total_usd')::numeric - e.total, 2),
    'por_metodo', v_ventas -> 'por_metodo',
    'por_categoria', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.total_usd desc, x.categoria_id)
        from (
          select g.categoria_id, coalesce(c.nombre, g.categoria_id) as nombre,
                 round(sum(g.monto_usd), 2) as total_usd, count(*) as count
            from gastos_periodo g
            left join public.categorias_gasto c on c.id = g.categoria_id
           group by g.categoria_id, c.nombre
        ) x
    ), '[]'::jsonb),
    'por_pagar_usd', (select round(coalesce(sum(saldo_usd), 0), 2) from pendientes),
    'facturas_por_pagar', coalesce((
      select jsonb_agg(to_jsonb(f) order by f.vencimiento asc nulls last, f.fecha, f.id)
        from pendientes f
    ), '[]'::jsonb),
    'conciliacion', v_ventas -> 'conciliacion'
  )
  into v_result
  from egresos e;

  return v_result;
end;
$$;

-- Detalle paginado por cursor. Devuelve un único JSON para evitar el límite de filas de PostgREST.
create or replace function public.reporte_detalle(
  p_tipo text,
  p_desde date default null,
  p_hasta date default null,
  p_cursor jsonb default null,
  p_limit integer default 500,
  p_filtro text default null
)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_org constant uuid := '00000000-0000-4000-8000-000000000001';
  v_start timestamptz;
  v_end timestamptz;
  v_limit integer := least(greatest(coalesce(p_limit, 500), 1), 1000);
  v_base text;
  v_result jsonb;
  v_asc boolean := false;
begin
  if p_tipo is null or p_tipo not in ('pagos','pedidos','turnos','gastos','facturas','proveedores','auditoria') then
    raise exception 'Tipo de detalle inválido' using errcode = '22023';
  end if;
  if p_desde is not null and p_hasta is not null and p_desde > p_hasta then
    raise exception 'Rango de fechas inválido' using errcode = '22023';
  end if;
  if p_tipo in ('pagos','pedidos','turnos') and (p_desde is null or p_hasta is null) then
    raise exception 'Rango de fechas requerido' using errcode = '22023';
  end if;
  if p_cursor is not null and jsonb_typeof(p_cursor) = 'null' then
    p_cursor := null;
  end if;

  v_start := p_desde::timestamp at time zone 'America/Caracas';
  v_end := (p_hasta + 1)::timestamp at time zone 'America/Caracas';

  if p_tipo = 'auditoria' then
    with page as (
      select a.*, pr.display_name
        from public.auditoria a
        left join public.profiles pr on pr.user_id = a.usuario_id
       where a.organizacion_id = v_org
         and (p_cursor is null or a.id < (p_cursor ->> 'id')::bigint)
         and (v_start is null or a.created_at >= v_start)
         and (v_end is null or a.created_at < v_end)
         and (nullif(p_filtro, '') is null or a.tabla = p_filtro)
       order by a.id desc
       limit v_limit + 1
    ),
    numbered as (
      select page.*, row_number() over (order by id desc) as n from page
    )
    select jsonb_build_object(
      'rows', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', id::text, 'tabla', tabla, 'registro_id', registro_id, 'accion', accion,
          'usuario_id', usuario_id, 'usuario', display_name, 'actor_tipo', actor_tipo,
          'cambios', cambios, 'created_at', created_at
        ) order by n)
        from numbered where n <= v_limit
      ), '[]'::jsonb),
      'next', case when (select count(*) from numbered) > v_limit
        then (select jsonb_build_object('id', id::text) from numbered where n = v_limit)
        else null end
    ) into v_result;
    return v_result;
  end if;

  if p_tipo = 'pagos' then
    v_base := $q$
      select g.created_at::text as unused,
             g.created_at as k, g.id::text as id,
             jsonb_build_object(
               'id', g.id, 'pedido_id', g.pedido_id, 'pedido_codigo', g.pedido_codigo,
               'tipo', g.tipo, 'pago_original_id', g.pago_original_id,
               'metodo_pago', g.metodo_pago, 'moneda', g.moneda, 'importe', g.importe,
               'tasa', g.tasa, 'monto_usd', g.monto_usd,
               'monto_bs', public.reporte_monto_bs(g.moneda, g.importe, g.tasa, g.monto_usd, p.total_bs, p.total_estimado),
               'referencia', g.referencia, 'usuario_id', g.usuario_id,
               'usuario', pr.display_name, 'turno_id', g.turno_efectivo_id,
               'origen', g.origen, 'motivo', g.motivo, 'created_at', g.created_at
             ) as datos
        from public.pagos_con_turno g
        left join public.pedidos p on p.id = g.pedido_id
        left join public.profiles pr on pr.user_id = g.usuario_id
       where g.organizacion_id = $1 and g.created_at >= $2 and g.created_at < $3
    $q$;
  elsif p_tipo = 'pedidos' then
    v_base := $q$
      with mov as (
        select g.pedido_id,
               max(g.created_at) as ultimo,
               sum(g.monto_usd) as neto,
               sum(public.reporte_monto_bs(g.moneda, g.importe, g.tasa, g.monto_usd, p.total_bs, p.total_estimado)) as neto_bs,
               string_agg(distinct coalesce(nullif(g.metodo_pago, ''), 'sin_especificar'), ', ') as metodos
          from public.pagos g
          join public.pedidos p on p.id = g.pedido_id
         where g.organizacion_id = $1 and g.created_at >= $2 and g.created_at < $3
         group by g.pedido_id
      )
      select coalesce(m.ultimo, p.pagado_at, p.created_at) as k, p.id::text as id,
             jsonb_build_object(
               'id', p.id, 'codigo', p.codigo, 'created_at', p.created_at,
               'pagado_at', p.pagado_at, 'origen', p.canal, 'tipo', p.tipo, 'mesa', p.mesa,
               'nombre_cliente', p.nombre_cliente, 'telefono', p.telefono, 'estado', p.estado,
               'subtotal', p.subtotal, 'descuento', p.descuento, 'cupon_codigo', p.cupon_codigo,
               'costo_envio', p.costo_envio, 'total_estimado', p.total_estimado,
               'tasa_usd_ves', p.tasa_usd_ves, 'total_bs', p.total_bs,
               'metodo_pago', p.metodo_pago, 'pago_referencia', p.pago_referencia,
               'items_json', p.items_json,
               'neto_periodo_usd', coalesce(m.neto, 0),
               'neto_periodo_bs', coalesce(m.neto_bs, 0),
               'metodos_libro', m.metodos
             ) as datos
        from public.pedidos p
        left join mov m on m.pedido_id = p.id
       where m.pedido_id is not null
          or (p.pagado_at >= $2 and p.pagado_at < $3
              and p.estado not in ('cancelado', 'no_disponible'))
    $q$;
  elsif p_tipo = 'turnos' then
    v_base := $q$
      select t.abierto_at as k, t.id::text as id,
             jsonb_build_object(
               'id', t.id,
               'abierto_at', t.abierto_at,
               'cerrado_at', t.cerrado_at,
               'estado', t.estado,
               'abierto_por_email', t.abierto_por_nombre,
               'cerrado_por_email', t.cerrado_por_nombre,
               'fondo_inicial_usd', coalesce(t.fondo_usd, 0),
               'fondo_inicial_bs', coalesce(t.fondo_ves, 0),
               'esperado_usd', x.esperado,
               'esperado_bs', case when x.esperado is not null and t.tasa_bcv <> 0
                                   then round(x.esperado * t.tasa_bcv, 2) end,
               'contado_usd', t.total_contado_usd,
               'contado_bs', case when t.total_contado_usd is not null and t.tasa_bcv <> 0
                                  then round(t.total_contado_usd * t.tasa_bcv, 2) end,
               'diferencia_usd', t.diferencia_usd,
               'diferencia_bs', case when t.diferencia_usd is not null and t.tasa_bcv <> 0
                                     then round(t.diferencia_usd * t.tasa_bcv, 2) end,
               'notas_cierre', t.notas
             ) as datos
        from public.caja_turnos t
        cross join lateral (
          select case
            when t.estado = 'abierto' and t.total_esperado_usd is null
              then (public.ops_arqueo(t.id, t.tasa_bcv) ->> 'total_esperado_usd')::numeric
            else t.total_esperado_usd
          end as esperado
        ) x
       where t.abierto_at >= $2 and t.abierto_at < $3
    $q$;
  elsif p_tipo = 'gastos' then
    v_base := $q$
      select g.fecha::timestamp at time zone 'UTC' as k,
             lpad((extract(epoch from g.created_at) * 1000000)::numeric(30,0)::text, 30, '0')
               || ':' || g.id::text as id,
             to_jsonb(g) || jsonb_build_object('categoria_nombre', coalesce(c.nombre, g.categoria_id)) as datos
        from public.gastos g
        left join public.categorias_gasto c on c.id = g.categoria_id
       where ($6 is null or g.fecha >= $6)
         and ($7 is null or g.fecha <= $7)
    $q$;
  elsif p_tipo = 'facturas' then
    v_base := $q$
      select f.fecha::timestamp at time zone 'UTC' as k,
             lpad((extract(epoch from f.created_at) * 1000000)::numeric(30,0)::text, 30, '0')
               || ':' || f.id::text as id,
             to_jsonb(f) || jsonb_build_object(
               'pagado_usd', x.pagado,
               'saldo_usd', case when f.estado = 'anulada' then 0
                                 else round(greatest(0, f.monto_usd - x.pagado), 2) end,
               'proveedor_nombre', pr.nombre
             ) as datos
        from public.facturas_compra f
        left join public.proveedores pr on pr.id = f.proveedor_id
        cross join lateral (
          select round(coalesce(sum(g.monto_usd), 0), 2) as pagado
            from public.gastos g
           where g.factura_id = f.id and not g.anulado
        ) x
       where ($6 is null or f.fecha >= $6)
         and ($7 is null or f.fecha <= $7)
    $q$;
  elsif p_tipo = 'proveedores' then
    v_asc := true;
    v_base := $q$
      select '1970-01-01'::timestamptz as k,
             case when p.activo then '0' else '1' end || ':' || p.nombre || ':' || p.id::text as id,
             to_jsonb(p) as datos
        from public.proveedores p
    $q$;
  end if;

  execute format($f$
    with base as (%s),
    page as (
      select b.k, b.id, b.datos
        from base b
       where $4 is null
          or (b.k, b.id collate "C") %s (($4 ->> 'k')::timestamptz, ($4 ->> 'id') collate "C")
       order by b.k %s, b.id collate "C" %s
       limit $5 + 1
    ),
    numbered as (
      select page.*, row_number() over (order by k %s, id collate "C" %s) as n
        from page
    )
    select jsonb_build_object(
      'rows', coalesce((select jsonb_agg(datos order by n) from numbered where n <= $5), '[]'::jsonb),
      'next', case when (select count(*) from numbered) > $5
        then (select jsonb_build_object('k', k, 'id', id) from numbered where n = $5)
        else null end
    )
  $f$,
    v_base,
    case when v_asc then '>' else '<' end,
    case when v_asc then 'asc' else 'desc' end,
    case when v_asc then 'asc' else 'desc' end,
    case when v_asc then 'asc' else 'desc' end,
    case when v_asc then 'asc' else 'desc' end
  )
  into v_result
  using v_org, v_start, v_end, p_cursor, v_limit, p_desde, p_hasta;

  return v_result;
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
         'reporte_numero','reporte_monto_bs','reporte_ventas',
         'reporte_contabilidad','reporte_detalle'
       )
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

notify pgrst, 'reload schema';
commit;
