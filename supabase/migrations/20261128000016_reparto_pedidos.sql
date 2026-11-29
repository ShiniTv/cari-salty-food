-- Reparto (delivery): rol `repartidor`, asignación de pedidos, estado `en_camino`,
-- pin de entrega y cobro al entregar.
--
-- El repartidor NO entra en is_staff(): esa función da lectura de todos los pedidos
-- (con teléfonos y direcciones de otros clientes). Su acceso es una policy propia
-- limitada a los pedidos asignados a su cuenta.

-- ---------------------------------------------------------------------------
-- 1. Rol
-- ---------------------------------------------------------------------------
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check check (
    role in ('gm', 'recepcion', 'cocina', 'mesero', 'repartidor', 'viewer')
  );

-- ---------------------------------------------------------------------------
-- 2. Columnas de reparto en pedidos
-- ---------------------------------------------------------------------------
alter table public.pedidos
  add column if not exists repartidor_id uuid references auth.users (id) on delete set null,
  add column if not exists asignado_at timestamptz,
  add column if not exists en_camino_at timestamptz,
  add column if not exists entregado_at timestamptz,
  add column if not exists cobrado_entrega_at timestamptz,
  add column if not exists lat double precision,
  add column if not exists lng double precision,
  add column if not exists referencia text;

alter table public.pedidos drop constraint if exists pedidos_coords_check;
alter table public.pedidos
  add constraint pedidos_coords_check check (
    (lat is null and lng is null)
    or (lat between -90 and 90 and lng between -180 and 180)
  );

alter table public.pedidos drop constraint if exists pedidos_referencia_check;
alter table public.pedidos
  add constraint pedidos_referencia_check check (referencia is null or char_length(referencia) <= 240);

create index if not exists pedidos_repartidor_idx
  on public.pedidos (repartidor_id)
  where repartidor_id is not null;

-- ---------------------------------------------------------------------------
-- 3. Estado `en_camino` (entre `listo` y `entregado`)
-- ---------------------------------------------------------------------------
alter table public.pedidos drop constraint if exists pedidos_estado_check;
alter table public.pedidos
  add constraint pedidos_estado_check check (
    estado in (
      'nuevo',
      'disponible',
      'no_disponible',
      'esperando_pago',
      'pago_en_revision',
      'pagado',
      'en_preparacion',
      'listo',
      'en_camino',
      'entregado',
      'cancelado',
      -- legacy during transition
      'confirmado'
    )
  );

-- Stamp de reloj para el panel de reparto (mismo patrón que preparacion_at / listo_at).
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
    elsif new.estado = 'en_camino' and new.en_camino_at is null then
      new.en_camino_at := now();
    elsif new.estado = 'entregado' and new.entregado_at is null then
      new.entregado_at := now();
    end if;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. RLS: el repartidor ve y mueve solo sus pedidos asignados
-- ---------------------------------------------------------------------------
drop policy if exists "pedidos_repartidor_read" on public.pedidos;
create policy "pedidos_repartidor_read" on public.pedidos
  for select to authenticated
  using (
    public.staff_role() = 'repartidor'
    and repartidor_id = auth.uid()
  );

drop policy if exists "pedidos_repartidor_update" on public.pedidos;
create policy "pedidos_repartidor_update" on public.pedidos
  for update to authenticated
  using (
    public.staff_role() = 'repartidor'
    and repartidor_id = auth.uid()
    and estado in ('listo', 'en_camino')
  )
  with check (
    public.staff_role() = 'repartidor'
    and repartidor_id = auth.uid()
  );

-- ---------------------------------------------------------------------------
-- 5. Guard trigger: reparto + columnas nuevas
-- Última definición: rige para todos los roles no-gm (ver migrationGuards.test.ts).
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

  -- Columns no non-GM staff may alter (financials, identity, channel, proof metadata,
  -- clocks and the customer pin).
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
    or new.lat is distinct from old.lat
    or new.lng is distinct from old.lng
    or new.referencia is distinct from old.referencia
    or new.en_camino_at is distinct from old.en_camino_at
    or new.entregado_at is distinct from old.entregado_at
    or new.cobrado_entrega_at is distinct from old.cobrado_entrega_at
    or new.created_at is distinct from old.created_at
  then
    raise exception 'Solo un administrador puede modificar montos o datos del pedido';
  end if;

  -- Only admin and caja assign a courier.
  if new.repartidor_id is distinct from old.repartidor_id and role <> 'recepcion' then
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
      or new.asignado_at is distinct from old.asignado_at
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
