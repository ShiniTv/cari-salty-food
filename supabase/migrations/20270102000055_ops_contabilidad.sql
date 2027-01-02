-- Operaciones atómicas de contabilidad (abonos de gastos y anulaciones de facturas/gastos).
-- Bloquea filas con FOR UPDATE y valida períodos cerrados dentro de la misma transacción.
-- Migración aditiva y compatible con la versión anterior.

create or replace function public.ops_assert_periodo_abierto(p_fecha date)
returns void
language plpgsql stable security definer set search_path = public as $$
declare
  v_periodo text;
  v_estado text;
begin
  if p_fecha is null then
    return;
  end if;
  v_periodo := to_char(p_fecha, 'YYYY-MM');
  select estado into v_estado
    from public.periodos_contables
   where periodo = v_periodo;
  if v_estado = 'cerrado' then
    perform public.ops_error(
      'El período ' || v_periodo || ' está cerrado. Reabrilo en Cierres antes de modificarlo.',
      409
    );
  end if;
end;
$$;

create or replace function public.ops_recompute_factura_estado(p_factura_id uuid)
returns text
language plpgsql security definer set search_path = public as $$
declare
  v_fac public.facturas_compra%rowtype;
  v_pagado numeric(14, 2);
  v_next text;
begin
  select * into v_fac
    from public.facturas_compra
   where id = p_factura_id
   for update;
  if not found or v_fac.estado = 'anulada' then
    return coalesce(v_fac.estado, 'anulada');
  end if;

  select round(coalesce(sum(monto_usd), 0), 2) into v_pagado
    from public.gastos
   where factura_id = p_factura_id
     and anulado = false;

  if v_pagado <= 0 then
    v_next := 'pendiente';
  elsif v_pagado + 0.005 >= v_fac.monto_usd then
    v_next := 'pagada';
  else
    v_next := 'parcial';
  end if;

  if v_next <> v_fac.estado then
    update public.facturas_compra
       set estado = v_next
     where id = p_factura_id;
  end if;

  return v_next;
end;
$$;

