-- Registro de pagos de solo agregado, auditoría e idempotencia.
begin;

lock table public.caja_turnos, public.pedidos, public.items in share row exclusive mode;

create or replace function public.ops_actor()
returns uuid language sql stable set search_path = public as $$
  select coalesce(nullif(current_setting('app.actor_id', true), '')::uuid, auth.uid());
$$;

create or replace function public.ops_error(p_message text, p_status integer default 409)
returns void language plpgsql set search_path = public as $$
begin
  raise exception using errcode = 'P0001', message = p_message, detail = 'ops_status=' || p_status::text;
end;
$$;

-- Orden de bloqueo: clave de idempotencia -> caja -> pedidos (por id) -> cupones -> ítems (por id).
create or replace function public.ops_lock_caja(p_exclusivo boolean default false)
returns void language plpgsql set search_path = public as $$
begin
  if p_exclusivo then
    perform pg_advisory_xact_lock(742001);
  else
    perform pg_advisory_xact_lock_shared(742001);
  end if;
end;
$$;

create or replace function public.ops_statement_lock()
returns trigger language plpgsql set search_path = public as $$
begin
  perform public.ops_lock_caja(tg_table_name = 'caja_turnos');
  return null;
end;
$$;

create table public.pagos (
  id uuid primary key default gen_random_uuid(),
  organizacion_id uuid not null default '00000000-0000-4000-8000-000000000001' references public.organizaciones(id),
  sucursal_id uuid not null default '00000000-0000-4000-8000-000000000002' references public.sucursales(id),
  pedido_id uuid not null,
  pedido_codigo text not null,
  tipo text not null check (tipo in ('cobro', 'devolucion', 'ajuste_historico')),
  pago_original_id uuid references public.pagos(id),
  metodo_pago text,
  moneda text not null check (moneda in ('USD', 'VES', 'USDT')),
  importe numeric(14,2) not null,
  tasa numeric(14,4),
  monto_usd numeric(14,2) not null,
  referencia text,
  usuario_id uuid,
  turno_id uuid references public.caja_turnos(id),
  origen text not null check (origen in ('caja','pos','web','reparto','gm','historico')),
  motivo text,
  created_at timestamptz not null default now(),
  check (
    (tipo = 'cobro' and monto_usd >= 0 and importe >= 0 and pago_original_id is null)
    or (tipo <> 'cobro' and monto_usd <= 0 and importe <= 0 and pago_original_id is not null)
  )
);
create index pagos_pedido_idx on public.pagos(pedido_id);
create index pagos_turno_idx on public.pagos(turno_id);
create index pagos_fecha_idx on public.pagos(organizacion_id, sucursal_id, created_at);
create unique index pagos_reverso_uidx on public.pagos(pago_original_id) where pago_original_id is not null;

-- Cobros recibidos sin turno abierto se incorporan al siguiente turno, sin modificar el libro.
create table public.pagos_turno_diferido (
  pago_id uuid primary key references public.pagos(id),
  organizacion_id uuid not null default '00000000-0000-4000-8000-000000000001' references public.organizaciones(id),
  sucursal_id uuid not null default '00000000-0000-4000-8000-000000000002' references public.sucursales(id),
  turno_id uuid not null references public.caja_turnos(id),
  created_at timestamptz not null default now()
);
create index pagos_turno_diferido_turno_idx on public.pagos_turno_diferido(turno_id);

create table public.auditoria (
  id bigint generated always as identity primary key,
  organizacion_id uuid not null default '00000000-0000-4000-8000-000000000001' references public.organizaciones(id),
  sucursal_id uuid not null default '00000000-0000-4000-8000-000000000002' references public.sucursales(id),
  tabla text not null,
  registro_id text,
  accion text not null,
  usuario_id uuid,
  actor_tipo text not null,
  cambios jsonb not null,
  created_at timestamptz not null default now()
);
create index auditoria_fecha_idx on public.auditoria(organizacion_id, created_at desc, id desc);
create index auditoria_registro_idx on public.auditoria(tabla, registro_id);

