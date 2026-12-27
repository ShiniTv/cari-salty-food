-- Fase 2: registro interno de horas, costos y disposición a pagar de los pilotos.
begin;
set local lock_timeout = '10s';

create table public.saas_costos (
  id uuid primary key default gen_random_uuid(),
  organizacion_id uuid not null references public.organizaciones(id),
  sucursal_id uuid not null,
  fecha date not null,
  categoria text not null check (categoria in (
    'instalacion','capacitacion','soporte','infraestructura','mapas','cobranza','otro'
  )),
  horas numeric(10,2) not null default 0 check (horas >= 0 and horas <= 10000),
  costo_hora_usd numeric(14,2) check (costo_hora_usd >= 0 and costo_hora_usd < 1000000000),
  moneda text not null check (moneda in ('USD','VES')),
  importe numeric(14,2) not null default 0 check (importe >= 0 and importe < 1000000000),
  tasa numeric(14,4),
  monto_usd numeric(14,2) not null check (monto_usd >= 0 and monto_usd < 1000000000),
  descripcion text not null check (char_length(btrim(descripcion)) between 1 and 500),
  responsable text not null check (char_length(btrim(responsable)) between 1 and 120),
  revierte_id uuid unique references public.saas_costos(id),
  created_at timestamptz not null default now(),
  foreign key (organizacion_id, sucursal_id) references public.sucursales(organizacion_id, id),
  check (moneda <> 'VES' or (tasa is not null and tasa > 0))
);
create index saas_costos_fecha_idx on public.saas_costos(fecha);

create table public.saas_disposicion_pago (
  id uuid primary key default gen_random_uuid(),
  organizacion_id uuid not null references public.organizaciones(id),
  sucursal_id uuid not null,
  fecha date not null,
  instalacion_usd numeric(14,2) check (instalacion_usd >= 0 and instalacion_usd < 1000000000),
  mensual_usd numeric(14,2) check (mensual_usd >= 0 and mensual_usd < 1000000000),
  notas text check (notas is null or char_length(notas) <= 500),
  responsable text not null check (char_length(btrim(responsable)) between 1 and 120),
  created_at timestamptz not null default now(),
  foreign key (organizacion_id, sucursal_id) references public.sucursales(organizacion_id, id),
  check (instalacion_usd is not null or mensual_usd is not null)
);

create trigger saas_costos_inmutable before update or delete on public.saas_costos
  for each row execute function public.saas_inmutable();
create trigger saas_disposicion_inmutable before update or delete on public.saas_disposicion_pago
  for each row execute function public.saas_inmutable();

