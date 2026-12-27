-- Delivery del local, retiro por un tercero y motorizado externo.
-- El rol sigue siendo repartidor. El alcance separa quién puede tomar cada pedido.

alter table public.pedidos
  add column if not exists retiro_tercero boolean not null default false,
  add column if not exists reparto_modo text;

alter table public.pedidos drop constraint if exists pedidos_reparto_modo_check;
alter table public.pedidos
  add constraint pedidos_reparto_modo_check
  check (reparto_modo is null or reparto_modo in ('local', 'externo'));

update public.pedidos
set reparto_modo = 'local'
where tipo = 'delivery' and reparto_modo is null;

alter table public.profiles
  add column if not exists alcance_reparto text not null default 'local';

alter table public.profiles drop constraint if exists profiles_alcance_reparto_check;
alter table public.profiles
  add constraint profiles_alcance_reparto_check
  check (alcance_reparto in ('local', 'externo'));

insert into public.site_content (section_key, field_key, value_text) values
  ('ops', 'delivery_local', '1'),
  ('ops', 'delivery_externo', '0')
on conflict (section_key, field_key) do nothing;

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
  v_alcance text;
  v_modo text;
begin
  perform pg_advisory_xact_lock(hashtext('reparto:' || p_repartidor_id::text));

  select ru.en_turno into v_en_turno
  from public.repartidor_ubicaciones ru
  where ru.user_id = p_repartidor_id;

  if coalesce(v_en_turno, false) = false then
    return query select false, 'off_shift'::text, null::text;
    return;
  end if;

  select coalesce(p.alcance_reparto, 'local') into v_alcance
  from public.profiles p
  where p.user_id = p_repartidor_id and p.role = 'repartidor';

  if v_alcance is null then
    return query select false, 'unavailable'::text, null::text;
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

  select case when p.reparto_modo = 'externo' then 'externo' else 'local' end
    into v_modo
  from public.pedidos p
  where p.id = p_pedido_id;

  if v_modo is distinct from v_alcance then
    return query select false, 'unavailable'::text, null::text;
    return;
  end if;

  update public.pedidos
  set repartidor_id = p_repartidor_id,
      asignado_at = now()
  where id = p_pedido_id
    and tipo = 'delivery'
    and estado = 'listo'
    and repartidor_id is null
    and pagado_at is not null
    and (
      (v_alcance = 'externo' and reparto_modo = 'externo')
      or (v_alcance = 'local' and coalesce(reparto_modo, 'local') = 'local')
    )
  returning pedidos.codigo into v_codigo;

  if v_codigo is null then
    return query select false, 'unavailable'::text, null::text;
    return;
  end if;

  return query select true, 'ok'::text, v_codigo;
end;
$$;

revoke all on function public.claim_reparto_pedido(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_reparto_pedido(uuid, uuid, integer) to service_role;

-- Caja no cambia el modo de entrega desde el navegador. El externo no cobra la comida.
create or replace function public.pedidos_guard_entrega()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() = 'service_role' or public.is_gm() then
    return new;
  end if;

  if new.retiro_tercero is distinct from old.retiro_tercero
    or new.reparto_modo is distinct from old.reparto_modo
  then
    raise exception 'Solo un administrador puede cambiar el modo de entrega';
  end if;

  if public.staff_role() = 'repartidor'
    and coalesce(old.reparto_modo, 'local') = 'externo'
    and new.metodo_pago is distinct from old.metodo_pago
  then
    raise exception 'El motorizado externo no cobra la comida';
  end if;

  return new;
end;
$$;

drop trigger if exists pedidos_guard_entrega on public.pedidos;
create trigger pedidos_guard_entrega
  before update on public.pedidos
  for each row
  execute function public.pedidos_guard_entrega();
