-- Guardado atómico de la configuración inicial de un negocio nuevo.
begin;
set local lock_timeout = '10s';

create or replace function public.instalacion_guardar(
  p_actor uuid,
  p_datos jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_inst public.instalacion%rowtype;
  v_key text;
  v_value text;
  v_zona jsonb;
  v_id text;
  v_ids text[] := '{}'::text[];
  v_orden integer := 0;
begin
  if p_actor is null or not exists (
    select 1 from public.profiles where user_id = p_actor and role = 'gm'
  ) then
    perform public.ops_error('Solo un administrador puede configurar el negocio', 403);
  end if;

  perform public.ops_lock_caja(true);
  select * into v_inst from public.instalacion where id for update;
  if v_inst.modo is distinct from 'clean' then
    perform public.ops_error('Esta configuración corresponde a una instalación nueva', 409);
  end if;
  if p_datos is null or jsonb_typeof(p_datos) <> 'object'
     or jsonb_typeof(p_datos -> 'contenido') is distinct from 'object'
     or jsonb_typeof(p_datos -> 'zonas') is distinct from 'array' then
    perform public.ops_error('Configuración inválida', 400);
  end if;

  perform set_config('app.actor_id', p_actor::text, true);
  perform set_config('app.actor_tipo', 'staff', true);

  for v_key, v_value in select key, value from jsonb_each_text(p_datos -> 'contenido') loop
    if v_key not in (
      'brand.nombre', 'brand.whatsapp', 'brand.direccion', 'brand.ciudad', 'brand.estado',
      'ops.horario', 'ops.delivery_local', 'ops.delivery_externo', 'ops.pickup',
      'contacto.horarios', 'contacto.zonas_delivery'
    ) then
      perform public.ops_error('Campo de configuración no permitido', 400);
    end if;
    insert into public.site_content(section_key, field_key, value_text)
    values (split_part(v_key, '.', 1), split_part(v_key, '.', 2), coalesce(v_value, ''))
    on conflict (section_key, field_key) do update
      set value_text = excluded.value_text, updated_at = now();
  end loop;

  if nullif(btrim(p_datos -> 'contenido' ->> 'brand.nombre'), '') is not null then
    update public.organizaciones
       set nombre = btrim(p_datos -> 'contenido' ->> 'brand.nombre')
     where id = v_inst.organizacion_id;
  end if;

  for v_zona in select value from jsonb_array_elements(p_datos -> 'zonas') loop
    v_orden := v_orden + 1;
    v_id := nullif(v_zona ->> 'id', '');
    if coalesce(btrim(v_zona ->> 'nombre'), '') = ''
       or (v_zona ->> 'costo_usd') is null
       or (v_zona ->> 'costo_usd')::numeric < 0 then
      perform public.ops_error('Zona de delivery inválida', 400);
    end if;
    if v_id is null then
      v_id := 'zona-' || gen_random_uuid()::text;
      insert into public.delivery_zonas(id, nombre, costo_usd, activa, orden)
      values (v_id, btrim(v_zona ->> 'nombre'), (v_zona ->> 'costo_usd')::numeric, true, v_orden);
    else
      update public.delivery_zonas
         set nombre = btrim(v_zona ->> 'nombre'),
             costo_usd = (v_zona ->> 'costo_usd')::numeric,
             activa = true,
             orden = v_orden
       where id = v_id;
      if not found then
        perform public.ops_error('Una zona de delivery ya no existe', 409);
      end if;
    end if;
    v_ids := array_append(v_ids, v_id);
  end loop;

  update public.delivery_zonas set activa = false
   where activa and not (id = any(v_ids));

  -- Un cambio relevante cierra el sitio hasta que el dueño vuelva a confirmarlo.
  if v_inst.publicado_at is not null
     and v_inst.configuracion_confirmada is distinct from public.instalacion_configuracion() then
    update public.instalacion set publicado_at = null, publicado_por = null where id;
  end if;

  insert into public.auditoria(tabla, registro_id, accion, usuario_id, actor_tipo, cambios)
  values ('instalacion', v_inst.organizacion_id::text, 'configurar', p_actor, 'staff',
          jsonb_build_object('zonas', v_orden));

  perform set_config('app.actor_id', '', true);
  perform set_config('app.actor_tipo', '', true);
  return jsonb_build_object(
    'ok', true,
    'publicado', (select publicado_at is not null from public.instalacion where id)
  );
end;
$$;

revoke all on function public.instalacion_guardar(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.instalacion_guardar(uuid, jsonb) to service_role;

commit;
