-- Phase 2: per-table QR tokens + canal `mesa` for customer self-order at the table.

alter table public.mesas
  add column if not exists qr_token text;

-- Backfill opaque tokens for existing rows (unique, URL-safe).
update public.mesas
set qr_token = substr(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 1, 22)
where qr_token is null or btrim(qr_token) = '';

alter table public.mesas
  alter column qr_token set not null;

create unique index if not exists mesas_qr_token_uidx on public.mesas (qr_token);

comment on column public.mesas.qr_token is
  'Opaque public token for /m/<token> QR links (customer order + staff deep-link).';

-- Allow web-local self-order channel.
alter table public.pedidos drop constraint if exists pedidos_canal_check;
alter table public.pedidos
  add constraint pedidos_canal_check check (canal in ('web', 'pos', 'telefono', 'salon', 'mesa'));

-- Default new mesas get a token via trigger so INSERT without qr_token still works.
create or replace function public.mesas_ensure_qr_token()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.qr_token is null or btrim(new.qr_token) = '' then
    new.qr_token := substr(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 1, 22);
  end if;
  return new;
end;
$$;

drop trigger if exists mesas_ensure_qr_token_trg on public.mesas;
create trigger mesas_ensure_qr_token_trg
  before insert or update of qr_token on public.mesas
  for each row
  execute function public.mesas_ensure_qr_token();
