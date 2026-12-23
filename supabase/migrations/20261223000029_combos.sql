-- Combos con precio propio. El stock se descuenta por componente cuando el pedido entra a cocina.

create table if not exists public.combos (
  id uuid primary key default gen_random_uuid(),
  titulo text not null check (char_length(titulo) between 1 and 120),
  descripcion text,
  precio numeric(10, 2) not null check (precio >= 0),
  categoria text not null references public.categorias (id),
  imagen_url text,
  disponible boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.combo_componentes (
  combo_id uuid not null references public.combos (id) on delete cascade,
  item_id text not null references public.items (id),
  cantidad integer not null check (cantidad > 0),
  primary key (combo_id, item_id)
);

alter table public.combos enable row level security;
alter table public.combo_componentes enable row level security;

drop policy if exists "combos_public_read" on public.combos;
create policy "combos_public_read" on public.combos
  for select to anon, authenticated
  using (disponible = true or public.is_gm());

drop policy if exists "combos_gm_write" on public.combos;
create policy "combos_gm_write" on public.combos
  for all to authenticated
  using (public.is_gm())
  with check (public.is_gm());

drop policy if exists "combo_componentes_read" on public.combo_componentes;
create policy "combo_componentes_read" on public.combo_componentes
  for select to anon, authenticated
  using (true);

drop policy if exists "combo_componentes_gm_write" on public.combo_componentes;
create policy "combo_componentes_gm_write" on public.combo_componentes
  for all to authenticated
  using (public.is_gm())
  with check (public.is_gm());

-- Si un componente se apaga, el combo deja de venderse. La reserva lee los componentes de la base,
-- no los que haya mandado el cliente.
create or replace function public.pedido_stock_lineas(p_items jsonb)
returns table (item_id text, qty integer)
language plpgsql
stable
set search_path = public
as $$
declare
  line jsonb;
  base_qty integer;
  combo uuid;
  comp record;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    return;
  end if;
  for line in select value from jsonb_array_elements(p_items)
  loop
    base_qty := greatest(1, coalesce((line ->> 'qty')::integer, 1));
    if coalesce(line ->> 'kind', '') = 'combo' then
      combo := nullif(replace(line ->> 'id', 'combo:', ''), '')::uuid;
      for comp in
        select cc.item_id, cc.cantidad from public.combo_componentes cc where cc.combo_id = combo
      loop
        item_id := comp.item_id;
        qty := base_qty * comp.cantidad;
        return next;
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
