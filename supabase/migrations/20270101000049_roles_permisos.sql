-- Apartado de Roles y Permisos configurable.
-- Migración aditiva y compatible: no modifica ni rompe profiles, is_gm() ni is_staff().
-- Las cuentas de sistema conservan su slug en public.profiles.role.

create table if not exists public.roles_config (
  slug text primary key check (slug ~ '^[a-z][a-z0-9_]{1,31}$'),
  nombre text not null check (char_length(trim(nombre)) between 2 and 48),
  descripcion text not null default '' check (char_length(descripcion) <= 240),
  home_route text check (home_route is null or home_route in ('/gm', '/pos', '/salon', '/cocina', '/reparto')),
  requiere_mfa boolean not null default false,
  es_sistema boolean not null default false,
  activo boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

create table if not exists public.rol_permisos (
  rol_slug text not null references public.roles_config (slug) on delete cascade,
  permiso_key text not null check (char_length(trim(permiso_key)) between 3 and 64),
  created_at timestamptz not null default now(),
  primary key (rol_slug, permiso_key)
);

create index if not exists idx_rol_permisos_permiso on public.rol_permisos (permiso_key);

alter table public.roles_config enable row level security;
alter table public.rol_permisos enable row level security;

-- Lectura solo para administradores con MFA (aal2) o service_role.
drop policy if exists roles_config_gm_read on public.roles_config;
create policy roles_config_gm_read on public.roles_config
  for select to authenticated
  using ((select public.is_gm()));

drop policy if exists roles_config_gm_write on public.roles_config;
create policy roles_config_gm_write on public.roles_config
  for all to authenticated
  using ((select public.is_gm()))
  with check ((select public.is_gm()));

drop policy if exists rol_permisos_gm_read on public.rol_permisos;
create policy rol_permisos_gm_read on public.rol_permisos
  for select to authenticated
  using ((select public.is_gm()));

drop policy if exists rol_permisos_gm_write on public.rol_permisos;
create policy rol_permisos_gm_write on public.rol_permisos
  for all to authenticated
  using ((select public.is_gm()))
  with check ((select public.is_gm()));

-- Políticas restrictivas de MFA para administradores (convención docs/SEGURIDAD.md).
drop policy if exists mfa_admin_insert on public.roles_config;
create policy mfa_admin_insert on public.roles_config as restrictive
  for insert to authenticated
  with check (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ));

drop policy if exists mfa_admin_update on public.roles_config;
create policy mfa_admin_update on public.roles_config as restrictive
  for update to authenticated
  using (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ))
  with check (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ));

drop policy if exists mfa_admin_delete on public.roles_config;
create policy mfa_admin_delete on public.roles_config as restrictive
  for delete to authenticated
  using (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ));

drop policy if exists mfa_admin_insert on public.rol_permisos;
create policy mfa_admin_insert on public.rol_permisos as restrictive
  for insert to authenticated
  with check (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ));

drop policy if exists mfa_admin_update on public.rol_permisos;
create policy mfa_admin_update on public.rol_permisos as restrictive
  for update to authenticated
  using (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ))
  with check (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ));

drop policy if exists mfa_admin_delete on public.rol_permisos;
create policy mfa_admin_delete on public.rol_permisos as restrictive
  for delete to authenticated
  using (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ));

-- Semilla idempotente de los 6 roles del sistema.
insert into public.roles_config (slug, nombre, descripcion, home_route, requiere_mfa, es_sistema, activo)
values
  ('gm', 'Administrador', 'Acceso total: menú, precios, contenido, pedidos, finanzas, equipo y seguridad.', '/gm', true, true, true),
  ('recepcion', 'Recepción', 'Caja, cobros, arqueo, pedidos web/POS y asignación de repartidores.', '/pos', false, true, true),
  ('cocina', 'Cocina', 'Pantalla de cocina (KDS). Prepara y marca pedidos listos sin ver montos ni teléfonos.', '/cocina', false, true, true),
  ('mesero', 'Mesero', 'Salón y mesas (/salon). Toma pedidos locales y marca entregados; no cobra.', '/salon', false, true, true),
  ('repartidor', 'Repartidor', 'Entregas asignadas (/reparto). Comparte ubicación GPS durante el turno.', '/reparto', false, true, true),
  ('viewer', 'Sin acceso', 'Cuenta sin acceso a pantallas operativas ni administrativas.', null, false, true, true)
on conflict (slug) do nothing;

insert into public.rol_permisos (rol_slug, permiso_key)
values
  -- gm (todos)
  ('gm', 'pedidos.leer'), ('gm', 'pedidos.crear_pos'), ('gm', 'pedidos.cobrar'), ('gm', 'pedidos.anular'),
  ('gm', 'cocina.avanzar'), ('gm', 'salon.operar'), ('gm', 'reparto.entregar'), ('gm', 'reparto.asignar'),
  ('gm', 'caja.abrir_cerrar'), ('gm', 'clientes.ver'),
  ('gm', 'menu.editar'), ('gm', 'promos.editar'), ('gm', 'inventario.editar'),
  ('gm', 'marca.editar'), ('gm', 'contenido.editar'), ('gm', 'modulos.editar'),
  ('gm', 'ventas.ver'), ('gm', 'contabilidad.ver'), ('gm', 'contabilidad.editar'),
  ('gm', 'metodos_pago.editar'), ('gm', 'equipo.gestionar'), ('gm', 'roles.gestionar'),
  ('gm', 'auditoria.ver'), ('gm', 'instalacion.gestionar'), ('gm', 'suscripcion.ver'),
  -- recepcion
  ('recepcion', 'pedidos.leer'), ('recepcion', 'pedidos.crear_pos'), ('recepcion', 'pedidos.cobrar'),
  ('recepcion', 'pedidos.anular'), ('recepcion', 'reparto.asignar'), ('recepcion', 'caja.abrir_cerrar'),
  ('recepcion', 'clientes.ver'),
  -- cocina
  ('cocina', 'pedidos.leer'), ('cocina', 'cocina.avanzar'),
  -- mesero
  ('mesero', 'pedidos.leer'), ('mesero', 'pedidos.crear_pos'), ('mesero', 'salon.operar'),
  -- repartidor
  ('repartidor', 'pedidos.leer'), ('repartidor', 'reparto.entregar')
on conflict (rol_slug, permiso_key) do nothing;

-- Función auxiliar para validar permisos granulares desde SQL o RLS.
-- Exige MFA (aal2) si el rol requiere MFA o es gm.
create or replace function public.has_permission(p_permiso text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    join public.roles_config r on r.slug = p.role and r.activo = true
    join public.rol_permisos rp on rp.rol_slug = r.slug and rp.permiso_key = p_permiso
    where p.user_id = (select auth.uid())
      and (
        (not r.requiere_mfa and p.role <> 'gm')
        or coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
      )
  );
$$;

revoke all on function public.has_permission(text) from public;
grant execute on function public.has_permission(text) to authenticated, service_role;
