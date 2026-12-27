-- Fase 2: suscripción de una instalación dedicada, controlada por la plataforma.
-- Sin fila de suscripción, la instalación existente conserva su funcionamiento.
begin;
set local lock_timeout = '10s';

create table public.saas_suscripcion (
  singleton boolean primary key default true check (singleton),
  organizacion_id uuid not null unique references public.organizaciones(id),
  sucursal_id uuid not null,
  estado_manual text not null default 'activa'
    check (estado_manual in ('activa','suspendida','solo_lectura','cancelada')),
  vencimiento timestamptz not null,
  aviso_dias integer not null default 5 check (aviso_dias between 0 and 60),
  gracia_dias integer not null default 5 check (gracia_dias between 0 and 90),
  bloqueo_dias integer not null default 5 check (bloqueo_dias between 0 and 90),
  moneda text not null default 'USD' check (moneda = 'USD'),
  precio_mensual_usd numeric(14,2) check (precio_mensual_usd > 0 and precio_mensual_usd < 1000000000),
  precio_instalacion_usd numeric(14,2) check (precio_instalacion_usd >= 0 and precio_instalacion_usd < 1000000000),
  tasa_fuente text not null default 'bcv' check (tasa_fuente in ('bcv','manual')),
  tasa_manual numeric(14,4) check (tasa_manual > 0 and tasa_manual < 1000000000),
  contrato_referencia text not null check (char_length(btrim(contrato_referencia)) between 1 and 200),
  piloto_inicio date not null,
  piloto_dias integer not null check (piloto_dias between 30 and 45),
  version text not null check (char_length(btrim(version)) between 1 and 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organizacion_id, sucursal_id) references public.sucursales(organizacion_id, id),
  check (tasa_fuente <> 'manual' or tasa_manual is not null)
);

create table public.saas_pagos (
  id uuid primary key default gen_random_uuid(),
  organizacion_id uuid not null references public.organizaciones(id),
  sucursal_id uuid not null,
  concepto text not null check (concepto in ('instalacion','mensualidad')),
  metodo text not null check (metodo in ('efectivo','pago_movil','transferencia','zelle','binance','tarjeta','otro')),
  moneda text not null check (moneda in ('USD','VES','USDT')),
  importe numeric(14,2) not null check (importe > 0 and importe < 1000000000),
  tasa numeric(14,4),
  tasa_fuente text,
  tasa_fecha date,
  monto_usd numeric(14,2) not null check (monto_usd > 0 and monto_usd < 1000000000),
  referencia text,
  referencia_normalizada text,
  fecha date not null,
  ciclo timestamptz,
  renovado boolean not null default false,
  vencimiento_anterior timestamptz,
  vencimiento_nuevo timestamptz,
  clave text unique,
  solicitud jsonb not null,
  operador text not null,
  created_at timestamptz not null default now(),
  foreign key (organizacion_id, sucursal_id) references public.sucursales(organizacion_id, id),
  check (metodo = 'efectivo' or (referencia_normalizada is not null and referencia_normalizada <> ''))
);
create unique index saas_pagos_referencia_uidx on public.saas_pagos(referencia_normalizada)
  where referencia_normalizada is not null;

create table public.saas_auditoria (
  id bigint generated always as identity primary key,
  organizacion_id uuid not null references public.organizaciones(id),
  sucursal_id uuid not null,
  accion text not null,
  actor text not null,
  detalle jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  foreign key (organizacion_id, sucursal_id) references public.sucursales(organizacion_id, id)
);
create index saas_auditoria_fecha_idx on public.saas_auditoria(created_at desc, id desc);

create or replace function public.saas_inmutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Este registro es de solo agregado';
end;
$$;

create trigger saas_pagos_inmutable before update or delete on public.saas_pagos
  for each row execute function public.saas_inmutable();
create trigger saas_auditoria_inmutable before update or delete on public.saas_auditoria
  for each row execute function public.saas_inmutable();

create or replace function public.saas_contexto()
returns table (organizacion_id uuid, sucursal_id uuid)
language plpgsql stable security definer set search_path = '' as $$
declare n integer;
begin
  return query select s.organizacion_id, s.sucursal_id from public.saas_suscripcion s where s.singleton;
  if found then return; end if;
  select count(*) into n from public.organizaciones;
  if n <> 1 then
    perform public.ops_error('No se pudo determinar la organización de esta instalación', 409);
  end if;
  return query select b.organizacion_id, b.id from public.sucursales b where b.es_predeterminada;
