-- El PIN también cierra las escrituras de pedidos hechas desde el navegador.
-- El cobro no puede nacer de un cambio de estado: tiene que pasar por /api/pos/cobrar.

create or replace function public.pedidos_caja_ops_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  role text := public.staff_role();
begin
  if auth.role() = 'service_role' then
    return new;
  end if;

  if role in ('gm', 'recepcion')
    and new.estado = 'pagado'
    and old.pagado_at is null
  then
    raise exception 'El cobro pasa por caja';
  end if;

  if role in ('gm', 'recepcion')
    and exists (select 1 from public.caja_pin p where p.user_id = auth.uid())
    and not exists (
      select 1
      from public.caja_desbloqueo d
      where d.user_id = auth.uid()
        and d.expires_at > now()
    )
  then
    raise exception 'Caja bloqueada. Ingresá el PIN.';
  end if;

  return new;
end;
$$;

drop trigger if exists pedidos_caja_ops_guard on public.pedidos;
create trigger pedidos_caja_ops_guard
  before update on public.pedidos
  for each row execute function public.pedidos_caja_ops_guard();
