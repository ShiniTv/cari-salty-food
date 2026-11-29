-- Modificadores / extras por ítem del menú + cupones de descuento.
-- Los modificadores viven en `items.modificadores` (jsonb array) para evitar joins extra
-- y permitir recálculo server-side inmediato en /api/pedidos y /api/pos/pedidos.
-- Los cupones tienen RLS gm-only: los clientes nunca listan todos los códigos, solo validan
-- uno puntual vía POST /api/cupones/validar (rate-limited).

alter table public.items
  add column if not exists modificadores jsonb not null default '[]'::jsonb
  check (jsonb_typeof(modificadores) = 'array');

create table if not exists public.cupones (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique check (
    char_length(codigo) between 3 and 32
    and codigo = upper(trim(codigo))
  ),
  descripcion text check (descripcion is null or char_length(descripcion) <= 200),
  tipo text not null check (tipo in ('pct', 'fijo')),
  valor numeric(10, 2) not null check (
    valor > 0
    and (tipo <> 'pct' or valor <= 100)
  ),
  minimo_usd numeric(10, 2) not null default 0 check (minimo_usd >= 0),
  max_usos integer check (max_usos is null or max_usos > 0),
  usos_actuales integer not null default 0 check (usos_actuales >= 0),
  activo boolean not null default true,
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_cupones_codigo_activo
  on public.cupones (codigo)
  where activo;

alter table public.cupones enable row level security;

drop policy if exists "cupones_gm_all" on public.cupones;
create policy "cupones_gm_all" on public.cupones
  for all to authenticated
  using (public.is_gm())
  with check (public.is_gm());

-- Registro del cupón aplicado en pedidos (audit / ticket).
alter table public.pedidos
  add column if not exists cupon_codigo text,
  add column if not exists cupon_descuento numeric(10, 2) not null default 0;
