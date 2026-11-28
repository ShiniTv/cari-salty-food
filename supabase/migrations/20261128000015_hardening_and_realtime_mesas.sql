-- Hardening pass:
-- 1. Standard schema/table/sequence GRANTs for fresh DBs (RLS remains the real gate).
-- 2. Add `public.mesas` to Realtime publication.
-- 3. `ON DELETE SET NULL` on FKs referencing auth.users / delivery_zonas so user/zone deletion works.
-- 4. Fix `hd-clasico` legacy `/media/food-6.jpg` -> `/media/food-6.webp`.
-- 5. Restrict `payment-proofs` storage read to `gm` and `recepcion` (remove `cocina`).
-- 6. Strengthen `pedidos_guard_staff_update()`: allow `service_role`, guard all sensitive columns.
-- 7. Pin `search_path = public` on `pedidos_stamp_estado()`.

-- ---------------------------------------------------------------------------
-- 1. Standard Supabase privileges on `public`
-- ---------------------------------------------------------------------------
grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to anon, authenticated, service_role;
grant usage, select on all sequences in schema public to anon, authenticated, service_role;

alter default privileges in schema public
  grant select, insert, update, delete on tables to anon, authenticated, service_role;
alter default privileges in schema public
  grant usage, select on sequences to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Realtime on `public.mesas`
-- ---------------------------------------------------------------------------
alter table public.mesas replica identity full;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'mesas'
    ) then
      alter publication supabase_realtime add table public.mesas;
    end if;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 3. FKs with ON DELETE SET NULL (avoid 23503 when deleting GM users or zones)
-- ---------------------------------------------------------------------------
alter table public.media_assets
  drop constraint if exists media_assets_created_by_fkey;
alter table public.media_assets
  add constraint media_assets_created_by_fkey
  foreign key (created_by) references auth.users (id) on delete set null;

alter table public.resenas
  drop constraint if exists resenas_creado_por_fkey;
alter table public.resenas
  add constraint resenas_creado_por_fkey
  foreign key (creado_por) references auth.users (id) on delete set null;

alter table public.pedidos
  drop constraint if exists pedidos_zona_id_fkey;
alter table public.pedidos
  add constraint pedidos_zona_id_fkey
  foreign key (zona_id) references public.delivery_zonas (id) on delete set null;

-- ---------------------------------------------------------------------------
-- 4. Fix missed legacy image path for `hd-clasico`
-- ---------------------------------------------------------------------------
update public.items
set imagen_url = '/media/food-6.webp'
where id = 'hd-clasico' and imagen_url = '/media/food-6.jpg';

-- ---------------------------------------------------------------------------
-- 5. Payment proofs: only `gm` and `recepcion` (kitchen never opens proofs)
-- ---------------------------------------------------------------------------
drop policy if exists "payment_proofs_staff_read" on storage.objects;
create policy "payment_proofs_staff_read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'payment-proofs'
    and public.staff_role() in ('gm', 'recepcion')
  );

-- ---------------------------------------------------------------------------
-- 6. Strengthen `pedidos_guard_staff_update()`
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
  -- Allow server-side service_role and GM superusers.
  if auth.role() = 'service_role' or public.is_gm() then
    return new;
  end if;

  -- Columns no non-GM staff may alter (financials, identity, channel, proof metadata, clocks).
  if new.total_estimado is distinct from old.total_estimado
    or new.subtotal is distinct from old.subtotal
    or new.descuento is distinct from old.descuento
    or new.descuento_pct is distinct from old.descuento_pct
    or new.costo_envio is distinct from old.costo_envio
    or new.zona_id is distinct from old.zona_id
    or new.total_bs is distinct from old.total_bs
    or new.tasa_usd_ves is distinct from old.tasa_usd_ves
    or new.items_json::text is distinct from old.items_json::text
    or new.codigo is distinct from old.codigo
    or new.telefono is distinct from old.telefono
    or new.canal is distinct from old.canal
    or new.atendido_por is distinct from old.atendido_por
    or new.comprobante_url is distinct from old.comprobante_url
    or new.comprobante_at is distinct from old.comprobante_at
    or new.pago_referencia is distinct from old.pago_referencia
    or new.created_at is distinct from old.created_at
  then
    raise exception 'Solo un administrador puede modificar montos o datos del pedido';
  end if;

  -- Cocina: forward-only along the kitchen line; cannot touch payment, table or customer fields.
  if role = 'cocina' then
    if new.metodo_pago is distinct from old.metodo_pago then
      raise exception 'Cocina no puede registrar pagos';
    end if;

    if new.tipo is distinct from old.tipo
      or new.mesa_id is distinct from old.mesa_id
      or new.mesa is distinct from old.mesa
      or new.nombre_cliente is distinct from old.nombre_cliente
      or new.direccion is distinct from old.direccion
      or new.notas is distinct from old.notas
      or new.motivo is distinct from old.motivo
    then
      raise exception 'Cocina solo puede avanzar la preparación';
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

  -- Mesero: no registra pagos, no cambia mesa ni datos del cliente, solo marca listo -> entregado.
  if role = 'mesero' then
    if new.metodo_pago is distinct from old.metodo_pago then
      raise exception 'Mesero no puede registrar pagos';
    end if;

    if new.mesa_id is distinct from old.mesa_id or new.mesa is distinct from old.mesa then
      raise exception 'Mesero no puede cambiar la mesa del pedido';
    end if;

    if new.tipo is distinct from old.tipo
      or new.nombre_cliente is distinct from old.nombre_cliente
      or new.direccion is distinct from old.direccion
      or new.notas is distinct from old.notas
      or new.motivo is distinct from old.motivo
    then
      raise exception 'Mesero solo puede marcar como entregado un pedido listo';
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

-- ---------------------------------------------------------------------------
-- 7. Pin `search_path` on `pedidos_stamp_estado()`
-- ---------------------------------------------------------------------------
create or replace function public.pedidos_stamp_estado()
returns trigger
language plpgsql
set search_path = public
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
