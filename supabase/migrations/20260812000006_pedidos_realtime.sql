-- GM desk: realtime for pedidos (aviso en vivo de nuevos pedidos + cambios de estado).
-- El tab "Pedidos" del panel GM se suscribe a INSERT/UPDATE vía supabase-js.

do $$ begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'pedidos'
  ) then
    alter publication supabase_realtime add table public.pedidos;
  end if;
end $$;

-- Enviar el registro completo en UPDATE (default: solo la columna cambiada)
alter table public.pedidos replica identity full;
