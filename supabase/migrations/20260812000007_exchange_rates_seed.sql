-- Bootstrap inicial de exchange_rates: /api/tasa responde 200 desde una DB
-- recién creada (antes del primer cron/fetch). Fecha deliberadamente un día
-- anterior para que el stale-while-revalidate refresque desde BCV en el primer
-- request; si BCV no responde, se sirve este valor como último conocido.
insert into public.exchange_rates (moneda, tasa, fecha, fuente)
values ('USD', 764.3486, '2026-08-11', 'BCV')
on conflict (moneda, fecha) do nothing;
