-- Hardening integral de seguridad (auditoría 2026-11-30):
-- 1. Fuente única de verdad para roles en `public.profiles` (elimina fallback a JWT `app_metadata.role`).
-- 2. Blinda columnas financieras/auditoría en `pedidos_guard_staff_update()` (`pagado_at`, `preparacion_at`,
--    `listo_at`, `cupon_codigo`, `cupon_descuento`, `asignado_at` para cocina/mesero).
-- 3. Limita la lectura de `cocina` en `pedidos_staff_read` a pedidos activos recientes.
-- 4. RPCs atómicos `redeem_cupon`, `release_cupon` y `claim_reparto_pedido` (cierra TOCTOU).
-- 5. Fija `search_path = public` en `metodos_pago_touch()`, oculta `section_key = 'pago'` en `site_content`
--    y refuerza restricciones del bucket `menu-media`.

-- ---------------------------------------------------------------------------
-- 1. Sincronizar claims legacy de app_metadata hacia public.profiles y retirar fallback JWT
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'auth' and table_name = 'users') then
    insert into public.profiles (user_id, role, display_name)
    select
      u.id,
      case
        when coalesce(u.raw_app_meta_data ->> 'role', '') in ('gm', 'recepcion', 'cocina', 'mesero', 'repartidor')
          then u.raw_app_meta_data ->> 'role'
        else 'viewer'
      end,
      coalesce(u.raw_user_meta_data ->> 'full_name', u.email)
    from auth.users u
    where coalesce(u.raw_app_meta_data ->> 'role', '') in ('gm', 'recepcion', 'cocina', 'mesero', 'repartidor')
    on conflict (user_id) do update
      set role = case
        when public.profiles.role = 'viewer' then excluded.role
        else public.profiles.role
      end;
  end if;
end $$;

create or replace function public.is_gm()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.user_id = auth.uid() and p.role = 'gm'
  );
$$;

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.user_id = auth.uid()
      and p.role in ('gm', 'recepcion', 'cocina', 'mesero')
  );
$$;

-- ---------------------------------------------------------------------------
-- 2. Trigger pedidos_guard_staff_update: blindar pagado_at, cupon_*, relojes y asignado_at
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

  -- Columns no non-GM staff may alter directly (financials, coupon snapshots, identity,
  -- channel, proof metadata, audit clocks and the customer pin).
  -- Note: `pedidos_stamp_estado()` runs after this trigger to stamp clocks on state changes.
  if new.total_estimado is distinct from old.total_estimado
    or new.subtotal is distinct from old.subtotal
    or new.descuento is distinct from old.descuento
    or new.descuento_pct is distinct from old.descuento_pct
    or new.cupon_codigo is distinct from old.cupon_codigo
    or new.cupon_descuento is distinct from old.cupon_descuento
    or new.costo_envio is distinct from old.costo_envio
    or new.zona_id is distinct from old.zona_id
    or new.total_bs is distinct from old.total_bs
    or new.tasa_usd_ves is distinct from old.tasa_usd_ves
    or new.tasa_usdt_ves is distinct from old.tasa_usdt_ves
    or new.metodo_pago_id is distinct from old.metodo_pago_id
    or new.items_json::text is distinct from old.items_json::text
    or new.codigo is distinct from old.codigo
    or new.telefono is distinct from old.telefono
    or new.canal is distinct from old.canal
    or new.atendido_por is distinct from old.atendido_por
    or new.comprobante_url is distinct from old.comprobante_url
    or new.comprobante_at is distinct from old.comprobante_at
    or new.pago_referencia is distinct from old.pago_referencia
    or new.lat is distinct from old.lat
    or new.lng is distinct from old.lng
    or new.referencia is distinct from old.referencia
    or new.pagado_at is distinct from old.pagado_at
    or new.preparacion_at is distinct from old.preparacion_at
    or new.listo_at is distinct from old.listo_at
    or new.en_camino_at is distinct from old.en_camino_at
    or new.entregado_at is distinct from old.entregado_at
    or new.cobrado_entrega_at is distinct from old.cobrado_entrega_at
    or new.created_at is distinct from old.created_at
  then
    raise exception 'Solo un administrador puede modificar montos o datos del pedido';
  end if;

  -- Only admin and caja assign a courier (or touch asignado_at).
  if (new.repartidor_id is distinct from old.repartidor_id or new.asignado_at is distinct from old.asignado_at)
    and role <> 'recepcion'
  then
    raise exception 'Solo administración o caja pueden asignar un repartidor';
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

  -- Repartidor: solo pedidos asignados; mueve listo -> en_camino -> entregado y cobra al entregar.
  if role = 'repartidor' then
    if old.repartidor_id is distinct from auth.uid() then
      raise exception 'Este pedido no está asignado a tu cuenta';
    end if;

    if new.tipo is distinct from old.tipo
      or new.mesa_id is distinct from old.mesa_id
      or new.mesa is distinct from old.mesa
      or new.nombre_cliente is distinct from old.nombre_cliente
      or new.direccion is distinct from old.direccion
      or new.notas is distinct from old.notas
      or new.motivo is distinct from old.motivo
    then
      raise exception 'El repartidor solo puede actualizar el estado de la entrega y el cobro';
    end if;

    if new.estado is distinct from old.estado then
      if not (
        (old.estado = 'listo' and new.estado = 'en_camino')
        or (old.estado = 'en_camino' and new.estado = 'entregado')
      ) then
        raise exception 'El repartidor solo puede salir en camino o marcar el pedido entregado';
      end if;
    end if;

    -- Cobro al entregar: solo cuando el pedido aún no estaba pagado.
    if old.estado = 'en_camino' and new.estado = 'entregado' and old.pagado_at is null then
      if new.metodo_pago is null then
        raise exception 'Indicá cómo cobraste el pedido antes de marcarlo entregado';
      end if;
      new.cobrado_entrega_at := now();
      new.pagado_at := now();
    elsif new.metodo_pago is distinct from old.metodo_pago then
      raise exception 'El cobro solo se registra al entregar un pedido no pagado';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists pedidos_guard_staff_update on public.pedidos;
