-- Control contable operativo en el panel GM.
-- Libro en USD con moneda original y tasa (Bs por 1 USD).
-- Solo GM lee y escribe (RLS con public.is_gm()). Sin delete físico: se anula para dejar rastro.

create table if not exists public.categorias_gasto (
  id text primary key,
  nombre text not null,
  orden int not null default 0,
  activa boolean not null default true
);

create table if not exists public.proveedores (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  telefono text,
  nota text,
  activo boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.facturas_compra (
  id uuid primary key default gen_random_uuid(),
  proveedor_id uuid not null references public.proveedores (id) on delete restrict,
  numero text not null,
  fecha date not null,
  vencimiento date,
  categoria_id text not null references public.categorias_gasto (id) on delete restrict,
  moneda text not null check (moneda in ('USD', 'VES')),
  monto numeric(14, 2) not null check (monto > 0),
  tasa numeric(14, 4) check (tasa is null or tasa > 0),
  monto_usd numeric(14, 2) not null check (monto_usd > 0),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'parcial', 'pagada', 'anulada')),
  notas text,
  created_at timestamptz not null default now()
);

create table if not exists public.gastos (
  id uuid primary key default gen_random_uuid(),
  fecha date not null,
  categoria_id text not null references public.categorias_gasto (id) on delete restrict,
  concepto text not null,
  moneda text not null check (moneda in ('USD', 'VES')),
  monto numeric(14, 2) not null check (monto > 0),
  tasa numeric(14, 4) check (tasa is null or tasa > 0),
  monto_usd numeric(14, 2) not null check (monto_usd > 0),
  metodo_pago text not null check (
    metodo_pago in (
      'efectivo',
      'efectivo_usd',
      'efectivo_ves',
      'pago_movil',
      'transferencia',
      'tarjeta',
      'otro'
    )
  ),
  referencia text,
  proveedor_id uuid references public.proveedores (id) on delete restrict,
  factura_id uuid references public.facturas_compra (id) on delete restrict,
  anulado boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_gastos_fecha_activos
  on public.gastos (fecha desc)
  where not anulado;

create index if not exists idx_gastos_factura_id
  on public.gastos (factura_id)
  where factura_id is not null;

create index if not exists idx_facturas_compra_estado_venc
  on public.facturas_compra (estado, vencimiento);

create index if not exists idx_facturas_compra_proveedor
  on public.facturas_compra (proveedor_id);

create index if not exists idx_pedidos_pagado_at
  on public.pedidos (pagado_at desc)
  where pagado_at is not null;

alter table public.categorias_gasto enable row level security;
alter table public.proveedores enable row level security;
alter table public.facturas_compra enable row level security;
alter table public.gastos enable row level security;

drop policy if exists "categorias_gasto_gm_all" on public.categorias_gasto;
create policy "categorias_gasto_gm_all" on public.categorias_gasto
  for all to authenticated
  using (public.is_gm())
  with check (public.is_gm());

drop policy if exists "proveedores_gm_all" on public.proveedores;
create policy "proveedores_gm_all" on public.proveedores
  for all to authenticated
  using (public.is_gm())
  with check (public.is_gm());

drop policy if exists "facturas_compra_gm_all" on public.facturas_compra;
create policy "facturas_compra_gm_all" on public.facturas_compra
  for all to authenticated
  using (public.is_gm())
  with check (public.is_gm());

drop policy if exists "gastos_gm_all" on public.gastos;
create policy "gastos_gm_all" on public.gastos
  for all to authenticated
  using (public.is_gm())
  with check (public.is_gm());

insert into public.categorias_gasto (id, nombre, orden, activa) values
  ('insumos', 'Insumos', 1, true),
  ('alquiler', 'Alquiler', 2, true),
  ('servicios', 'Servicios', 3, true),
  ('nomina', 'Nómina', 4, true),
  ('empaque', 'Empaque', 5, true),
  ('delivery', 'Delivery', 6, true),
  ('mantenimiento', 'Mantenimiento', 7, true),
  ('marketing', 'Marketing', 8, true),
  ('otros', 'Otros', 9, true)
on conflict (id) do update set nombre = excluded.nombre, orden = excluded.orden;
