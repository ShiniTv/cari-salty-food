-- Ficha liviana por teléfono. Solo GM y recepción la leen. El portal no la expone.

create table if not exists public.clientes (
  id uuid primary key default gen_random_uuid(),
  telefono text not null unique check (char_length(telefono) between 7 and 20),
  nombre text,
  notas text check (notas is null or char_length(notas) <= 500),
  creado_at timestamptz not null default now()
);

alter table public.pedidos
  add column if not exists cliente_id uuid references public.clientes (id) on delete set null;

create index if not exists idx_pedidos_cliente on public.pedidos (cliente_id);

alter table public.clientes enable row level security;

drop policy if exists "clientes_staff_read" on public.clientes;
create policy "clientes_staff_read" on public.clientes
  for select to authenticated
  using (public.staff_role() in ('gm', 'recepcion'));

revoke insert, update, delete on table public.clientes from anon, authenticated;

create or replace function public.pedidos_cliente_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() = 'service_role' or public.is_gm() then
    return new;
  end if;
  if new.cliente_id is distinct from old.cliente_id then
    raise exception 'Solo un administrador puede modificar montos o datos del pedido';
  end if;
  return new;
end;
$$;

drop trigger if exists pedidos_cliente_guard on public.pedidos;
create trigger pedidos_cliente_guard
  before update on public.pedidos
  for each row execute function public.pedidos_cliente_guard();
