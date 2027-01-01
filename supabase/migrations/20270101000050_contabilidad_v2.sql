-- Contabilidad v2: auditoría contable, RIF proveedores, columnas fiscales VE,
-- métodos Zelle/Binance, moneda USDT, índice anti-duplicado de facturas y cierres mensuales.
-- Migración aditiva y compatible con la versión anterior.

-- 1. Datos fiscales opcionales en proveedores
alter table public.proveedores
  add column if not exists rif text,
  add column if not exists direccion text,
  add column if not exists email text;

-- 2. Columnas fiscales VE y trazabilidad de anulación en facturas_compra
alter table public.facturas_compra
  add column if not exists numero_control text,
  add column if not exists exento_usd numeric(14, 2) default 0 check (exento_usd is null or exento_usd >= 0),
  add column if not exists base_imponible_usd numeric(14, 2) default 0 check (base_imponible_usd is null or base_imponible_usd >= 0),
  add column if not exists iva_pct numeric(5, 2) default 0 check (iva_pct is null or (iva_pct >= 0 and iva_pct <= 100)),
  add column if not exists iva_usd numeric(14, 2) default 0 check (iva_usd is null or iva_usd >= 0),
  add column if not exists igtf_usd numeric(14, 2) default 0 check (igtf_usd is null or igtf_usd >= 0),
  add column if not exists retencion_iva_usd numeric(14, 2) default 0 check (retencion_iva_usd is null or retencion_iva_usd >= 0),
  add column if not exists retencion_islr_usd numeric(14, 2) default 0 check (retencion_islr_usd is null or retencion_islr_usd >= 0),
  add column if not exists anulado_at timestamptz,
  add column if not exists anulado_por uuid,
  add column if not exists motivo_anulacion text;

-- 3. Trazabilidad de anulación en gastos
alter table public.gastos
  add column if not exists anulado_at timestamptz,
  add column if not exists anulado_por uuid,
  add column if not exists motivo_anulacion text;

-- 4. Evitar facturas duplicadas del mismo proveedor (solo entre facturas activas)
create unique index if not exists idx_facturas_compra_proveedor_numero_activo
  on public.facturas_compra (proveedor_id, lower(trim(numero)))
  where estado <> 'anulada';

-- 5. Ampliar CHECK de moneda (agregar USDT) y metodo_pago (agregar zelle y binance)
alter table public.facturas_compra drop constraint if exists facturas_compra_moneda_check;
alter table public.facturas_compra
  add constraint facturas_compra_moneda_check
  check (moneda in ('USD', 'VES', 'USDT'));

alter table public.gastos drop constraint if exists gastos_moneda_check;
alter table public.gastos
  add constraint gastos_moneda_check
  check (moneda in ('USD', 'VES', 'USDT'));

alter table public.gastos drop constraint if exists gastos_metodo_pago_check;
alter table public.gastos
  add constraint gastos_metodo_pago_check
  check (
    metodo_pago in (
      'efectivo',
      'efectivo_usd',
      'efectivo_ves',
      'pago_movil',
      'transferencia',
      'tarjeta',
      'zelle',
      'binance',
      'otro'
    )
  );

-- 6. Tabla de períodos contables mensuales (cierres)
create table if not exists public.periodos_contables (
  periodo text primary key check (periodo ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  estado text not null default 'abierto' check (estado in ('abierto', 'cerrado')),
  cerrado_at timestamptz,
  cerrado_por uuid,
  notas text,
  updated_at timestamptz not null default now()
);

alter table public.periodos_contables enable row level security;

drop policy if exists periodos_contables_gm_all on public.periodos_contables;
create policy periodos_contables_gm_all on public.periodos_contables
  for all to authenticated
  using ((select public.is_gm()))
  with check ((select public.is_gm()));

drop policy if exists mfa_admin_insert on public.periodos_contables;
create policy mfa_admin_insert on public.periodos_contables as restrictive
  for insert to authenticated
  with check (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ));

drop policy if exists mfa_admin_update on public.periodos_contables;
create policy mfa_admin_update on public.periodos_contables as restrictive
  for update to authenticated
  using (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ))
  with check (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ));

drop policy if exists mfa_admin_delete on public.periodos_contables;
create policy mfa_admin_delete on public.periodos_contables as restrictive
  for delete to authenticated
  using (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' or not exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'gm'
  ));

-- 7. Extender triggers de auditoría (ops_auditar) a las tablas contables
drop trigger if exists ops_auditoria on public.gastos;
create trigger ops_auditoria after insert or update or delete on public.gastos
for each row execute function public.ops_auditar(
  '["fecha","categoria_id","concepto","moneda","monto","tasa","monto_usd","metodo_pago","referencia","proveedor_id","factura_id","anulado","anulado_at","motivo_anulacion"]'
);

drop trigger if exists ops_auditoria on public.facturas_compra;
create trigger ops_auditoria after insert or update or delete on public.facturas_compra
for each row execute function public.ops_auditar(
  '["proveedor_id","numero","numero_control","fecha","vencimiento","categoria_id","moneda","monto","tasa","monto_usd","estado","exento_usd","base_imponible_usd","iva_pct","iva_usd","igtf_usd","retencion_iva_usd","retencion_islr_usd","anulado_at","motivo_anulacion"]'
);

drop trigger if exists ops_auditoria on public.proveedores;
create trigger ops_auditoria after insert or update or delete on public.proveedores
for each row execute function public.ops_auditar(
  '["nombre","rif","telefono","email","direccion","nota","activo"]'
);

drop trigger if exists ops_auditoria on public.categorias_gasto;
create trigger ops_auditoria after insert or update or delete on public.categorias_gasto
for each row execute function public.ops_auditar(
  '["nombre","orden","activa"]'
);