create trigger pedidos_guard_staff_update
  before update on public.pedidos
  for each row execute function public.pedidos_guard_staff_update();

-- ---------------------------------------------------------------------------
-- 3. Limitar visibilidad histórica de pedidos para el rol cocina
-- ---------------------------------------------------------------------------
drop policy if exists "pedidos_staff_read" on public.pedidos;
create policy "pedidos_staff_read" on public.pedidos
  for select to authenticated
  using (
    public.is_staff()
    and (
      public.staff_role() in ('gm', 'recepcion')
      or (public.staff_role() = 'mesero' and tipo = 'local')
      or (
        public.staff_role() = 'cocina'
        and estado in ('pagado', 'disponible', 'en_preparacion', 'listo')
        and created_at >= now() - interval '48 hours'
      )
    )
  );

-- ---------------------------------------------------------------------------
-- 4. RPCs atómicos para redención de cupón y toma de pedido en reparto (anti-TOCTOU)
-- ---------------------------------------------------------------------------
create or replace function public.redeem_cupon(p_cupon_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  updated_id uuid;
begin
  update public.cupones
  set usos_actuales = usos_actuales + 1
  where id = p_cupon_id
    and activo = true
    and (starts_at is null or starts_at <= now())
    and (ends_at is null or ends_at >= now())
    and (max_usos is null or usos_actuales < max_usos)
  returning id into updated_id;

  return updated_id is not null;
end;
$$;

create or replace function public.release_cupon(p_cupon_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.cupones
  set usos_actuales = greatest(0, usos_actuales - 1)
  where id = p_cupon_id;
end;
$$;

create or replace function public.claim_reparto_pedido(
  p_pedido_id uuid,
  p_repartidor_id uuid,
  p_max_activos integer default 3
)
returns table (ok boolean, reason text, codigo text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_en_turno boolean;
  v_activos integer;
  v_codigo text;
begin
  -- Serializar tomas concurrentes del mismo repartidor.
  perform pg_advisory_xact_lock(hashtext('reparto:' || p_repartidor_id::text));

  select ru.en_turno into v_en_turno
  from public.repartidor_ubicaciones ru
  where ru.user_id = p_repartidor_id;

  if coalesce(v_en_turno, false) = false then
    return query select false, 'off_shift'::text, null::text;
    return;
  end if;

  select count(*) into v_activos
  from public.pedidos p
  where p.repartidor_id = p_repartidor_id
    and p.estado in ('listo', 'en_camino');

  if v_activos >= coalesce(p_max_activos, 3) then
    return query select false, 'max_reached'::text, null::text;
    return;
  end if;

  update public.pedidos
  set repartidor_id = p_repartidor_id,
      asignado_at = now()
  where id = p_pedido_id
    and tipo = 'delivery'
    and estado = 'listo'
    and repartidor_id is null
  returning pedidos.codigo into v_codigo;

  if v_codigo is null then
    return query select false, 'unavailable'::text, null::text;
    return;
  end if;

  return query select true, 'ok'::text, v_codigo;
end;
$$;

revoke all on function public.redeem_cupon(uuid) from public, anon, authenticated;
grant execute on function public.redeem_cupon(uuid) to service_role;

revoke all on function public.release_cupon(uuid) from public, anon, authenticated;
grant execute on function public.release_cupon(uuid) to service_role;

revoke all on function public.claim_reparto_pedido(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_reparto_pedido(uuid, uuid, integer) to service_role;

-- ---------------------------------------------------------------------------
-- 5. search_path en metodos_pago_touch, ocultar pago.* en site_content y bucket menu-media
-- ---------------------------------------------------------------------------
create or replace function public.metodos_pago_touch()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop policy if exists "site_content_public_read" on public.site_content;
create policy "site_content_public_read" on public.site_content
  for select
  using (section_key <> 'pago' or public.is_gm());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'menu-media',
  'menu-media',
  true,
  52428800,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'video/mp4', 'video/webm']
)
on conflict (id) do update
  set public = true,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
