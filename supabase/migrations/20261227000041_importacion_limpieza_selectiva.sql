-- Importación transaccional del catálogo y borrado selectivo de pedidos de prueba.
begin;
set local lock_timeout = '10s';

create table public.instalacion_clientes_prueba (
  cliente_id uuid primary key references public.clientes(id) on delete cascade,
  pedido_id uuid not null,
  organizacion_id uuid not null default '00000000-0000-4000-8000-000000000001' references public.organizaciones(id),
  sucursal_id uuid not null default '00000000-0000-4000-8000-000000000002' references public.sucursales(id)
);

create table public.instalacion_comprobantes_pendientes (
  path text primary key,
  organizacion_id uuid not null default '00000000-0000-4000-8000-000000000001' references public.organizaciones(id),
  sucursal_id uuid not null default '00000000-0000-4000-8000-000000000002' references public.sucursales(id),
  created_at timestamptz not null default now()
);

create table public.catalogo_importaciones (
  clave text primary key,
  organizacion_id uuid not null default '00000000-0000-4000-8000-000000000001' references public.organizaciones(id),
  sucursal_id uuid not null default '00000000-0000-4000-8000-000000000002' references public.sucursales(id),
  usuario_id uuid not null,
  solicitud_hash text not null,
  respuesta jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.instalacion_clientes_prueba enable row level security;
alter table public.instalacion_comprobantes_pendientes enable row level security;
alter table public.catalogo_importaciones enable row level security;
revoke all on public.instalacion_clientes_prueba, public.instalacion_comprobantes_pendientes, public.catalogo_importaciones
  from public, anon, authenticated, service_role;
grant select, delete on public.instalacion_comprobantes_pendientes to service_role;

create or replace function public.instalacion_cliente_nuevo()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('app.instalacion_cliente_nuevo', new.id::text, true);
  return new;
end;
$$;
create trigger clientes_instalacion_nuevo after insert on public.clientes
for each row execute function public.instalacion_cliente_nuevo();

create or replace function public.instalacion_cliente_pedido()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.es_prueba and new.cliente_id is not null
     and new.cliente_id is distinct from old.cliente_id
     and new.cliente_id::text = coalesce(current_setting('app.instalacion_cliente_nuevo', true), '') then
    insert into public.instalacion_clientes_prueba(cliente_id, pedido_id)
    values (new.cliente_id, new.id)
    on conflict (cliente_id) do nothing;
    perform set_config('app.instalacion_cliente_nuevo', '', true);
  end if;
  return new;
end;
$$;
create trigger pedidos_instalacion_cliente after update of cliente_id on public.pedidos
for each row execute function public.instalacion_cliente_pedido();

create or replace function public.catalogo_importar(
  p_actor uuid,
  p_filas jsonb,
  p_clave text,
  p_hash text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_prev public.catalogo_importaciones%rowtype;
  v_fila jsonb;
  v_cat text;
  v_cat_nombre text;
  v_id text;
  v_ids jsonb := '[]'::jsonb;
  v_cats integer := 0;
  v_orden integer;
  v_res jsonb;
begin
  if p_actor is null or not exists (
    select 1 from public.profiles where user_id = p_actor and role = 'gm'
  ) then
    perform public.ops_error('Solo un administrador puede importar el catálogo', 403);
  end if;
  if p_filas is null or jsonb_typeof(p_filas) <> 'array'
     or jsonb_array_length(p_filas) < 1 or jsonb_array_length(p_filas) > 500 then
    perform public.ops_error('El archivo debe contener entre 1 y 500 productos', 400);
  end if;
  if p_clave is null or p_clave !~ '^[A-Za-z0-9_-]{8,128}$' or p_hash is null then
    perform public.ops_error('Clave de importación inválida', 400);
  end if;

  perform pg_advisory_xact_lock(742003);
  perform public.ops_lock_caja(false);

  select * into v_prev from public.catalogo_importaciones where clave = p_clave;
  if found then
    if v_prev.usuario_id <> p_actor or v_prev.solicitud_hash <> p_hash then
      perform public.ops_error('La clave de importación ya se usó con otros datos', 409);
    end if;
    return v_prev.respuesta;
  end if;

  perform set_config('app.actor_id', p_actor::text, true);
  perform set_config('app.actor_tipo', 'staff', true);
  select coalesce(max(orden), 0) into v_orden from public.items;

  for v_fila in select value from jsonb_array_elements(p_filas) loop
    v_cat_nombre := btrim(v_fila ->> 'categoria');
    if v_cat_nombre is null or char_length(v_cat_nombre) not between 1 and 80
       or coalesce(btrim(v_fila ->> 'titulo'), '') = ''
       or (v_fila ->> 'precio') is null
       or (v_fila ->> 'precio')::numeric < 0
       or (v_fila ->> 'precio')::numeric > 1000000 then
      perform public.ops_error('Producto inválido en el archivo', 400);
    end if;

    v_cat := null;
    select c.id into v_cat from public.categorias c
     where lower(btrim(c.nombre)) = lower(v_cat_nombre)
     order by c.orden, c.id limit 1;
    if v_cat is null then
      select c.id into v_cat from public.categorias c where c.id = v_cat_nombre;
    end if;
    if v_cat is null then
      v_cat := 'cat-' || gen_random_uuid()::text;
      insert into public.categorias(id, nombre, orden, highlight)
      values (v_cat, v_cat_nombre, (select coalesce(max(orden), 0) + 1 from public.categorias), false);
      v_cats := v_cats + 1;
    end if;

    v_id := 'p-' || gen_random_uuid()::text;
    v_orden := v_orden + 1;
    insert into public.items (
      id, categoria, titulo, descripcion, imagen_url, precio,
      disponible, disponible_manual, orden, destacado, nuevo, stock
    ) values (
      v_id,
      v_cat,
      btrim(v_fila ->> 'titulo'),
      nullif(btrim(v_fila ->> 'descripcion'), ''),
      nullif(btrim(v_fila ->> 'imagen_url'), ''),
      (v_fila ->> 'precio')::numeric,
      coalesce((v_fila ->> 'disponible')::boolean, true)
        and ((v_fila ->> 'stock') is null or (v_fila ->> 'stock')::integer > 0),
      coalesce((v_fila ->> 'disponible')::boolean, true),
      coalesce((v_fila ->> 'orden')::integer, v_orden),
      coalesce((v_fila ->> 'destacado')::boolean, false),
      coalesce((v_fila ->> 'nuevo')::boolean, false),
      (v_fila ->> 'stock')::integer
    );
    v_ids := v_ids || jsonb_build_array(v_id);
  end loop;

  v_res := jsonb_build_object(
    'ok', true,
    'productos', jsonb_array_length(v_ids),
    'categorias_creadas', v_cats,
    'ids', v_ids
  );
  insert into public.catalogo_importaciones(clave, usuario_id, solicitud_hash, respuesta)
  values (p_clave, p_actor, p_hash, v_res);

  perform set_config('app.actor_id', '', true);
  perform set_config('app.actor_tipo', '', true);
  return v_res;
end;
$$;

-- Borra únicamente los pedidos indicados que están marcados explícitamente como prueba.
create or replace function public.instalacion_limpiar_pruebas(
  p_actor uuid,
  p_pedidos uuid[] default '{}'::uuid[],
  p_turnos uuid[] default '{}'::uuid[]
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_ids uuid[];
  v_turnos uuid[];
  v_pagos uuid[];
  v_movimientos text[];
  v_clientes uuid[];
  v_ped public.pedidos%rowtype;
  v_mov record;
  v_count integer;
  v_codigos text[];
begin
  if p_actor is not null and not exists (
    select 1 from public.profiles where user_id = p_actor and role = 'gm'
  ) then
    perform public.ops_error('Solo un administrador puede borrar datos de prueba', 403);
  end if;

  perform public.ops_lock_caja(true);
  perform set_config('app.actor_id', coalesce(p_actor::text, ''), true);

  select coalesce(array_agg(distinct x order by x), '{}'::uuid[]) into v_ids
    from unnest(coalesce(p_pedidos, '{}'::uuid[])) x where x is not null;
  select coalesce(array_agg(distinct x order by x), '{}'::uuid[]) into v_turnos
    from unnest(coalesce(p_turnos, '{}'::uuid[])) x where x is not null;

  if cardinality(v_ids) = 0 and cardinality(v_turnos) = 0 then
    perform public.ops_error('Seleccioná los datos de prueba que querés borrar', 400);
  end if;
  if cardinality(v_ids) > 500 or cardinality(v_turnos) > 500 then
    perform public.ops_error('Demasiados registros en una sola limpieza', 400);
  end if;

  perform 1 from public.pedidos where id = any(v_ids) order by id for update;
  select count(*) into v_count from public.pedidos where id = any(v_ids) and es_prueba;
  if v_count <> cardinality(v_ids) then
    perform public.ops_error('La selección contiene pedidos que no son de prueba o ya no existen', 409);
  end if;

  select count(*) into v_count from public.caja_turnos where id = any(v_turnos) and es_prueba;
  if v_count <> cardinality(v_turnos) then
    perform public.ops_error('La selección contiene turnos que no son de prueba o ya no existen', 409);
  end if;

  select coalesce(array_agg(g.id), '{}'::uuid[]) into v_pagos
    from public.pagos g where g.pedido_id = any(v_ids);

  if exists (
    select 1 from public.pagos g
    where g.pago_original_id = any(v_pagos) and not (g.id = any(v_pagos))
  ) then
    perform public.ops_error('Hay movimientos relacionados con otros pedidos', 409);
  end if;

  -- Un cierre real no debe cambiar. Solo se admiten turnos abiertos o turnos de prueba seleccionados.
  if exists (
    select 1
      from public.pagos_con_turno g
      join public.caja_turnos t on t.id = g.turno_efectivo_id
     where g.id = any(v_pagos)
       and t.estado = 'cerrado'
       and not (t.id = any(v_turnos))
  ) then
    perform public.ops_error('Hay cobros de prueba en un turno cerrado. Seleccioná también ese turno de prueba; los turnos reales se conservan', 409);
  end if;

  if exists (
    select 1 from public.pagos_con_turno g
     where (g.turno_id = any(v_turnos) or g.turno_efectivo_id = any(v_turnos))
       and not (g.id = any(v_pagos))
  ) or exists (
    select 1 from public.pagos_turno_diferido d
     where d.turno_id = any(v_turnos) and not (d.pago_id = any(v_pagos))
  ) then
    perform public.ops_error('Un turno seleccionado contiene cobros que no están en esta limpieza', 409);
  end if;

  select coalesce(array_agg(p.codigo), '{}'::text[]) into v_codigos
    from public.pedidos p where p.id = any(v_ids);
  select coalesce(array_agg(c.cliente_id), '{}'::uuid[]) into v_clientes
    from public.instalacion_clientes_prueba c where c.pedido_id = any(v_ids);

  insert into public.instalacion_comprobantes_pendientes(path)
  select distinct p.comprobante_url
    from public.pedidos p
   where p.id = any(v_ids)
     and nullif(p.comprobante_url, '') is not null
     and not exists (
       select 1 from public.pedidos o
        where o.comprobante_url = p.comprobante_url and not (o.id = any(v_ids))
     )
  on conflict (path) do nothing;

  -- Devolver cupones usados por pedidos de prueba que siguen vigentes.
  for v_ped in select * from public.pedidos where id = any(v_ids) order by id loop
    if v_ped.cupon_codigo is not null and v_ped.estado not in ('cancelado', 'no_disponible') then
      update public.cupones set usos_actuales = greatest(0, usos_actuales - 1)
       where codigo = v_ped.cupon_codigo;
    end if;
  end loop;

  -- Los pedidos de prueba entregados también devuelven su inventario.
  for v_mov in
    select m.item_id, -sum(m.delta)::integer as cantidad, m.pedido_id
      from public.stock_movimientos m
      join public.pedidos p on p.id = m.pedido_id
     where p.id = any(v_ids) and p.estado = 'entregado' and p.stock_reservado
     group by m.item_id, m.pedido_id
     order by m.item_id, m.pedido_id
  loop
    if v_mov.cantidad > 0 then
      perform set_config('app.stock_registrado', '1', true);
      update public.items set stock = stock + v_mov.cantidad, updated_at = now()
       where id = v_mov.item_id and stock is not null;
      perform set_config('app.stock_registrado', '', true);
      perform public.sync_item_disponible(v_mov.item_id);
    end if;
  end loop;

  perform set_config('app.limpieza_pruebas', '1', true);

  delete from public.pagos_turno_diferido where pago_id = any(v_pagos);
  delete from public.pagos where id = any(v_pagos) and pago_original_id is not null;
  delete from public.pagos where id = any(v_pagos);

  -- El trigger de borrado repone el inventario reservado de los pedidos no entregados.
  delete from public.pedidos where id = any(v_ids) and es_prueba;

  select coalesce(array_agg(m.id::text), '{}'::text[]) into v_movimientos
    from public.stock_movimientos m where m.pedido_id = any(v_ids);
  delete from public.stock_movimientos where pedido_id = any(v_ids);

  delete from public.caja_turnos where id = any(v_turnos) and es_prueba;

  delete from public.clientes c
   where c.id = any(v_clientes)
     and coalesce(c.notas, '') = ''
     and not exists (select 1 from public.pedidos p where p.cliente_id = c.id);

  -- Conservar respuestas idempotentes que también describen pedidos reales.
  delete from public.operaciones_idempotentes o
   where (
       exists (select 1 from unnest(v_ids) x where position(x::text in o.respuesta::text) > 0)
       or exists (select 1 from unnest(v_turnos) x where position(x::text in o.respuesta::text) > 0)
     )
     and not exists (
       select 1 from public.pedidos p
        where position(p.id::text in o.respuesta::text) > 0
     );

  delete from public.auditoria a
   where (a.tabla = 'pedidos' and a.registro_id in (select x::text from unnest(v_ids) x))
      or (a.tabla = 'pagos' and a.registro_id in (select x::text from unnest(v_pagos) x))
      or (a.tabla = 'stock_movimientos' and a.registro_id = any(v_movimientos))
      or (a.tabla = 'caja_turnos' and a.registro_id in (select x::text from unnest(v_turnos) x));

  perform set_config('app.limpieza_pruebas', '', true);

  insert into public.auditoria(tabla, registro_id, accion, usuario_id, actor_tipo, cambios)
  values (
    'instalacion', null, 'limpieza_selectiva', p_actor,
    case when p_actor is null then 'sistema' else 'staff' end,
    jsonb_build_object(
      'pedidos', cardinality(v_ids),
      'turnos', cardinality(v_turnos),
      'codigos', to_jsonb(v_codigos)
    )
  );

  perform set_config('app.actor_id', '', true);
  return jsonb_build_object(
    'ok', true,
    'pedidos', cardinality(v_ids),
    'turnos', cardinality(v_turnos),
    'comprobantes', coalesce((
      select jsonb_agg(c.path order by c.path) from public.instalacion_comprobantes_pendientes c
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.instalacion_cliente_nuevo() from public, anon, authenticated, service_role;
revoke all on function public.instalacion_cliente_pedido() from public, anon, authenticated, service_role;
revoke all on function public.catalogo_importar(uuid, jsonb, text, text) from public, anon, authenticated;
revoke all on function public.instalacion_limpiar_pruebas(uuid, uuid[], uuid[]) from public, anon, authenticated;
grant execute on function public.catalogo_importar(uuid, jsonb, text, text) to service_role;
grant execute on function public.instalacion_limpiar_pruebas(uuid, uuid[], uuid[]) to service_role;

commit;