create table public.operaciones_idempotentes (
  organizacion_id uuid not null default '00000000-0000-4000-8000-000000000001' references public.organizaciones(id),
  sucursal_id uuid not null default '00000000-0000-4000-8000-000000000002' references public.sucursales(id),
  operacion text not null,
  clave text not null,
  actor text not null,
  solicitud_hash text not null,
  respuesta jsonb not null,
  created_at timestamptz not null default now(),
  primary key (organizacion_id, operacion, actor, clave)
);

alter table public.pedidos
  add column if not exists anulado_at timestamptz,
  add column if not exists anulado_por uuid,
  add column if not exists version integer not null default 0;

create or replace function public.ops_solo_agregar()
returns trigger language plpgsql set search_path = public as $$
begin
  -- Limpieza exclusiva de entornos de prueba, habilitada por una función de servicio.
  if current_setting('app.limpieza_pruebas', true) = '1' and tg_op = 'DELETE' then
    return old;
  end if;
  raise exception 'Este registro es de solo agregado';
end;
$$;

create or replace function public.ops_moneda(p_metodo text)
returns text language sql immutable set search_path = public as $$
  select case
    when p_metodo in ('efectivo_ves', 'pago_movil') then 'VES'
    when p_metodo = 'binance' then 'USDT'
    else 'USD'
  end;
$$;

-- Histórico: conserva la tasa y el importe guardados en cada pedido.
insert into public.pagos (
  pedido_id, pedido_codigo, tipo, metodo_pago, moneda, importe, tasa, monto_usd,
  referencia, usuario_id, turno_id, origen, created_at
)
select
  p.id, p.codigo, 'cobro', p.metodo_pago,
  case when public.ops_moneda(p.metodo_pago) = 'VES'
            and coalesce(p.tasa_usd_ves, 0) <= 0 and coalesce(p.total_bs, 0) <= 0
       then 'USD' else public.ops_moneda(p.metodo_pago) end,
  case when public.ops_moneda(p.metodo_pago) = 'VES' and p.total_bs > 0 then p.total_bs
       when public.ops_moneda(p.metodo_pago) = 'VES' and p.tasa_usd_ves > 0 then round(p.total_estimado * p.tasa_usd_ves, 2)
       else p.total_estimado end,
  p.tasa_usd_ves, p.total_estimado, p.pago_referencia,
  case when p.cobrado_entrega_at is not null then p.repartidor_id else p.atendido_por end,
  (select t.id from public.caja_turnos t
    where p.pagado_at >= t.abierto_at
      and (t.cerrado_at is null or p.pagado_at <= t.cerrado_at)
    order by t.abierto_at desc limit 1),
  'historico', p.pagado_at
from public.pedidos p
where p.pagado_at is not null;

-- El sistema anterior excluía los pedidos cancelados de caja y reportes.
-- Se conserva el cobro original y se registra el ajuste que reproduce esos totales.
insert into public.pagos (
  pedido_id, pedido_codigo, tipo, pago_original_id, metodo_pago, moneda, importe,
  tasa, monto_usd, referencia, usuario_id, turno_id, origen, motivo, created_at
)
select g.pedido_id, g.pedido_codigo, 'ajuste_historico', g.id, g.metodo_pago, g.moneda,
       -g.importe, g.tasa, -g.monto_usd, g.referencia, null, g.turno_id, 'historico',
       'Pedido cancelado antes de crear el registro de pagos', g.created_at
from public.pagos g
join public.pedidos p on p.id = g.pedido_id
where p.estado in ('cancelado', 'no_disponible');

do $$
declare
  esperado numeric;
  registrado numeric;
  faltantes integer;
