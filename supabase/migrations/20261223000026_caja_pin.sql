-- PIN de caja: una sesión de Supabase abierta no alcanza para cobrar ni mover la caja.
-- El hash y el desbloqueo viven solo en el servidor (service role). Sin policies de
-- lectura para anon/authenticated, así el navegador no puede leer el hash.
-- También deja staff_role() leyendo únicamente public.profiles, igual que is_gm().

create or replace function public.staff_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select p.role from public.profiles p where p.user_id = auth.uid()),
    'viewer'
  );
$$;

create table if not exists public.caja_pin (
  user_id uuid primary key references auth.users (id) on delete cascade,
  pin_hash text not null,
  intentos integer not null default 0 check (intentos >= 0),
  bloqueado_hasta timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.caja_desbloqueo (
  user_id uuid primary key references auth.users (id) on delete cascade,
  token_hash text not null,
  expires_at timestamptz not null,
  updated_at timestamptz not null default now()
);

alter table public.caja_pin enable row level security;
alter table public.caja_desbloqueo enable row level security;

revoke all on table public.caja_pin from anon, authenticated;
revoke all on table public.caja_desbloqueo from anon, authenticated;
