-- Attach drink thumbnails for cart / menu (local media keys).
update public.items set imagen_url = '/media/bebida-refresco.png'
where id in ('refresco-350', 'refresco-1lt', 'refresco-2lt');

update public.items set imagen_url = '/media/bebida-malta-te.png'
where id in ('malta', 'nestea');

update public.items set imagen_url = '/media/bebida-cerveza.png'
where id in ('cerveza', 'carorena');

update public.items set imagen_url = '/media/food-6.webp'
where id in ('clasicas-papas', 'dados-kids') and (imagen_url is null or imagen_url like '%food-6.jpg');