begin
  select coalesce(sum(total_estimado), 0) into esperado from public.pedidos where pagado_at is not null;
  select coalesce(sum(monto_usd), 0) into registrado from public.pagos where tipo = 'cobro';
  select count(*) into faltantes from public.pedidos p
   where p.pagado_at is not null
     and not exists (select 1 from public.pagos g where g.pedido_id = p.id and g.tipo = 'cobro');
  if esperado <> registrado or faltantes > 0 then
    raise exception 'La conciliación de pagos históricos falló: pedidos %, pagos %, faltantes %',
      esperado, registrado, faltantes;
  end if;
end $$;

create or replace function public.ops_revertir_pagos(p_pedido_id uuid, p_motivo text, p_tipo text default 'devolucion')
returns void language plpgsql security definer set search_path = public as $$
declare
  v_turno uuid;
begin
  select id into v_turno from public.caja_turnos where estado = 'abierto' order by abierto_at desc limit 1;
  insert into public.pagos (
    organizacion_id, sucursal_id, pedido_id, pedido_codigo, tipo, pago_original_id,
    metodo_pago, moneda, importe, tasa, monto_usd, referencia, usuario_id, turno_id, origen, motivo
  )
  select g.organizacion_id, g.sucursal_id, g.pedido_id, g.pedido_codigo, p_tipo, g.id,
         g.metodo_pago, g.moneda, -g.importe, g.tasa, -g.monto_usd, g.referencia,
         public.ops_actor(), v_turno,
         case when public.ops_actor() is null then 'web'
              when exists (select 1 from public.profiles where user_id = public.ops_actor() and role = 'gm') then 'gm'
              else 'caja' end,
         p_motivo
  from public.pagos g
  where g.pedido_id = p_pedido_id and g.tipo = 'cobro'
    and not exists (select 1 from public.pagos r where r.pago_original_id = g.id);
end;
$$;

create or replace function public.ops_registrar_cobro(
  p_pedido public.pedidos, p_metodo text, p_usd numeric, p_referencia text,
  p_bs numeric default null, p_tasa numeric default null
)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_turno uuid;
  v_tasa numeric := coalesce(nullif(p_tasa, 0), nullif(p_pedido.tasa_usd_ves, 0));
  v_moneda text := public.ops_moneda(p_metodo);
  v_importe numeric := p_usd;
  v_origen text;
  v_actor uuid := public.ops_actor();
begin
  if v_tasa is null then
    select tasa into v_tasa from public.exchange_rates where moneda = 'USD' order by fecha desc limit 1;
  end if;
  if v_moneda = 'VES' then
    if p_bs is not null and (p_bs > 0 or p_usd = 0) then
      v_importe := p_bs;
    elsif v_tasa > 0 then
      v_importe := round(p_usd * v_tasa, 2);
    else
      -- Sin tasa disponible se conserva el equivalente en USD.
      v_moneda := 'USD';
    end if;
  end if;

  select id into v_turno from public.caja_turnos where estado = 'abierto' order by abierto_at desc limit 1;

  v_origen := nullif(current_setting('app.pago_origen', true), '');
  if v_origen is null then
    if p_pedido.cobrado_entrega_at is not null then v_origen := 'reparto';
    elsif p_pedido.canal in ('web', 'mesa') then v_origen := 'web';
    else v_origen := 'caja';
    end if;
  end if;

  insert into public.pagos (
    pedido_id, pedido_codigo, tipo, metodo_pago, moneda, importe, tasa, monto_usd,
    referencia, usuario_id, turno_id, origen
  ) values (
    p_pedido.id, p_pedido.codigo, 'cobro', p_metodo, v_moneda, v_importe, v_tasa, p_usd,
    coalesce(p_referencia, p_pedido.pago_referencia), v_actor, v_turno, v_origen
  );
end;
$$;