create or replace function public.saas_costos_administrar(p_accion text, p_datos jsonb, p_operador text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  d jsonb := coalesce(p_datos, '{}'::jsonb);
  c record;
  v public.saas_costos%rowtype;
  w public.saas_disposicion_pago%rowtype;
  v_moneda text;
  v_importe numeric;
  v_tasa numeric;
  v_horas numeric;
  v_costo_hora numeric;
  v_usd numeric;
  v_fecha date;
  v_desde date;
  v_hasta date;
  v_margen numeric;
  v_meses numeric;
  v_inicial numeric;
  v_recurrente numeric;
  v_categorias jsonb;
  v_disposicion jsonb;
begin
  if p_operador is null or char_length(btrim(p_operador)) not between 1 and 120 then
    perform public.ops_error('Indicá el operador de la plataforma', 400);
  end if;
  if jsonb_typeof(d) <> 'object' then perform public.ops_error('Datos inválidos', 400); end if;
  select * into c from public.saas_contexto();

  if p_accion = 'registrar_costo' then
    v_fecha := coalesce((d ->> 'fecha')::date, (clock_timestamp() at time zone 'America/Caracas')::date);
    v_moneda := coalesce(d ->> 'moneda','USD');
    v_importe := coalesce((d ->> 'importe')::numeric, 0);
    v_horas := coalesce((d ->> 'horas')::numeric, 0);
    v_costo_hora := (d ->> 'costo_hora_usd')::numeric;
    if v_horas = 0 and v_importe = 0 then
      perform public.ops_error('Indicá horas o un importe', 400);
    end if;
    if v_horas > 0 and v_costo_hora is null then
      perform public.ops_error('Indicá el costo por hora en USD', 400);
    end if;
    if v_moneda = 'VES' then
      v_tasa := (d ->> 'tasa')::numeric;
      if v_tasa is null then
        select e.tasa into v_tasa from public.exchange_rates e
         where e.moneda = 'USD' and e.fecha <= v_fecha and e.tasa > 0
           and lower(coalesce(e.fuente,'')) like '%bcv%'
         order by e.fecha desc limit 1;
      end if;
      if v_tasa is null or v_tasa <= 0 then
        perform public.ops_error('No hay una tasa disponible para convertir bolívares', 409);
      end if;
      v_usd := round(v_importe / v_tasa, 2);
    elsif v_moneda = 'USD' then
      v_usd := v_importe;
    else
      perform public.ops_error('Moneda inválida', 400);
    end if;
    v_usd := v_usd + round(v_horas * coalesce(v_costo_hora, 0), 2);

    insert into public.saas_costos(
      organizacion_id, sucursal_id, fecha, categoria, horas, costo_hora_usd,
      moneda, importe, tasa, monto_usd, descripcion, responsable
    ) values (
      c.organizacion_id, c.sucursal_id, v_fecha, d ->> 'categoria', v_horas, v_costo_hora,
      v_moneda, v_importe, v_tasa, v_usd, d ->> 'descripcion', btrim(p_operador)
    ) returning * into v;
    return jsonb_build_object('ok', true, 'costo', to_jsonb(v));

  elsif p_accion = 'revertir_costo' then
    select * into v from public.saas_costos where id = (d ->> 'id')::uuid for update;
    if not found then perform public.ops_error('Costo no encontrado', 404); end if;
    if v.revierte_id is not null or exists (select 1 from public.saas_costos where revierte_id = v.id) then
      perform public.ops_error('Este costo ya fue revertido o es una reversión', 409);
    end if;
    insert into public.saas_costos(
      organizacion_id, sucursal_id, fecha, categoria, horas, costo_hora_usd,
      moneda, importe, tasa, monto_usd, descripcion, responsable, revierte_id
    ) values (
      v.organizacion_id, v.sucursal_id, v.fecha,
      v.categoria, v.horas, v.costo_hora_usd, v.moneda, v.importe, v.tasa, v.monto_usd,
      d ->> 'motivo', btrim(p_operador), v.id
    ) returning * into v;
    return jsonb_build_object('ok', true, 'costo', to_jsonb(v));

  elsif p_accion = 'registrar_disposicion' then
    insert into public.saas_disposicion_pago(
      organizacion_id, sucursal_id, fecha, instalacion_usd, mensual_usd, notas, responsable
    ) values (
      c.organizacion_id, c.sucursal_id,
      coalesce((d ->> 'fecha')::date, (clock_timestamp() at time zone 'America/Caracas')::date),
      (d ->> 'instalacion_usd')::numeric, (d ->> 'mensual_usd')::numeric,
      d ->> 'notas', btrim(p_operador)
    ) returning * into w;
    return jsonb_build_object('ok', true, 'disposicion', to_jsonb(w));

  elsif p_accion = 'resumen' then
    v_desde := coalesce((d ->> 'desde')::date, date '1900-01-01');
    v_hasta := coalesce((d ->> 'hasta')::date, date '9999-12-31');
    if v_desde > v_hasta then perform public.ops_error('Rango de fechas inválido', 400); end if;
    v_margen := (d ->> 'margen_pct')::numeric;
    v_meses := (d ->> 'meses')::numeric;
    if v_margen is not null and (v_margen < 0 or v_margen >= 100) then
      perform public.ops_error('El margen debe ser mayor o igual a 0 y menor que 100', 400);
    end if;
    if v_meses is not null and v_meses <= 0 then
      perform public.ops_error('La cantidad de meses debe ser positiva', 400);
    end if;

    select coalesce(jsonb_object_agg(q.categoria, jsonb_build_object('horas', q.horas, 'monto_usd', q.monto)), '{}'::jsonb)
      into v_categorias
      from (
        select categoria,
               sum(case when revierte_id is null then horas else -horas end) as horas,
               sum(case when revierte_id is null then monto_usd else -monto_usd end) as monto
          from public.saas_costos
         where fecha between v_desde and v_hasta
         group by categoria
      ) q;

    select
      coalesce(sum(case when categoria in ('instalacion','capacitacion')
        then case when revierte_id is null then monto_usd else -monto_usd end else 0 end), 0),
      coalesce(sum(case when categoria not in ('instalacion','capacitacion')
        then case when revierte_id is null then monto_usd else -monto_usd end else 0 end), 0)
      into v_inicial, v_recurrente
      from public.saas_costos where fecha between v_desde and v_hasta;

    select jsonb_build_object(
      'registros', count(*),
      'instalacion_promedio_usd', round(avg(instalacion_usd), 2),
      'mensual_promedio_usd', round(avg(mensual_usd), 2),
      'mensual_minimo_usd', min(mensual_usd),
      'mensual_maximo_usd', max(mensual_usd)
    ) into v_disposicion
      from public.saas_disposicion_pago where fecha between v_desde and v_hasta;

    return jsonb_build_object(
      'ok', true,
      'moneda', 'USD',
      'categorias', v_categorias,
      'costo_inicial_usd', v_inicial,
      'costo_operativo_usd', v_recurrente,
      'costo_mensual_usd', case when v_meses is not null then round(v_recurrente / v_meses, 2) end,
      'precio_calculado_instalacion_usd', case when v_margen is not null then round(v_inicial / (1 - v_margen / 100), 2) end,
      'precio_calculado_mensual_usd', case when v_margen is not null and v_meses is not null
        then round((v_recurrente / v_meses) / (1 - v_margen / 100), 2) end,
      'disposicion_pago', v_disposicion
    );
  end if;
  perform public.ops_error('Acción desconocida', 400);
  return null;
end;
$$;

alter table public.saas_costos enable row level security;
alter table public.saas_disposicion_pago enable row level security;
revoke all on public.saas_costos, public.saas_disposicion_pago from public, anon, authenticated, service_role;
grant select on public.saas_costos, public.saas_disposicion_pago to service_role;
revoke all on function public.saas_costos_administrar(text, jsonb, text) from public, anon, authenticated, service_role;
grant execute on function public.saas_costos_administrar(text, jsonb, text) to service_role;

commit;
