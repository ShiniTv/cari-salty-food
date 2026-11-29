-- Arqueo / cierre de caja por turno (POS y GM).
-- Solo puede existir un turno abierto a la vez (índice único parcial).
-- Lectura: gm y recepcion. Escritura: solo server-side (service role vía /api/pos/caja)
-- para que nadie pueda alterar un cierre ya registrado ni los totales esperados.

create table if not exists public.caja_turnos (
  id uuid primary key default gen_random_uuid(),
  abierto_por uuid references auth.users (id) on delete set null,
  abierto_por_nombre text,
  cerrado_por uuid references auth.users (id) on delete set null,
  cerrado_por_nombre text,
  abierto_at timestamptz not null default now(),
  cerrado_at timestamptz,
  estado text not null default 'abierto' check (estado in ('abierto', 'cerrado')),
  fondo_usd numeric(14, 2) not null default 0 check (fondo_usd >= 0),
  fondo_ves numeric(14, 2) not null default 0 check (fondo_ves >= 0),
  esperado_json jsonb not null default '{}'::jsonb check (jsonb_typeof(esperado_json) = 'object'),
  contado_json jsonb not null default '{}'::jsonb check (jsonb_typeof(contado_json) = 'object'),
  total_esperado_usd numeric(14, 2),
  total_contado_usd numeric(14, 2),
  diferencia_usd numeric(14, 2),
  tasa_bcv numeric(14, 4),
  notas text check (notas is null or char_length(notas) <= 500)
);

-- Garantiza como máximo un turno abierto en toda la caja.
create unique index if not exists idx_caja_turnos_unico_abierto
  on public.caja_turnos ((true))
  where estado = 'abierto';

create index if not exists idx_caja_turnos_abierto_at
  on public.caja_turnos (abierto_at desc);

alter table public.caja_turnos enable row level security;

drop policy if exists "caja_turnos_staff_read" on public.caja_turnos;
create policy "caja_turnos_staff_read" on public.caja_turnos
  for select to authenticated
  using (public.staff_role() in ('gm', 'recepcion'));