create or replace function public.ops_pedidos_before()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if coalesce(auth.role(), '') in ('anon', 'authenticated') then
      raise exception 'Los pedidos se anulan; no se eliminan';
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' then
    new.version := old.version + 1;

    if coalesce(auth.role(), '') in ('anon', 'authenticated')
       and (new.anulado_at is distinct from old.anulado_at or new.anulado_por is distinct from old.anulado_por) then
      raise exception 'La anulación pasa por caja';
    end if;

    if old.anulado_at is not null and new.estado is distinct from old.estado then
      perform public.ops_error('El pedido está anulado');
    end if;

    -- Un pedido cancelado no puede reabrirse y volver a consumir inventario o cupón.
    if old.estado in ('cancelado', 'no_disponible')
       and new.estado not in ('cancelado', 'no_disponible') then
      perform public.ops_error('Un pedido cancelado no se puede reabrir');
    end if;

    if new.estado in ('cancelado', 'no_disponible') and new.pagado_at is not null
       and old.pagado_at is null then
      perform public.ops_error('El pedido ya no admite cobro');
    end if;
  end if;
  return new;
end;
$$;

create trigger pedidos_zz_integridad
before update or delete on public.pedidos
for each row execute function public.ops_pedidos_before();

create or replace function public.ops_pedidos_pagos()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_partes jsonb;
  v_parte jsonb;
  v_tasa numeric;
  v_total numeric := 0;
  v_bs numeric;
begin
  if tg_op = 'INSERT' then
    if new.pagado_at is null then return new; end if;
  else
    if old.pagado_at is not null and new.pagado_at is null then
      perform public.ops_revertir_pagos(new.id, 'Cobro revertido', 'devolucion');
    elsif old.pagado_at is not null and new.pagado_at is not null
          and (new.total_estimado is distinct from old.total_estimado
               or new.metodo_pago is distinct from old.metodo_pago) then
      perform public.ops_error('Un pedido cobrado no admite cambios de importe o método de pago');
    end if;

    if new.estado in ('cancelado', 'no_disponible') and old.estado is distinct from new.estado then
      if current_setting('app.devolver', true) = '1' then
        perform public.ops_revertir_pagos(new.id, coalesce(new.motivo, 'Cancelación del pedido'), 'devolucion');
      end if;
    end if;

    if not (old.pagado_at is null and new.pagado_at is not null) then
      return new;
    end if;
  end if;

  v_tasa := coalesce(nullif(current_setting('app.tasa_cobro', true), '')::numeric, new.tasa_usd_ves);
  v_partes := nullif(current_setting('app.pagos_partes', true), '')::jsonb;

  if v_partes is not null then
    for v_parte in select value from jsonb_array_elements(v_partes) loop
      if (v_parte ->> 'pedido_id')::uuid = new.id then
        v_total := v_total + (v_parte ->> 'monto_usd')::numeric;
        perform public.ops_registrar_cobro(
          new, v_parte ->> 'metodo_pago', (v_parte ->> 'monto_usd')::numeric,
          v_parte ->> 'referencia',
          case when public.ops_moneda(v_parte ->> 'metodo_pago') = 'VES' and v_tasa > 0
               then round((v_parte ->> 'monto_usd')::numeric * v_tasa, 2) end,
          v_tasa
        );
      end if;
    end loop;
    if v_total <> new.total_estimado then
      perform public.ops_error('La suma de los pagos no coincide con el total del pedido', 400);
    end if;
  else
    if v_tasa is not null and new.tasa_usd_ves is not null and v_tasa <> new.tasa_usd_ves then
      v_bs := round(new.total_estimado * v_tasa, 2);
    else
      v_bs := new.total_bs;
    end if;
    perform public.ops_registrar_cobro(
      new, new.metodo_pago, new.total_estimado,
      nullif(current_setting('app.pago_referencia', true), ''), v_bs, v_tasa
    );
  end if;
  return new;
end;
$$;

create trigger pedidos_zz_pagos
after insert or update on public.pedidos
for each row execute function public.ops_pedidos_pagos();

