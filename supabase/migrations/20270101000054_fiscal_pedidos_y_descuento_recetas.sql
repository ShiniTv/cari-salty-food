-- Sprint 4: Snapshot fiscal VE (IVA/IGTF/control) en pedidos y descuento automático idempotente de recetas.
-- Migración aditiva y compatible con la versión anterior.

alter table public.pedidos
  add column if not exists fiscal_exento_usd numeric(14,2) default 0 check (fiscal_exento_usd is null or fiscal_exento_usd >= 0),
  add column if not exists fiscal_base_imponible_usd numeric(14,2) default 0 check (fiscal_base_imponible_usd is null or fiscal_base_imponible_usd >= 0),
  add column if not exists fiscal_iva_pct numeric(5,2) default 0 check (fiscal_iva_pct is null or (fiscal_iva_pct >= 0 and fiscal_iva_pct <= 100)),
  add column if not exists fiscal_iva_usd numeric(14,2) default 0 check (fiscal_iva_usd is null or fiscal_iva_usd >= 0),
  add column if not exists fiscal_igtf_pct numeric(5,2) default 0 check (fiscal_igtf_pct is null or (fiscal_igtf_pct >= 0 and fiscal_igtf_pct <= 100)),
  add column if not exists fiscal_igtf_usd numeric(14,2) default 0 check (fiscal_igtf_usd is null or fiscal_igtf_usd >= 0),
  add column if not exists fiscal_numero_control text,
  add column if not exists fiscal_documento text,
  add column if not exists insumos_descontados_at timestamptz;

comment on column public.pedidos.insumos_descontados_at is
  'Marca de tiempo cuando se descontaron los insumos de receta_items; garantiza idempotencia.';

create or replace function public.descontar_receta_pedido(p_pedido_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pedido record;
  v_item jsonb;
  v_item_id text;
  v_qty numeric;
  v_descontados integer := 0;
begin
  select id, items_json, insumos_descontados_at
    into v_pedido
    from public.pedidos
   where id = p_pedido_id
     for update;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  if v_pedido.insumos_descontados_at is not null then
    return jsonb_build_object('ok', true, 'skipped', true, 'reason', 'already_deducted');
  end if;

  if jsonb_typeof(v_pedido.items_json) = 'array' then
    for v_item in select value from jsonb_array_elements(v_pedido.items_json)
    loop
      v_item_id := v_item ->> 'id';
      v_qty := greatest(coalesce((v_item ->> 'qty')::numeric, 0), 0);
      if v_item_id is not null and v_qty > 0 then
        update public.insumos i
           set stock_actual = greatest(0, round((i.stock_actual - (r.cantidad * v_qty))::numeric, 3)),
               updated_at = now()
          from public.receta_items r
         where r.item_id = v_item_id
           and r.insumo_id = i.id;
        get diagnostics v_descontados = row_count;
      end if;
    end loop;
  end if;

  update public.pedidos
     set insumos_descontados_at = now()
   where id = p_pedido_id;

  return jsonb_build_object('ok', true, 'skipped', false, 'updated_rows', v_descontados);
end;
$$;

revoke all on function public.descontar_receta_pedido(uuid) from public, anon, authenticated;
grant execute on function public.descontar_receta_pedido(uuid) to service_role;