end;
$$;

create or replace function public.saas_auditar(p_accion text, p_actor text, p_detalle jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare c record;
begin
  select * into c from public.saas_contexto();
  if c.organizacion_id is null then
    perform public.ops_error('Organización no encontrada', 409);
  end if;
  insert into public.saas_auditoria(organizacion_id, sucursal_id, accion, actor, detalle)
  values (c.organizacion_id, c.sucursal_id, p_accion, p_actor, coalesce(p_detalle, '{}'::jsonb));
end;
$$;

create or replace function public.saas_calcular_estado(s public.saas_suscripcion, p_ahora timestamptz)
returns text language sql immutable set search_path = '' as $$
  select case
    when s.organizacion_id is null then 'sin_configurar'
    when s.estado_manual = 'cancelada' then 'cancelada'
    when s.estado_manual = 'solo_lectura' then 'solo_lectura'
    when p_ahora >= s.vencimiento + make_interval(days => s.gracia_dias + s.bloqueo_dias) then 'solo_lectura'
    when s.estado_manual = 'suspendida' then 'bloqueo_pedidos'
    when p_ahora >= s.vencimiento + make_interval(days => s.gracia_dias) then 'bloqueo_pedidos'
    when p_ahora >= s.vencimiento then 'gracia'
    when p_ahora >= s.vencimiento - make_interval(days => s.aviso_dias) and s.aviso_dias > 0 then 'aviso'
    else 'activa'
  end;
$$;

create or replace function public.saas_estado()
returns text language sql volatile security definer set search_path = '' as $$
  select coalesce(
    (select public.saas_calcular_estado(s, clock_timestamp()) from public.saas_suscripcion s where s.singleton),
    'sin_configurar'
  );
$$;

create or replace function public.saas_consultar()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.saas_suscripcion%rowtype;
begin
  select * into s from public.saas_suscripcion where singleton;
  if not found then
    return jsonb_build_object('configurada', false, 'estado', 'sin_configurar');
  end if;
  return jsonb_build_object(
    'configurada', true,
    'estado', public.saas_calcular_estado(s, clock_timestamp()),
    'suscripcion', to_jsonb(s) - 'singleton',
    'inicio_bloqueo', s.vencimiento + make_interval(days => s.gracia_dias),
    'inicio_solo_lectura', s.vencimiento + make_interval(days => s.gracia_dias + s.bloqueo_dias)
  );
end;
$$;

create or replace function public.saas_escritura_general_permitida()
returns boolean language sql volatile security definer set search_path = '' as $$
  select public.saas_estado() not in ('solo_lectura','cancelada');
$$;

create or replace function public.saas_pedido_abierto(p jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(
    p ->> 'anulado_at' is null
    and p ->> 'estado' not in ('cancelado','no_disponible')
    and (p ->> 'estado' <> 'entregado' or p ->> 'pagado_at' is null),
    false
  );
$$;

create or replace function public.saas_denegar(p_estado text)
returns void language plpgsql set search_path = '' as $$
begin
  if p_estado = 'bloqueo_pedidos' then
    perform public.ops_error('La suscripción no permite crear pedidos nuevos. Podés terminar los pedidos en curso.', 402);
  else
    perform public.ops_error('La suscripción está en modo de solo lectura. Podés exportar los datos y terminar los pedidos en curso.', 402);
  end if;
end;
$$;

-- Evita usar un pedido abierto para agregar una venta nueva durante la restricción.
create or replace function public.saas_amplia_pedido(o public.pedidos, n public.pedidos)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  old_qty numeric := 0;
  new_qty numeric := 0;
begin
  if n.estado in ('cancelado','no_disponible') then return false; end if;
  if o.items_json is not distinct from n.items_json then
    return coalesce(n.total_estimado, 0) > coalesce(o.total_estimado, 0);
  end if;
  if jsonb_typeof(o.items_json) <> 'array' or jsonb_typeof(n.items_json) <> 'array' then
    return true;
  end if;
  select coalesce(sum(coalesce((e ->> 'qty')::numeric, 0)), 0) into old_qty from jsonb_array_elements(o.items_json) e;
  select coalesce(sum(coalesce((e ->> 'qty')::numeric, 0)), 0) into new_qty from jsonb_array_elements(n.items_json) e;
  if new_qty > old_qty then return true; end if;

  -- El cliente puede sustituir productos no disponibles de un pedido pendiente.
  if o.estado = 'ajuste_pendiente' and jsonb_array_length(n.items_json) <= jsonb_array_length(o.items_json) then
    return false;
  end if;

  if coalesce(n.total_estimado, 0) > coalesce(o.total_estimado, 0) then return true; end if;
  return exists (
    select 1
    from (
      select e ->> 'id' as id, sum(coalesce((e ->> 'qty')::numeric, 0)) as qty
      from jsonb_array_elements(n.items_json) e group by e ->> 'id'
    ) nuevos
    left join (
      select e ->> 'id' as id, sum(coalesce((e ->> 'qty')::numeric, 0)) as qty
      from jsonb_array_elements(o.items_json) e group by e ->> 'id'
    ) anteriores on anteriores.id = nuevos.id
    where nuevos.qty > coalesce(anteriores.qty, 0)
  );
end;
$$;

create or replace function public.saas_guardia()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_estado text;
  o jsonb;
  n jsonb;
  t text := tg_table_name;
  v_diff text[];
  v_hay_abiertos boolean;
begin
  -- Acceso rápido para instalaciones sin suscripción.
  if not exists (select 1 from public.saas_suscripcion) then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;

  v_estado := public.saas_estado();
  if v_estado not in ('bloqueo_pedidos','solo_lectura','cancelada') then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;

  -- Limpieza de pruebas: solo si la propia base la tiene habilitada.
  if current_setting('app.limpieza_pruebas', true) = '1'
     and coalesce((select habilitada from public.control_limpieza_pruebas where id), false) then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;

  if tg_op = 'TRUNCATE' then
    perform public.saas_denegar(v_estado);
  end if;

  if t = 'pedidos' then
    if tg_op = 'INSERT' then perform public.saas_denegar(v_estado); end if;
    if tg_op = 'UPDATE' then
      if public.saas_amplia_pedido(old, new) then
        perform public.saas_denegar(v_estado);
      end if;
      if v_estado = 'bloqueo_pedidos' then return new; end if;

      o := to_jsonb(old);
      n := to_jsonb(new);
      select coalesce(array_agg(k), array[]::text[]) into v_diff
        from jsonb_object_keys(n) k where (n -> k) is distinct from (o -> k);

      if pg_trigger_depth() > 1 and v_diff <@ array['stock_reservado','version'] then
        return new;
      end if;

      if public.saas_pedido_abierto(o) then
        if new.id is distinct from old.id or new.codigo is distinct from old.codigo
           or new.created_at is distinct from old.created_at
           or new.canal is distinct from old.canal then
          perform public.saas_denegar(v_estado);
        end if;
        if old.estado = 'entregado' and new.estado not in ('entregado','cancelado','no_disponible') then
          perform public.saas_denegar(v_estado);
        end if;
        if old.pagado_at is not null and new.pagado_at is null then
          perform public.saas_denegar(v_estado);
        end if;
        return new;
      end if;
      perform public.saas_denegar(v_estado);
    end if;
    if v_estado = 'bloqueo_pedidos' and tg_op = 'DELETE' then return old; end if;
    perform public.saas_denegar(v_estado);
  end if;

  if v_estado = 'bloqueo_pedidos' then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;

  -- Modo de solo lectura o cancelación: únicamente lo necesario para terminar pedidos.
  if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then n := to_jsonb(new); end if;
  if tg_op = 'UPDATE' then
    select coalesce(array_agg(k), array[]::text[]) into v_diff
      from jsonb_object_keys(n) k where (n -> k) is distinct from (o -> k);
  end if;

  if t in ('auditoria','operaciones_idempotentes') and tg_op = 'INSERT' then return new; end if;

  if t = 'pagos' and tg_op = 'INSERT' then
    if exists (select 1 from public.pedidos p where p.id = (n ->> 'pedido_id')::uuid) then
      if n ->> 'tipo' = 'devolucion' then return new; end if;
      if exists (select 1 from public.pedidos p where p.id = (n ->> 'pedido_id')::uuid
                 and (public.saas_pedido_abierto(to_jsonb(p))
                      or (p.pagado_at is not null and p.estado = 'entregado' and pg_trigger_depth() > 1))) then
        return new;
      end if;
    end if;
  end if;

  if t = 'pagos_turno_diferido' and tg_op = 'INSERT' and pg_trigger_depth() > 1 then return new; end if;

  if t = 'stock_movimientos' and tg_op = 'INSERT' and pg_trigger_depth() > 1
     and n ->> 'pedido_id' is not null then return new; end if;

  if t = 'items' and tg_op = 'UPDATE' then
    if pg_trigger_depth() > 1 and v_diff <@ array['stock','disponible','updated_at'] then return new; end if;
    -- Marcar un producto agotado al resolver un pedido existente.
    if v_diff <@ array['disponible','disponible_manual','updated_at']
       and (n ->> 'disponible')::boolean = false
       and (n ->> 'disponible_manual')::boolean = false
       and exists (select 1 from public.pedidos p where p.estado = 'ajuste_pendiente') then
      return new;
    end if;
  end if;

  if t = 'cupones' and tg_op = 'UPDATE' and pg_trigger_depth() > 1
     and v_diff <@ array['usos_actuales']
     and (n ->> 'usos_actuales')::integer <= (o ->> 'usos_actuales')::integer then
    return new;
  end if;

  select exists (select 1 from public.pedidos p where public.saas_pedido_abierto(to_jsonb(p))) into v_hay_abiertos;

  if t = 'caja_turnos' then
    if tg_op = 'UPDATE' and o ->> 'estado' = 'abierto' then return new; end if;
    if tg_op = 'INSERT' and n ->> 'estado' = 'abierto' and (
      v_hay_abiertos or exists (
        select 1 from public.pagos g where g.turno_id is null and g.origen <> 'historico'
          and not exists (select 1 from public.pagos_turno_diferido d where d.pago_id = g.id)
      )
    ) then return new; end if;
  end if;

  if t = 'repartidor_ubicaciones' then
    if tg_op = 'DELETE' then return old; end if;
    if tg_op = 'UPDATE' and (n ->> 'en_turno')::boolean = false then return new; end if;
    if exists (select 1 from public.pedidos p where public.saas_pedido_abierto(to_jsonb(p)) and p.tipo = 'delivery') then
      return new;
    end if;
  end if;

  if t = 'caja_desbloqueo' then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;
  if t = 'caja_pin' and tg_op = 'UPDATE'
     and v_diff <@ array['intentos','bloqueado_hasta','updated_at'] then return new; end if;

  if t = 'exchange_rates' and tg_op in ('INSERT','UPDATE') then return new; end if;

  perform public.saas_denegar(v_estado);
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Administración de la plataforma
-- ---------------------------------------------------------------------------
create or replace function public.saas_administrar(p_accion text, p_datos jsonb, p_operador text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s public.saas_suscripcion%rowtype;
  anterior public.saas_suscripcion%rowtype;
  d jsonb := coalesce(p_datos, '{}'::jsonb);
  v_org uuid;
  v_suc uuid;
  v_permitidos text[];
  v_pago public.saas_pagos%rowtype;
  v_prev public.saas_pagos%rowtype;
  v_moneda text;
  v_importe numeric;
  v_tasa numeric;
  v_fuente text;
  v_tasa_fecha date;
  v_usd numeric;
  v_ref text;
  v_fecha date;
  v_meses integer;
  v_acumulado numeric;
  v_esperado numeric;
  v_nuevo timestamptz;
  v_hoy date := (clock_timestamp() at time zone 'America/Caracas')::date;
begin
  if p_operador is null or char_length(btrim(p_operador)) not between 1 and 120 then
    perform public.ops_error('Indicá el operador de la plataforma', 400);
  end if;
  if jsonb_typeof(d) <> 'object' then perform public.ops_error('Datos inválidos', 400); end if;

  perform pg_advisory_xact_lock(742045);
  select * into s from public.saas_suscripcion where singleton for update;
  anterior := s;

  v_permitidos := case p_accion
    when 'configurar' then array['organizacion_id','vencimiento','aviso_dias','gracia_dias','bloqueo_dias','moneda',
      'precio_mensual_usd','precio_instalacion_usd','tasa_fuente','tasa_manual','contrato_referencia',
      'piloto_inicio','piloto_dias','version']
    when 'suspender' then array['modo','motivo']
    when 'reactivar' then array['vencimiento','motivo']
    when 'cancelar' then array['motivo']
    when 'registrar_pago' then array['concepto','metodo','moneda','importe','referencia','fecha','meses','tasa','clave']
    else null end;
  if v_permitidos is null then perform public.ops_error('Acción desconocida', 400); end if;
  if exists (select 1 from jsonb_object_keys(d) k where not (k = any(v_permitidos))) then
    perform public.ops_error('Campo no permitido', 400);
  end if;

  if p_accion = 'configurar' then
    if s.organizacion_id is null then
      if nullif(d ->> 'organizacion_id','') is not null then
        v_org := (d ->> 'organizacion_id')::uuid;
        select b.id into v_suc from public.sucursales b where b.organizacion_id = v_org and b.es_predeterminada;
      else
        select c.organizacion_id, c.sucursal_id into v_org, v_suc from public.saas_contexto() c;
      end if;
      if v_org is null or v_suc is null then perform public.ops_error('Organización o sucursal no encontrada', 400); end if;

      insert into public.saas_suscripcion (
        organizacion_id, sucursal_id, vencimiento, aviso_dias, gracia_dias, bloqueo_dias, moneda,
        precio_mensual_usd, precio_instalacion_usd, tasa_fuente, tasa_manual, contrato_referencia,
        piloto_inicio, piloto_dias, version
      ) values (
        v_org, v_suc, (d ->> 'vencimiento')::timestamptz,
        coalesce((d ->> 'aviso_dias')::integer, 5),
        coalesce((d ->> 'gracia_dias')::integer, 5),
        coalesce((d ->> 'bloqueo_dias')::integer, 5),
        coalesce(d ->> 'moneda','USD'),
        (d ->> 'precio_mensual_usd')::numeric,
        (d ->> 'precio_instalacion_usd')::numeric,
        coalesce(d ->> 'tasa_fuente','bcv'),
        (d ->> 'tasa_manual')::numeric,
        d ->> 'contrato_referencia',
        (d ->> 'piloto_inicio')::date,
        coalesce((d ->> 'piloto_dias')::integer, 30),
        d ->> 'version'
      ) returning * into s;
    else
      if d ? 'organizacion_id' and (d ->> 'organizacion_id')::uuid is distinct from s.organizacion_id then
        perform public.ops_error('La organización de la suscripción no se puede cambiar', 409);
      end if;
      if d ? 'version' and (d ->> 'version') is distinct from s.version
         and v_hoy < s.piloto_inicio + s.piloto_dias then
        perform public.ops_error('La versión del piloto se mantiene durante el período acordado', 409);
      end if;
      if (d ? 'piloto_inicio' or d ? 'piloto_dias')
         and (coalesce((d ->> 'piloto_inicio')::date, s.piloto_inicio) <> s.piloto_inicio
              or coalesce((d ->> 'piloto_dias')::integer, s.piloto_dias) <> s.piloto_dias)
         and v_hoy < s.piloto_inicio + s.piloto_dias then
        perform public.ops_error('El período del piloto ya está definido', 409);
      end if;
      s := jsonb_populate_record(s, d - 'organizacion_id');
      update public.saas_suscripcion set
        vencimiento = s.vencimiento, aviso_dias = s.aviso_dias, gracia_dias = s.gracia_dias,
        bloqueo_dias = s.bloqueo_dias, moneda = s.moneda,
        precio_mensual_usd = s.precio_mensual_usd, precio_instalacion_usd = s.precio_instalacion_usd,
        tasa_fuente = s.tasa_fuente, tasa_manual = s.tasa_manual,
        contrato_referencia = s.contrato_referencia, piloto_inicio = s.piloto_inicio,
        piloto_dias = s.piloto_dias, version = s.version, updated_at = now()
      where singleton returning * into s;
    end if;
  else
    if s.organizacion_id is null then perform public.ops_error('Primero configurá la suscripción', 409); end if;

    if p_accion in ('suspender','reactivar','cancelar')
       and coalesce(char_length(btrim(d ->> 'motivo')), 0) not between 1 and 500 then
      perform public.ops_error('Indicá el motivo', 400);
    end if;

    if p_accion = 'suspender' then
      if s.estado_manual = 'cancelada' then perform public.ops_error('La suscripción está cancelada', 409); end if;
      if coalesce(d ->> 'modo','bloqueo_pedidos') not in ('bloqueo_pedidos','solo_lectura') then
        perform public.ops_error('Modo de suspensión inválido', 400);
      end if;
      update public.saas_suscripcion
         set estado_manual = case when d ->> 'modo' = 'solo_lectura' then 'solo_lectura' else 'suspendida' end,
             updated_at = now()
       where singleton returning * into s;

    elsif p_accion = 'cancelar' then
      update public.saas_suscripcion set estado_manual = 'cancelada', updated_at = now()
       where singleton returning * into s;

    elsif p_accion = 'reactivar' then
      v_nuevo := coalesce((d ->> 'vencimiento')::timestamptz, s.vencimiento);
      if v_nuevo <= clock_timestamp() then
        perform public.ops_error('Registrá un pago o indicá un vencimiento futuro para reactivar', 409);
      end if;
      update public.saas_suscripcion set estado_manual = 'activa', vencimiento = v_nuevo, updated_at = now()
       where singleton returning * into s;

    elsif p_accion = 'registrar_pago' then
      if nullif(d ->> 'clave','') is not null then
        select * into v_prev from public.saas_pagos where clave = d ->> 'clave';
        if found then
          if v_prev.solicitud is distinct from d then
            perform public.ops_error('La clave de idempotencia ya se usó con otros datos', 409);
          end if;
          return jsonb_build_object('ok', true, 'repetido', true, 'pago', to_jsonb(v_prev) - 'solicitud',
                                    'estado', public.saas_consultar());
        end if;
      end if;

      v_moneda := d ->> 'moneda';
      v_importe := (d ->> 'importe')::numeric;
      v_fecha := coalesce((d ->> 'fecha')::date, v_hoy);
      v_meses := coalesce((d ->> 'meses')::integer, 1);
      if v_meses not between 1 and 12 then perform public.ops_error('Cantidad de meses inválida', 400); end if;
      if v_fecha > v_hoy then perform public.ops_error('La fecha del pago no puede ser futura', 400); end if;
      if v_importe is null or v_importe <= 0 or v_importe >= 1000000000 or v_importe <> round(v_importe, 2) then
        perform public.ops_error('Importe inválido', 400);
      end if;
      v_ref := nullif(upper(regexp_replace(coalesce(d ->> 'referencia',''), '[^[:alnum:]]', '', 'g')), '');
      if coalesce(d ->> 'metodo','') <> 'efectivo' and v_ref is null then
        perform public.ops_error('La referencia del pago es obligatoria', 400);
      end if;
      if v_ref is not null and exists (select 1 from public.saas_pagos where referencia_normalizada = v_ref) then
        perform public.ops_error('Esta referencia de pago ya está registrada', 409);
      end if;

      if v_moneda = 'USD' then
        v_usd := v_importe;
      elsif v_moneda = 'VES' then
        if s.tasa_fuente = 'manual' then
          v_tasa := s.tasa_manual;
          v_fuente := 'manual';
          v_tasa_fecha := v_fecha;
        else
          select e.tasa, e.fecha into v_tasa, v_tasa_fecha
            from public.exchange_rates e
           where e.moneda = 'USD' and e.fecha <= v_fecha and e.tasa > 0
             and lower(coalesce(e.fuente,'')) like '%bcv%'
           order by e.fecha desc limit 1;
          v_fuente := 'bcv';
        end if;
        if v_tasa is null or v_tasa <= 0 then
          perform public.ops_error('No hay una tasa disponible para convertir bolívares', 409);
        end if;
        if d ? 'tasa' and (d ->> 'tasa')::numeric is distinct from v_tasa then
          perform public.ops_error('La tasa indicada no coincide con la tasa configurada', 409);
        end if;
        v_usd := round(v_importe / v_tasa, 2);
      elsif v_moneda = 'USDT' then
        -- USDT requiere una equivalencia explícita a USD registrada por la plataforma.
        v_tasa := (d ->> 'tasa')::numeric;
        if v_tasa is null or v_tasa <= 0 or v_tasa >= 1000000000 then
          perform public.ops_error('Indicá cuántos USDT equivalen a 1 USD', 400);
        end if;
        v_fuente := 'manual';
        v_tasa_fecha := v_fecha;
        v_usd := round(v_importe / v_tasa, 2);
      else
        perform public.ops_error('Moneda inválida', 400);
      end if;

      if d ->> 'concepto' = 'mensualidad' then
        if s.precio_mensual_usd is null then
          perform public.ops_error('Configurá el precio mensual antes de registrar mensualidades', 409);
        end if;
        select coalesce(sum(p.monto_usd), 0) into v_acumulado
          from public.saas_pagos p
         where p.concepto = 'mensualidad' and p.ciclo = s.vencimiento and not p.renovado;
        v_esperado := s.precio_mensual_usd * v_meses;
        -- Tolerancia de un centavo por redondeo de la conversión.
        if v_acumulado + v_usd >= v_esperado - 0.01 then
          v_nuevo := greatest(s.vencimiento, clock_timestamp()) + make_interval(months => v_meses);
        end if;
      elsif d ->> 'concepto' = 'instalacion' then
        if s.precio_instalacion_usd is null then
          perform public.ops_error('Configurá el precio de instalación antes de registrar ese pago', 409);
        end if;
      else
        perform public.ops_error('Concepto de pago inválido', 400);
      end if;

      insert into public.saas_pagos (
        organizacion_id, sucursal_id, concepto, metodo, moneda, importe, tasa, tasa_fuente, tasa_fecha,
        monto_usd, referencia, referencia_normalizada, fecha, ciclo, renovado,
        vencimiento_anterior, vencimiento_nuevo, clave, solicitud, operador
      ) values (
        s.organizacion_id, s.sucursal_id, d ->> 'concepto', d ->> 'metodo', v_moneda, v_importe,
        v_tasa, v_fuente, v_tasa_fecha, v_usd, nullif(btrim(d ->> 'referencia'),''), v_ref, v_fecha,
        case when d ->> 'concepto' = 'mensualidad' then s.vencimiento end,
        v_nuevo is not null, s.vencimiento, coalesce(v_nuevo, s.vencimiento),
        nullif(d ->> 'clave',''), d, btrim(p_operador)
      ) returning * into v_pago;

      if v_nuevo is not null then
        update public.saas_suscripcion set
          vencimiento = v_nuevo,
          estado_manual = case when estado_manual = 'cancelada' then 'cancelada' else 'activa' end,
          updated_at = now()
        where singleton returning * into s;
      end if;
    end if;
  end if;

  perform public.saas_auditar(
    'suscripcion.' || p_accion, 'plataforma:' || btrim(p_operador),
    jsonb_build_object(
      'antes', case when anterior.organizacion_id is null then null else to_jsonb(anterior) - 'singleton' end,
      'despues', to_jsonb(s) - 'singleton',
      'motivo', d ->> 'motivo',
      'pago_id', v_pago.id
    )
  );
  return jsonb_build_object(
    'ok', true,
    'estado', public.saas_consultar(),
    'pago', case when v_pago.id is null then null else to_jsonb(v_pago) - 'solicitud' end
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Restricciones sobre todas las tablas del negocio
-- ---------------------------------------------------------------------------
do $$
declare t record;
begin
  for t in
    select c.relname
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r','p')
       and c.relname not like 'saas\_%'
  loop
    execute format(
      'create trigger zzzz_saas_guardia before insert or update or delete on public.%I for each row execute function public.saas_guardia()',
      t.relname
    );
    execute format(
      'create trigger zzzz_saas_truncate before truncate on public.%I for each statement execute function public.saas_guardia()',
      t.relname
    );
  end loop;

  foreach t.relname in array array['saas_suscripcion','saas_pagos','saas_auditoria']::name[] loop
    execute format('alter table public.%I enable row level security', t.relname);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t.relname);
    execute format('grant select on public.%I to service_role', t.relname);
  end loop;
end $$;

create policy saas_storage_insert on storage.objects as restrictive for insert to anon, authenticated
  with check ((select public.saas_escritura_general_permitida()));
create policy saas_storage_update on storage.objects as restrictive for update to anon, authenticated
  using ((select public.saas_escritura_general_permitida()))
  with check ((select public.saas_escritura_general_permitida()));
create policy saas_storage_delete on storage.objects as restrictive for delete to anon, authenticated
  using ((select public.saas_escritura_general_permitida()));

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname like 'saas\_%'
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.sig);
  end loop;
end $$;

grant execute on function public.saas_consultar() to service_role;
grant execute on function public.saas_administrar(text, jsonb, text) to service_role;
grant execute on function public.saas_escritura_general_permitida() to anon, authenticated, service_role;

commit;