-- Al abrir caja, incorpora los cobros recibidos desde el cierre anterior.
create or replace function public.ops_caja_abrir()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.estado = 'abierto' then
    insert into public.pagos_turno_diferido (organizacion_id, sucursal_id, pago_id, turno_id)
    select g.organizacion_id, g.sucursal_id, g.id, new.id
    from public.pagos g
    where g.turno_id is null and g.origen <> 'historico'
      and not exists (select 1 from public.pagos_turno_diferido d where d.pago_id = g.id);
  end if;
  return new;
end;
$$;

create trigger caja_turnos_asignar_diferidos
after insert on public.caja_turnos
for each row execute function public.ops_caja_abrir();

create or replace function public.ops_caja_inmutable()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.estado = 'cerrado' then
    perform public.ops_error('Un turno cerrado no se puede modificar');
  end if;
  return new;
end;
$$;
create trigger caja_turnos_inmutable
before update on public.caja_turnos
for each row execute function public.ops_caja_inmutable();

create trigger aaa_ops_lock before insert or update or delete on public.pedidos
for each statement execute function public.ops_statement_lock();
create trigger aaa_ops_lock before insert or update or delete on public.caja_turnos
for each statement execute function public.ops_statement_lock();

-- Auditoría: solo campos relevantes, tanto del servidor como del navegador.
create or replace function public.ops_auditar()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_cambios jsonb := '{}'::jsonb;
  v_key text;
  v_actor uuid := public.ops_actor();
  v_tipo text;
begin
  if tg_op <> 'INSERT' then v_old := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then v_new := to_jsonb(new); end if;

  for v_key in
    select jsonb_array_elements_text(tg_argv[0]::jsonb)
  loop
    if tg_op = 'INSERT' then
      if v_new ? v_key and v_new -> v_key <> 'null'::jsonb then
        v_cambios := v_cambios || jsonb_build_object(v_key, jsonb_build_object('antes', null, 'despues', v_new -> v_key));
      end if;
    elsif tg_op = 'DELETE' then
      if v_old ? v_key and v_old -> v_key <> 'null'::jsonb then
        v_cambios := v_cambios || jsonb_build_object(v_key, jsonb_build_object('antes', v_old -> v_key, 'despues', null));
      end if;
    elsif (v_old -> v_key) is distinct from (v_new -> v_key) then
      v_cambios := v_cambios || jsonb_build_object(v_key, jsonb_build_object('antes', v_old -> v_key, 'despues', v_new -> v_key));
    end if;
  end loop;

  if v_cambios = '{}'::jsonb then return null; end if;

  v_tipo := coalesce(nullif(current_setting('app.actor_tipo', true), ''),
                     case when v_actor is not null then 'staff' else coalesce(auth.role(), 'sistema') end);
  insert into public.auditoria(tabla, registro_id, accion, usuario_id, actor_tipo, cambios)
  values (
    tg_table_name,
    coalesce(v_new ->> 'id', v_old ->> 'id', v_new ->> 'user_id', v_old ->> 'user_id'),
    lower(tg_op), v_actor, v_tipo, v_cambios
  );
  return null;
end;
$$;

create trigger ops_auditoria after insert or update or delete on public.pedidos
for each row execute function public.ops_auditar(
 '["estado","total_estimado","subtotal","descuento","cupon_codigo","cupon_descuento","costo_envio","total_bs","items_json","pagado_at","metodo_pago","pago_referencia","motivo","anulado_at","repartidor_id","mesa_id"]'
);
create trigger ops_auditoria after insert or update or delete on public.items
for each row execute function public.ops_auditar('["titulo","precio","stock","disponible","disponible_manual","modificadores","categoria"]');
create trigger ops_auditoria after insert or update or delete on public.pagos
for each row execute function public.ops_auditar('["pedido_id","tipo","metodo_pago","moneda","importe","tasa","monto_usd","turno_id","origen","motivo"]');
create trigger ops_auditoria after insert or update or delete on public.stock_movimientos
for each row execute function public.ops_auditar('["item_id","delta","motivo","pedido_id","usuario_id"]');
create trigger ops_auditoria after insert or update or delete on public.caja_turnos
for each row execute function public.ops_auditar('["estado","fondo_usd","fondo_ves","total_esperado_usd","total_contado_usd","diferencia_usd"]');
create trigger ops_auditoria after insert or update or delete on public.profiles
for each row execute function public.ops_auditar('["role","alcance_reparto"]');
create trigger ops_auditoria after insert or update or delete on public.cupones
for each row execute function public.ops_auditar('["codigo","tipo","valor","minimo_usd","max_usos","activo","starts_at","ends_at"]');
create trigger ops_auditoria after insert or update or delete on public.promotions
for each row execute function public.ops_auditar('["titulo","nombre","descuento_pct","activo","starts_at","ends_at"]');

