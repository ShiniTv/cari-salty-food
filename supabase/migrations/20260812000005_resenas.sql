-- Reseñas / social proof (UGC) editable desde el panel GM
-- Antes vivían como textos sueltos en site_content; ahora son filas con estrellas.

create table if not exists public.resenas (
  id uuid primary key default gen_random_uuid(),
  autor text not null,
  texto text not null,
  estrellas int not null default 5 check (estrellas between 1 and 5),
  destacado boolean not null default false,
  activo boolean not null default true,
  creado_por uuid references auth.users (id),
  created_at timestamptz not null default now()
);

alter table public.resenas enable row level security;

-- Público: solo activas (el orden/destacado lo maneja la query)
drop policy if exists "resenas_public_read" on public.resenas;
create policy "resenas_public_read" on public.resenas
  for select using (activo = true);

drop policy if exists "resenas_gm_read_all" on public.resenas;
create policy "resenas_gm_read_all" on public.resenas
  for select to authenticated using (public.is_gm());

drop policy if exists "resenas_gm_write" on public.resenas;
create policy "resenas_gm_write" on public.resenas
  for all to authenticated using (public.is_gm()) with check (public.is_gm());

-- Seed con las reseñas que ya existían (migradas de site_content).
-- Guardado por autor para que re-ejecutar la migración no duplique filas.
insert into public.resenas (autor, texto, estrellas, destacado, activo)
select v.autor, v.texto, v.estrellas, v.destacado, v.activo
from (
  values
    (
      '@sofi.comeria',
      'La Cari es otra cosa: pan suave, crunch real y el cheddar en su punto. Las #1 de la ciudad, sin discusión.',
      5,
      true,
      true
    ),
    (
      '@alejandro.apure',
      'Pedí por WhatsApp y llegó caliente. La Royal me salvó el viernes y el sabor se quedó hasta el lunes.',
      5,
      true,
      true
    ),
    (
      '@losmarquitosve',
      'Vinimos por una burger y nos quedamos por los tequeños. Todo para compartir, todo delicioso.',
      5,
      false,
      true
    )
) as v(autor, texto, estrellas, destacado, activo)
where not exists (
  select 1 from public.resenas r where r.autor = v.autor
);
