-- Replace placeholder / empty reseñas with real Instagram comments from @cari.saltyfood posts.
-- Source: public comments liked/engaged on brand posts (scraped while logged in).

-- Soft-disable empty or legacy seed rows so the site never renders blank cards.
update public.resenas
set activo = false
where coalesce(trim(texto), '') = ''
   or autor in ('@sofi.comeria', '@alejandro.apure', '@losmarquitosve');

insert into public.resenas (autor, texto, estrellas, destacado, activo)
select v.autor, v.texto, v.estrellas, v.destacado, true
from (
  values
    ('@anareina44', 'Las mejores hamburguesas del mundo 🤤🔥', 5, true),
    ('@marionnyg', 'Las mejores 😍🔥🤤', 5, true),
    ('@isaacphotooo', 'Se puede pedir una burger así de grande?! 🔥😍', 5, true),
    ('@maylis.jazpe', 'Para una hamburguesa tan grande merece un mordisco más grande y no lo pienso discutir. 😂', 5, false),
    ('@marionnyg', 'No me importa nada 😂 yo voy derechito por mi Burguer 😌😍', 5, false),
    ('@mariex_2', 'Dios mío por Dios, qué pecado 😢… Y uno comiendo arepa', 5, false)
) as v(autor, texto, estrellas, destacado)
where not exists (
  select 1 from public.resenas r
  where r.autor = v.autor and r.texto = v.texto
);
