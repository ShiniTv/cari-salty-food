-- Rol mesero + catálogo de mesas del salón.
--
-- Mesero toma pedidos en local ligados a una mesa (/salon), ve el estado de la
-- cocina y marca `listo` -> `entregado`. Nunca cobra, nunca borra pedidos, nunca
-- ve comprobantes de pago ni pedidos de delivery/pickup.

-- ---------------------------------------------------------------------------
-- Roles: añadir `mesero`
-- ---------------------------------------------------------------------------
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check check (role in ('gm', 'recepcion', 'cocina', 'mesero', 'viewer'));

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.user_id = auth.uid() and p.role in ('gm', 'recepcion', 'cocina', 'mesero')
  )
  or coalesce((auth.jwt() -> 'app_metadata' ->> 'role'), '') in ('gm', 'recepcion', 'cocina', 'mesero');
$$;

revoke all on function public.is_staff() from public;
grant execute on function public.is_staff() to authenticated;

-- ---------------------------------------------------------------------------
-- Tabla `mesas` (plano del salón, CRUD gm-only, lectura is_staff)
-- ---------------------------------------------------------------------------
create table if not exists public.mesas (
  id uuid primary key default gen_random_uuid(),
  numero int not null unique check (numero > 0),
  etiqueta text,
  zona text not null default 'salon',
  capacidad int check (capacidad is null or capacidad > 0),
  activa boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

alter table public.mesas enable row level security;

drop policy if exists "mesas_staff_read" on public.mesas;
create policy "mesas_staff_read" on public.mesas
  for select to authenticated using (public.is_staff());

drop policy if exists "mesas_gm_all" on public.mesas;
create policy "mesas_gm_all" on public.mesas
  for all to authenticated using (public.is_gm()) with check (public.is_gm());

-- Seed inicial: 5 mesas activas en salón.
insert into public.mesas (numero, zona, capacidad, activa, sort_order)
values
  (1, 'salon', 4, true, 1),
  (2, 'salon', 4, true, 2),
  (3, 'salon', 4, true, 3),
  (4, 'salon', 4, true, 4),
  (5, 'salon', 4, true, 5)
on conflict (numero) do nothing;

-- ---------------------------------------------------------------------------
-- Pedidos: mesa_id + canal `salon`
-- ---------------------------------------------------------------------------
alter table public.pedidos
  add column if not exists mesa_id uuid references public.mesas (id) on delete set null;

alter table public.pedidos drop constraint if exists pedidos_canal_check;
alter table public.pedidos
  add constraint pedidos_canal_check check (canal in ('web', 'pos', 'telefono', 'salon'));

create index if not exists pedidos_mesa_id_idx
  on public.pedidos (mesa_id)
  where mesa_id is not null;

-- ---------------------------------------------------------------------------
-- RLS pedidos: mesero solo ve y actualiza pedidos `tipo = 'local'`
-- ---------------------------------------------------------------------------
drop policy if exists "pedidos_staff_read" on public.pedidos;
create policy "pedidos_staff_read" on public.pedidos
  for select to authenticated
  using (
    public.is_staff()
    and (public.staff_role() <> 'mesero' or tipo = 'local')
  );

drop policy if exists "pedidos_staff_update" on public.pedidos;
create policy "pedidos_staff_update" on public.pedidos
  for update to authenticated
  using (
    public.is_staff()
    and (public.staff_role() <> 'mesero' or tipo = 'local')
  )
  with check (
    public.is_staff()
    and (public.staff_role() <> 'mesero' or tipo = 'local')
  );

-- ---------------------------------------------------------------------------
-- Comprobantes: mesero NO tiene acceso a payment-proofs
-- ---------------------------------------------------------------------------
drop policy if exists "payment_proofs_staff_read" on storage.objects;
create policy "payment_proofs_staff_read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'payment-proofs'
    and public.staff_role() in ('gm', 'recepcion', 'cocina')
  );

-- ---------------------------------------------------------------------------
-- Guard trigger: cocina avanza preparación; mesero solo marca `listo` -> `entregado`
-- ---------------------------------------------------------------------------
create or replace function public.pedidos_guard_staff_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  role text := public.staff_role();
begin
  if public.is_gm() then
    return new;
  end if;

  if new.total_estimado is distinct from old.total_estimado
    or new.subtotal is distinct from old.subtotal
    or new.descuento is distinct from old.descuento
    or new.descuento_pct is distinct from old.descuento_pct
    or new.costo_envio is distinct from old.costo_envio
    or new.total_bs is distinct from old.total_bs
    or new.tasa_usd_ves is distinct from old.tasa_usd_ves
    or new.items_json::text is distinct from old.items_json::text
    or new.codigo is distinct from old.codigo
    or new.telefono is distinct from old.telefono
    or new.created_at is distinct from old.created_at
  then
    raise exception 'Solo un administrador puede modificar montos o datos del pedido';
  end if;

  -- Cocina: forward-only along the kitchen line (mirrors src/lib/roles.ts).
  if role = 'cocina' then
    if new.metodo_pago is distinct from old.metodo_pago then
      raise exception 'Cocina no puede registrar pagos';
    end if;

    if new.estado is distinct from old.estado then
      if not (
        (old.estado in ('pagado', 'disponible') and new.estado = 'en_preparacion')
        or (old.estado = 'en_preparacion' and new.estado = 'listo')
      ) then
        raise exception 'Cocina solo puede avanzar la preparación';
      end if;
    end if;
  end if;

  -- Mesero: no registra pagos, no cambia mesa post-insert, solo marca listo -> entregado.
  if role = 'mesero' then
    if new.metodo_pago is distinct from old.metodo_pago then
      raise exception 'Mesero no puede registrar pagos';
    end if;

    if new.mesa_id is distinct from old.mesa_id or new.mesa is distinct from old.mesa then
      raise exception 'Mesero no puede cambiar la mesa del pedido';
    end if;

    if new.estado is distinct from old.estado then
      if not (old.estado = 'listo' and new.estado = 'entregado') then
        raise exception 'Mesero solo puede marcar como entregado un pedido listo';
      end if;
    end if;
  end if;

  return new;
end;
$$;