create or replace function public.ops_gasto_registrar(
  p_datos jsonb,
  p_actor uuid default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_fecha date := (p_datos ->> 'fecha')::date;
  v_factura_id uuid := nullif(p_datos ->> 'factura_id', '')::uuid;
  v_proveedor_id uuid := nullif(p_datos ->> 'proveedor_id', '')::uuid;
  v_monto_usd numeric(14, 2) := round((p_datos ->> 'monto_usd')::numeric, 2);
  v_fac public.facturas_compra%rowtype;
  v_pagado numeric(14, 2);
  v_saldo numeric(14, 2);
  v_gasto public.gastos%rowtype;
  v_estado text := null;
begin
  if v_monto_usd is null or v_monto_usd <= 0 then
    perform public.ops_error('El monto debe ser mayor a 0', 400);
  end if;

  perform public.ops_assert_periodo_abierto(v_fecha);

  if v_factura_id is not null then
    select * into v_fac
      from public.facturas_compra
     where id = v_factura_id
     for update;
    if not found then
      perform public.ops_error('Factura no encontrada', 404);
    end if;
    if v_fac.estado = 'anulada' then
      perform public.ops_error('No se puede pagar una factura anulada', 409);
    end if;
    if v_fac.estado = 'pagada' then
      perform public.ops_error('La factura ya está pagada', 409);
    end if;

    select round(coalesce(sum(monto_usd), 0), 2) into v_pagado
      from public.gastos
     where factura_id = v_fac.id
       and anulado = false;
    v_saldo := round(greatest(0, v_fac.monto_usd - v_pagado), 2);
    if v_monto_usd > round(v_saldo + 0.01, 2) then
      perform public.ops_error(
        'El abono ($' || to_char(v_monto_usd, 'FM999999990.00')
        || ') supera el saldo pendiente de la factura ($'
        || to_char(v_saldo, 'FM999999990.00') || ').',
        409
      );
    end if;
    v_proveedor_id := v_fac.proveedor_id;
  end if;

  insert into public.gastos (
    fecha, categoria_id, concepto, moneda, monto, tasa, monto_usd,
    metodo_pago, referencia, proveedor_id, factura_id, anulado
  ) values (
    v_fecha,
    p_datos ->> 'categoria_id',
    p_datos ->> 'concepto',
    p_datos ->> 'moneda',
    round((p_datos ->> 'monto')::numeric, 2),
    nullif(p_datos ->> 'tasa', '')::numeric,
    v_monto_usd,
    p_datos ->> 'metodo_pago',
    nullif(p_datos ->> 'referencia', ''),
    v_proveedor_id,
    v_factura_id,
    false
  )
  returning * into v_gasto;

  if v_factura_id is not null then
    v_estado := public.ops_recompute_factura_estado(v_factura_id);
  end if;

  return jsonb_build_object(
    'ok', true,
    'gasto', to_jsonb(v_gasto),
    'factura_estado', v_estado
  );
end;
$$;

create or replace function public.ops_gasto_anular(
  p_gasto_id uuid,
  p_actor uuid default null,
  p_motivo text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_gasto public.gastos%rowtype;
  v_estado text := null;
begin
  select * into v_gasto
    from public.gastos
   where id = p_gasto_id
   for update;
  if not found then
    perform public.ops_error('Gasto no encontrado', 404);
  end if;

  perform public.ops_assert_periodo_abierto(v_gasto.fecha);

  if not v_gasto.anulado then
    update public.gastos
       set anulado = true,
           anulado_at = now(),
           anulado_por = p_actor,
           motivo_anulacion = nullif(trim(coalesce(p_motivo, '')), '')
     where id = p_gasto_id
     returning * into v_gasto;
  end if;

  if v_gasto.factura_id is not null then
    v_estado := public.ops_recompute_factura_estado(v_gasto.factura_id);
  end if;

  return jsonb_build_object(
    'ok', true,
    'gasto', to_jsonb(v_gasto),
    'factura_estado', v_estado
  );
end;
$$;

create or replace function public.ops_factura_anular(
  p_factura_id uuid,
  p_actor uuid default null,
  p_motivo text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_fac public.facturas_compra%rowtype;
begin
  select * into v_fac
    from public.facturas_compra
   where id = p_factura_id
   for update;
  if not found then
    perform public.ops_error('Factura no encontrada', 404);
  end if;

  perform public.ops_assert_periodo_abierto(v_fac.fecha);

  if exists (
    select 1
      from public.gastos
     where factura_id = p_factura_id
       and anulado = false
     limit 1
  ) then
    perform public.ops_error(
      'Esta factura tiene pagos activos. Anulá esos pagos antes de anular la factura.',
      409
    );
  end if;

  if v_fac.estado <> 'anulada' then
    update public.facturas_compra
       set estado = 'anulada',
           anulado_at = now(),
           anulado_por = p_actor,
           motivo_anulacion = nullif(trim(coalesce(p_motivo, '')), '')
     where id = p_factura_id
     returning * into v_fac;
  end if;

  return jsonb_build_object(
    'ok', true,
    'factura', to_jsonb(v_fac)
  );
end;
$$;

revoke all on function public.ops_assert_periodo_abierto(date) from public, anon, authenticated;
revoke all on function public.ops_recompute_factura_estado(uuid) from public, anon, authenticated;
revoke all on function public.ops_gasto_registrar(jsonb, uuid) from public, anon, authenticated;
revoke all on function public.ops_gasto_anular(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.ops_factura_anular(uuid, uuid, text) from public, anon, authenticated;

grant execute on function public.ops_gasto_registrar(jsonb, uuid) to service_role;
grant execute on function public.ops_gasto_anular(uuid, uuid, text) to service_role;
grant execute on function public.ops_factura_anular(uuid, uuid, text) to service_role;
