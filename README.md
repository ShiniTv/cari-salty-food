# Cari Salty Food

Sitio premium + panel GM privado (`/gm`) para editar menú, media, precios y promos.

## Desarrollo

```bash
npm install
npm run dev
```

## Panel GM

1. Creá proyecto Supabase y corré migraciones en `supabase/migrations/` (en orden).
2. Variables en `.env`:

```
PUBLIC_SUPABASE_URL=
PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
SUPABASE_URL=
```

3. Creá usuario en Auth (desactivá sign-up público en producción).
4. Promovélo a GM:

```sql
insert into public.profiles (user_id, role)
values ('<USER_UUID>', 'gm')
on conflict (user_id) do update set role = 'gm';
```

5. Abrí `/gm` — login, CRUD menú/media/promos/textos/pedidos.

`/admin` redirige a `/gm`.

## Tests

```bash
npm run test:unit
npm run test:security
npm run test:e2e
npm run build
```

## WhatsApp

`https://wa.me/584260478368`
