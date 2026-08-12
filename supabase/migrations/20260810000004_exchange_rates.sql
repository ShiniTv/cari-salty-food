-- Dual-currency: official USD/VES rate (BCV) + per-order snapshot columns.
-- Rate is fetched from https://www.bcv.org.ve/ by src/lib/rates.ts (cron +
-- stale-while-revalidate), stored here, and snapshotted onto each pedido so
-- totals never drift after creation.

create table if not exists public.exchange_rates (
  id uuid primary key default gen_random_uuid(),
  moneda text not null default 'USD',
  tasa numeric(14, 4) not null,
  fecha date not null,
  fuente text not null default 'BCV',
  created_at timestamptz not null default now(),
  unique (moneda, fecha)
);

alter table public.exchange_rates enable row level security;

-- Public read (site shows Bs totals without auth)
drop policy if exists "exchange_rates_public_read" on public.exchange_rates;
create policy "exchange_rates_public_read" on public.exchange_rates
  for select using (true);

-- Writes only via service role (server / cron), never from client.

-- Per-order snapshot columns
alter table public.pedidos
  add column if not exists total_bs numeric(14, 2),
  add column if not exists tasa_usd_ves numeric(14, 4);
