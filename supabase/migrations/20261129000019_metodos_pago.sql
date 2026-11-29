-- Métodos de pago configurables en el panel GM + soporte de tasa USDT en pedidos.
-- RLS gm-only: los datos bancarios, cédulas, teléfonos, correos Zelle y Binance ID
-- nunca se exponen en tablas públicas. El portal del cliente los recibe solo desde
-- GET /api/pedidos/[codigo] (service role) cuando el pedido está en estado de pago.

create table if not exists public.metodos_pago (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (
    tipo in (
      'pago_movil',
      'transferencia',
      'binance',
      'zelle',
      'efectivo_usd',
      'efectivo_ves',
      'otro'
    )
  ),
  nombre text not null check (char_length(trim(nombre)) between 1 and 80),
  moneda text not null check (moneda in ('VES', 'USD', 'USDT')),
  datos_json jsonb not null default '{}'::jsonb check (jsonb_typeof(datos_json) = 'object'),
  instrucciones text check (instrucciones is null or char_length(instrucciones) <= 400),
  activo boolean not null default true,
  orden int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_metodos_pago_activos_orden
  on public.metodos_pago (orden asc, created_at asc)
  where activo;

create or replace function public.metodos_pago_touch()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists metodos_pago_touch on public.metodos_pago;
create trigger metodos_pago_touch
  before update on public.metodos_pago
  for each row execute function public.metodos_pago_touch();

alter table public.metodos_pago enable row level security;

drop policy if exists "metodos_pago_gm_all" on public.metodos_pago;
create policy "metodos_pago_gm_all" on public.metodos_pago
  for all to authenticated
  using (public.is_gm())
  with check (public.is_gm());

-- Columnas en pedidos para registrar tasa USDT (snapshot) y la cuenta elegida al pagar.
alter table public.pedidos
  add column if not exists tasa_usdt_ves numeric(14, 4),
  add column if not exists metodo_pago_id uuid references public.metodos_pago (id) on delete set null;

alter table public.pedidos drop constraint if exists pedidos_metodo_pago_check;
alter table public.pedidos
  add constraint pedidos_metodo_pago_check check (
    metodo_pago is null
    or metodo_pago in (
      'efectivo',
      'efectivo_usd',
      'efectivo_ves',
      'pago_movil',
      'transferencia',
      'tarjeta',
      'binance',
      'zelle',
      'otro'
    )
  );

-- ---------------------------------------------------------------------------
-- Última definición de pedidos_guard_staff_update (ver migrationGuards.test.ts).
-- Blinda también tasa_usdt_ves y metodo_pago_id para roles no-GM.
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
