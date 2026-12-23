-- Each drink gets its own photo. Shared category placeholders stay only as a last resort
-- when a row still points at the old generic files and has no GM media attached.
update public.items set imagen_url = '/media/bebida-refresco-350.webp'
where id = 'refresco-350'
  and media_id is null
  and (imagen_url is null or imagen_url in ('/media/bebida-refresco.png', '/media/bebida-refresco-350.webp'));

update public.items set imagen_url = '/media/bebida-refresco-1lt.webp'
where id = 'refresco-1lt'
  and media_id is null
  and (imagen_url is null or imagen_url in ('/media/bebida-refresco.png', '/media/bebida-refresco-1lt.webp'));

update public.items set imagen_url = '/media/bebida-refresco-2lt.webp'
where id = 'refresco-2lt'
  and media_id is null
  and (imagen_url is null or imagen_url in ('/media/bebida-refresco.png', '/media/bebida-refresco-2lt.webp'));

update public.items set imagen_url = '/media/bebida-malta.webp'
where id = 'malta'
  and media_id is null
  and (imagen_url is null or imagen_url in ('/media/bebida-malta-te.png', '/media/bebida-malta.webp'));

update public.items set imagen_url = '/media/bebida-nestea.webp'
where id = 'nestea'
  and media_id is null
  and (imagen_url is null or imagen_url in ('/media/bebida-malta-te.png', '/media/bebida-nestea.webp'));

update public.items set imagen_url = '/media/bebida-cerveza-lata.webp'
where id = 'cerveza'
  and media_id is null
  and (imagen_url is null or imagen_url in ('/media/bebida-cerveza.png', '/media/bebida-cerveza-lata.webp'));

update public.items set imagen_url = '/media/bebida-carorena.webp'
where id = 'carorena'
  and media_id is null
  and (imagen_url is null or imagen_url in ('/media/bebida-cerveza.png', '/media/bebida-carorena.webp'));