-- Inventario: toda modificación de existencias deja un movimiento.
create or replace function public.ops_stock_movimiento_actor()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.usuario_id is null then new.usuario_id := public.ops_actor(); end if;
  return new;
end;
$$;
create trigger ops_stock_movimiento_actor before insert on public.stock_movimientos
for each row execute function public.ops_stock_movimiento_actor();

create or replace function public.ops_items_stock_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.stock is distinct from old.stock
     and coalesce(auth.role(), '') in ('anon', 'authenticated')
     and pg_trigger_depth() = 1
     and coalesce(current_setting('app.stock_rpc', true), '') <> '1' then
    perform public.ops_error('Cambiá las existencias mediante un movimiento de inventario. Recargá la página.');
  end if;

  if tg_op = 'UPDATE' and new.stock is not null
     and (new.stock is distinct from old.stock
          or new.disponible_manual is distinct from old.disponible_manual) then
    new.disponible := coalesce(new.disponible_manual, true) and new.stock > 0;
  elsif tg_op = 'UPDATE' and new.stock = 0 and new.disponible then
    new.disponible := false;
  end if;
  return new;
end;
$$;
create trigger ops_items_stock_guard before update on public.items
for each row execute function public.ops_items_stock_guard();

create or replace function public.ops_items_stock_log()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('app.stock_registrado', true), '') = '1' then
    return null;
  end if;
  if tg_op = 'INSERT' then
    if new.stock is not null then
      insert into public.stock_movimientos(item_id, delta, motivo, usuario_id)
      values (new.id, new.stock, 'inicial', public.ops_actor());
    end if;
  elsif new.stock is distinct from old.stock then
    insert into public.stock_movimientos(item_id, delta, motivo, usuario_id)
    values (new.id, coalesce(new.stock, 0) - coalesce(old.stock, 0),
            case when new.stock is null then 'desactivar_control'
                 when old.stock is null then 'activar_control'
                 else 'edicion_catalogo' end,
            public.ops_actor());
  end if;
  return null;
end;
$$;
create trigger ops_items_stock_log after insert or update of stock on public.items
for each row execute function public.ops_items_stock_log();


do $$
declare
  t text;
begin
  foreach t in array array['pagos','pagos_turno_diferido','auditoria','operaciones_idempotentes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert on public.%I to service_role', t);
  end loop;
  foreach t in array array['pagos','pagos_turno_diferido','auditoria'] loop
    execute format('create trigger ops_solo_agregar before update or delete on public.%I for each row execute function public.ops_solo_agregar()', t);
  end loop;
end $$;

grant select, insert, update, delete on public.operaciones_idempotentes to service_role;
grant usage, select on sequence public.auditoria_id_seq to service_role;

create policy pagos_staff_read on public.pagos for select to authenticated
  using (public.staff_role() in ('gm','recepcion'));
create policy pagos_diferidos_staff_read on public.pagos_turno_diferido for select to authenticated
  using (public.staff_role() in ('gm','recepcion'));
create policy auditoria_gm_read on public.auditoria for select to authenticated
  using (public.is_gm());
grant select on public.pagos, public.pagos_turno_diferido, public.auditoria to authenticated;

commit;
