-- Limpieza de datos de prueba. Deshabilitada por defecto, incluso para service_role.
-- Un administrador de la base de pruebas puede habilitarla con:
-- update public.control_limpieza_pruebas set habilitada = true;
begin;

create table public.control_limpieza_pruebas (
  id boolean primary key default true check (id),
  habilitada boolean not null default false
);
insert into public.control_limpieza_pruebas(id, habilitada) values (true, false);
alter table public.control_limpieza_pruebas enable row level security;
revoke all on public.control_limpieza_pruebas from public, anon, authenticated, service_role;

create or replace function public.ops_limpiar_pedidos_prueba(p_solo_verificar boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_pedidos integer;
begin
  if not coalesce((select habilitada from public.control_limpieza_pruebas where id), false) then
    perform public.ops_error('La limpieza de pedidos está deshabilitada en esta base de datos', 403);
  end if;
  if p_solo_verificar then
    return jsonb_build_object('ok', true);
  end if;

  perform public.ops_lock_caja(true);
  perform set_config('app.limpieza_pruebas', '1', true);

  delete from public.pedidos where id is not null;
  get diagnostics v_pedidos = row_count;

  delete from public.auditoria
   where tabla in ('pedidos', 'pagos')
      or (tabla = 'stock_movimientos' and cambios -> 'pedido_id' ->> 'despues' is not null);

  delete from public.pagos_turno_diferido where pago_id is not null;
  delete from public.pagos where pago_original_id is not null;
  delete from public.pagos where id is not null;
  delete from public.operaciones_idempotentes where clave is not null;

  perform set_config('app.limpieza_pruebas', '', true);
  return jsonb_build_object('ok', true, 'pedidos', v_pedidos);
end;
$$;

revoke all on function public.ops_limpiar_pedidos_prueba(boolean) from public, anon, authenticated;
grant execute on function public.ops_limpiar_pedidos_prueba(boolean) to service_role;

commit;
