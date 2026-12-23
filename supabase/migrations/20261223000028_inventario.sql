-- Inventario por ítem. stock null = sin control. La reserva es atómica y ocurre
-- cuando el pedido entra a cocina (en_preparacion), no cuando nace en nuevo.

alter table public.items
  add column if not exists stock integer check (stock is null or stock >= 0),
  add column if not exists disponible_manual boolean not null default true;

alter table public.pedidos
  add column if not exists stock_reservado boolean not null default false;

create table if not exists public.stock_movimientos (
  id uuid primary key default gen_random_uuid(),
  item_id text not null references public.items (id) on delete cascade,
  delta integer not null,
  motivo text not null check (char_length(motivo) between 1 and 80),
  pedido_id uuid references public.pedidos (id) on delete set null,
  usuario_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_stock_movimientos_item
  on public.stock_movimientos (item_id, created_at desc);

alter table public.stock_movimientos enable row level security;

drop policy if exists "stock_movimientos_staff_read" on public.stock_movimientos;
create policy "stock_movimientos_staff_read" on public.stock_movimientos
  for select to authenticated
  using (public.staff_role() in ('gm', 'recepcion'));

revoke insert, update, delete on table public.stock_movimientos from anon, authenticated;

create or replace function public.sync_item_disponible(p_item_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  row public.items%rowtype;
begin
  select * into row from public.items where id = p_item_id;
  if not found or row.stock is null then
    return;
  end if;
  update public.items
    set disponible = row.disponible_manual and row.stock > 0,
        updated_at = now()
  where id = p_item_id;
end;
$$;

create or replace function public.pedido_stock_lineas(p_items jsonb)
returns table (item_id text, qty integer)
language plpgsql
stable
set search_path = public
as $$
declare
  line jsonb;
  comp jsonb;
  base_qty integer;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    return;
  end if;
  for line in select value from jsonb_array_elements(p_items)
  loop
    base_qty := greatest(1, coalesce((line ->> 'qty')::integer, 1));
    if coalesce(line ->> 'kind', '') = 'combo' and jsonb_typeof(line -> 'componentes') = 'array' then
      for comp in select value from jsonb_array_elements(line -> 'componentes')
      loop
        item_id := comp ->> 'id';
        qty := base_qty * greatest(1, coalesce((comp ->> 'qty')::integer, 1));
        if item_id is not null then
          return next;
        end if;
      end loop;
    else
      item_id := line ->> 'id';
      qty := base_qty;
      if item_id is not null then
        return next;
      end if;
    end if;
  end loop;
end;
$$;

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
  loop
    select stock into actual from public.items where id = linea.item_id for update;
    if not found then
      raise exception 'Ítem no válido: %', linea.item_id;
    end if;
    if actual is not null and actual < linea.qty then
      raise exception 'Sin stock suficiente';
    end if;
    if actual is not null then
      update public.items set stock = actual - linea.qty, updated_at = now() where id = linea.item_id;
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
  loop
    select stock into actual from public.items where id = linea.item_id for update;
    if found and actual is not null then
      update public.items set stock = actual + linea.qty, updated_at = now() where id = linea.item_id;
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
  loop
    select stock into actual from public.items where id = linea.item_id for update;
    if found and actual is not null then
      update public.items set stock = actual + linea.qty, updated_at = now() where id = linea.item_id;
      insert into public.stock_movimientos (item_id, delta, motivo, pedido_id)
      values (linea.item_id, linea.qty, 'reposicion', p_pedido_id);
      perform public.sync_item_disponible(linea.item_id);
    end if;
  end loop;
end;
$$;

create or replace function public.pedidos_stock_sync()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    if old.stock_reservado and old.estado is distinct from 'entregado' then
      perform public.reponer_stock_borrado(old.items_json, old.id);
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.estado = 'en_preparacion' then
      perform public.reservar_stock_pedido(new.id);
    end if;
    return new;
  end if;

  if old.stock_reservado and new.items_json is distinct from old.items_json then
    perform public.liberar_stock_pedido(new.id);
  end if;

  if new.estado in ('cancelado', 'no_disponible') and new.estado is distinct from old.estado then
    perform public.liberar_stock_pedido(new.id);
  elsif new.estado = 'en_preparacion' and old.estado is distinct from 'en_preparacion' then
    perform public.reservar_stock_pedido(new.id);
  elsif new.stock_reservado and new.items_json is distinct from old.items_json and new.estado = 'en_preparacion' then
    perform public.reservar_stock_pedido(new.id);
  end if;

  return new;
end;
$$;

drop trigger if exists pedidos_stock_sync on public.pedidos;
create trigger pedidos_stock_sync
  after insert or update on public.pedidos
  for each row execute function public.pedidos_stock_sync();

drop trigger if exists pedidos_stock_delete on public.pedidos;
create trigger pedidos_stock_delete
  before delete on public.pedidos
  for each row execute function public.pedidos_stock_sync();

create or replace function public.pedidos_stock_flag_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() = 'service_role' or public.is_gm() then
    return new;
  end if;
  if new.stock_reservado is distinct from old.stock_reservado then
    raise exception 'Solo un administrador puede modificar montos o datos del pedido';
  end if;
  return new;
end;
$$;

drop trigger if exists pedidos_stock_flag_guard on public.pedidos;
create trigger pedidos_stock_flag_guard
  before update on public.pedidos
  for each row execute function public.pedidos_stock_flag_guard();

revoke all on function public.reservar_stock_pedido(uuid) from public, anon, authenticated;
revoke all on function public.liberar_stock_pedido(uuid) from public, anon, authenticated;
