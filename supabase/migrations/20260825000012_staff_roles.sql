-- Phase 1 of the staff split: recepcion / cocina roles + POS-ready columns.
--
-- `gm` stays the admin superuser and `is_gm()` is left untouched on purpose: every
-- existing policy depends on it, so widening access is done with a new `is_staff()`
-- predicate that only ever reaches `pedidos`. Catalog, prices, media and site content
-- remain gm-only.

-- ---------------------------------------------------------------------------
-- Roles
-- ---------------------------------------------------------------------------
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check check (role in ('gm', 'recepcion', 'cocina', 'viewer'));

-- Anyone who works the order desk: gm, recepcion, cocina.
create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.user_id = auth.uid() and p.role in ('gm', 'recepcion', 'cocina')
  )
  or coalesce((auth.jwt() -> 'app_metadata' ->> 'role'), '') in ('gm', 'recepcion', 'cocina');
$$;

revoke all on function public.is_staff() from public;
grant execute on function public.is_staff() to authenticated;

-- Caller's effective role, for server-side authorization in the API layer.
create or replace function public.staff_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select p.role from public.profiles p where p.user_id = auth.uid()),
    nullif(auth.jwt() -> 'app_metadata' ->> 'role', ''),
    'viewer'
  );
$$;

revoke all on function public.staff_role() from public;
grant execute on function public.staff_role() to authenticated;

-- ---------------------------------------------------------------------------
-- Pedidos: staff can read and move orders along
-- ---------------------------------------------------------------------------
drop policy if exists "pedidos_gm_read" on public.pedidos;
drop policy if exists "pedidos_staff_read" on public.pedidos;
create policy "pedidos_staff_read" on public.pedidos
  for select to authenticated using (public.is_staff());

drop policy if exists "pedidos_gm_update" on public.pedidos;
drop policy if exists "pedidos_staff_update" on public.pedidos;
create policy "pedidos_staff_update" on public.pedidos
  for update to authenticated using (public.is_staff()) with check (public.is_staff());

-- Inserts stay service-role only (POS goes through /api/pos/pedidos so prices are
-- always recalculated server-side). No anon/authenticated insert policy.

-- Defense in depth: RLS is row-level, so a cocina/recepcion account could otherwise
-- rewrite the money columns through the anon key. Block that at the table.
create or replace function public.pedidos_guard_staff_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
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

  return new;
end;
$$;

drop trigger if exists pedidos_guard_staff_update on public.pedidos;
create trigger pedidos_guard_staff_update
  before update on public.pedidos
  for each row execute function public.pedidos_guard_staff_update();

-- ---------------------------------------------------------------------------
-- Pedidos: POS / kitchen columns
-- ---------------------------------------------------------------------------
alter table public.pedidos
  add column if not exists canal text not null default 'web',
  add column if not exists mesa text,
  add column if not exists metodo_pago text,
  add column if not exists atendido_por uuid references auth.users (id) on delete set null,
  add column if not exists preparacion_at timestamptz,
  add column if not exists listo_at timestamptz,
  add column if not exists pagado_at timestamptz;

alter table public.pedidos drop constraint if exists pedidos_canal_check;
alter table public.pedidos
  add constraint pedidos_canal_check check (canal in ('web', 'pos', 'telefono'));

alter table public.pedidos drop constraint if exists pedidos_metodo_pago_check;
alter table public.pedidos
  add constraint pedidos_metodo_pago_check check (
    metodo_pago is null
    or metodo_pago in ('efectivo', 'pago_movil', 'transferencia', 'tarjeta', 'otro')
  );

-- Walk-in orders consumed at the venue: paid after eating, unlike delivery.
alter table public.pedidos drop constraint if exists pedidos_tipo_check;
alter table public.pedidos
  add constraint pedidos_tipo_check check (tipo is null or tipo in ('delivery', 'pickup', 'local'));

-- Kitchen display polls a tiny slice of the table; keep it index-backed.
create index if not exists pedidos_cocina_idx
  on public.pedidos (created_at)
  where estado in ('pagado', 'disponible', 'en_preparacion', 'listo');

-- Stamp the ops timestamps automatically so the KDS can show elapsed time without
-- trusting the client clock.
create or replace function public.pedidos_stamp_estado()
returns trigger
language plpgsql
as $$
begin
  if new.estado is distinct from old.estado then
    if new.estado = 'en_preparacion' and new.preparacion_at is null then
      new.preparacion_at := now();
    elsif new.estado = 'listo' and new.listo_at is null then
      new.listo_at := now();
    elsif new.estado = 'pagado' and new.pagado_at is null then
      new.pagado_at := now();
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists pedidos_stamp_estado on public.pedidos;
create trigger pedidos_stamp_estado
  before update on public.pedidos
  for each row execute function public.pedidos_stamp_estado();
