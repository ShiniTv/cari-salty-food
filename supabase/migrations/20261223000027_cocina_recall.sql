-- Recall de cocina: listo -> en_preparacion dentro de 10 minutos, sin repartidor.
-- El reloj listo_at se limpia para que el próximo "listo" vuelva a aparecer en el KDS.

alter table public.pedidos
  add column if not exists recall_at timestamptz,
  add column if not exists recall_por uuid references auth.users (id) on delete set null;

create or replace function public.pedidos_guard_staff_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  role text := public.staff_role();
begin
  if auth.role() = 'service_role' or public.is_gm() then
    return new;
  end if;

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
    or new.recall_at is distinct from old.recall_at
    or new.recall_por is distinct from old.recall_por
    or new.created_at is distinct from old.created_at
  then
    raise exception 'Solo un administrador puede modificar montos o datos del pedido';
  end if;

  if (new.repartidor_id is distinct from old.repartidor_id or new.asignado_at is distinct from old.asignado_at)
    and role <> 'recepcion'
  then
    raise exception 'Solo administración o caja pueden asignar un repartidor';
  end if;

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
      if old.estado = 'listo' and new.estado = 'en_preparacion' then
        if old.repartidor_id is not null then
          raise exception 'No se puede devolver a cocina un pedido con repartidor';
        end if;
        if old.listo_at is null or old.listo_at < now() - interval '10 minutes' then
          raise exception 'El tiempo para devolver el pedido a cocina ya pasó';
        end if;
      elsif not (
        (old.estado in ('pagado', 'disponible') and new.estado = 'en_preparacion')
        or (old.estado = 'en_preparacion' and new.estado = 'listo')
      ) then
        raise exception 'Cocina solo puede avanzar la preparación';
      end if;
    end if;
  end if;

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

-- Corre después del guard (orden alfabético) y también para GM, que el guard deja pasar.
create or replace function public.pedidos_recall_clock()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  role text := public.staff_role();
begin
  if old.estado = 'listo' and new.estado = 'en_preparacion' then
    if auth.role() is distinct from 'service_role' and role in ('cocina', 'gm') then
      if old.repartidor_id is not null or new.repartidor_id is not null then
        raise exception 'No se puede devolver a cocina un pedido con repartidor';
      end if;
      if old.listo_at is null or old.listo_at < now() - interval '10 minutes' then
        raise exception 'El tiempo para devolver el pedido a cocina ya pasó';
      end if;
      if old.estado in ('en_camino', 'entregado') then
        raise exception 'Ese pedido ya salió de cocina';
      end if;
    end if;
    new.listo_at := null;
    new.recall_at := now();
    new.recall_por := auth.uid();
  end if;
  return new;
end;
$$;

drop trigger if exists pedidos_recall_clock on public.pedidos;
create trigger pedidos_recall_clock
  before update on public.pedidos
  for each row execute function public.pedidos_recall_clock();
