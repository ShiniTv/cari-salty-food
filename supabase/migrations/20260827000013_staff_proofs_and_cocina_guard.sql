-- Reception needs to open payment proofs at the POS desk.
-- Kitchen estado transitions must be enforced in Postgres (UI rules alone are not enough).

-- ---------------------------------------------------------------------------
-- payment-proofs: staff read (gm + recepcion + cocina)
-- ---------------------------------------------------------------------------
drop policy if exists "payment_proofs_gm_read" on storage.objects;
drop policy if exists "payment_proofs_staff_read" on storage.objects;
create policy "payment_proofs_staff_read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'payment-proofs'
    and public.is_staff()
  );

-- ---------------------------------------------------------------------------
-- pedidos: cocina cannot mark paid / jump estados; only advance the cook line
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

  return new;
end;
$$;
