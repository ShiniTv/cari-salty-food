# Deploy — Cari Salty Food

Vercel + GitHub Actions. Deploy automático por push a `main`.

## 1. Pipeline

```
push a main ──► GitHub Actions (CI)      ──► Vercel (auto-deploy)
                 · npm ci                    · build en /vercel/output
                 · typecheck + lint          · deploy de la función server + estáticos
                 · test:unit                 · dominio https://cari-five.vercel.app
                 · build
                 · test:e2e chromium
                 · npm audit (0 high)
                 · LHCI (a11y/CLS)
```

- **CI:** `.github/workflows/ci.yml` — Node 22, solo el proyecto `chromium` de Playwright.
  Sin secrets: los tests corren con el catálogo de fallback local.
- **Auto-deploy:** el proyecto Vercel (`cari`) está conectado al repo GitHub `ShiniTv/cari-salty-food`.
- **Manual:** `npx vercel --prod`.

## 2. Variables de entorno en Vercel

Obligatorias (Production, Preview y Development):

```
PUBLIC_SUPABASE_URL
PUBLIC_SUPABASE_ANON_KEY
SUPABASE_URL
SUPABASE_SERVICE_ROLE_KEY
CRON_SECRET
```

Opcionales:

```
KV_REST_API_URL / KV_REST_API_TOKEN          # o UPSTASH_REDIS_REST_* — rate limit durable
ALERT_WEBHOOK_URL                            # POST JSON en fallos de API (Slack/Discord/etc.)
```

- **`CRON_SECRET`:** obligatorio en producción. Vercel Cron envía `Authorization: Bearer <CRON_SECRET>`
  a `/api/cron/tasa`. Sin secreto el endpoint responde 503.
- **KV / Upstash:** sin ellas el rate limit cae a in-memory por instancia (fail-open).

Configurar con `npx vercel env add <NAME> production|preview|development` o desde el dashboard.

## 3. ISR y caching (qué queda cacheado y por qué)

En `astro.config.mjs`, `adapter: vercel({ isr: { expiration: 3600, exclude: [...] } })`.

| Ruta | Modo | Razón |
|---|---|---|
| `/` · `/menu` · `/nosotros` · `/contacto` | **Dinámica (fresh)** | Muestran datos editables del panel GM → cambios al instante |
| `/404` · `/design-system` | ISR (TTL 1h) | Contenido estático |
| `/pedido/*` · `/gm` · `/admin` · `/api/*` | Dinámica | Estado siempre fresco |

Verificación: `x-vercel-cache: MISS` en contenido (fresh) y `HIT` en `/design-system`.

### Cache headers (`vercel.json`)

| Recurso | Cache-Control |
|---|---|
| `/_astro/*` (hashed) | `public, max-age=31536000, immutable` |
| `/media/*` | `public, max-age=604800, stale-while-revalidate=86400` |
| `/favicon.svg`, `/robots.txt` | corto (1h/1d) |
| `/gm/*` | `no-store` + `noindex` |

### Imágenes

`imageService: true` → los `<img>` optimizados se sirven por `/_vercel/image` (Vercel se encarga de
formato/dimensiones/cache). `remotePatterns` habilita optimizar `**.supabase.co`.
Headers de seguridad (CSP, HSTS, etc.) también en `vercel.json`.

## 4. Dominios

- Actual: **https://cari-five.vercel.app**
- `astro.config.mjs` tiene `site: "https://carisaltyfood.com"` (canonical/OG/sitemap apuntan ahí).
  Conectar el dominio `carisaltyfood.com` en Vercel (Project → Settings → Domains) + DNS/CNAME
  queda pendiente. **Mientras no esté conectado, los canónicos apuntan a un dominio que aún no resuelve.**

## 5. Checklist de deploy

- [ ] `npm run build` local verde
- [ ] `npm run test:unit` y `npm run test:e2e` verdes
- [ ] Secrets de Vercel seteados (4 vars)
- [ ] `npx vercel --prod` o push a `main`
- [ ] Post-deploy: `npm run test:verify:prod` (6 prod + 10 botones)
- [ ] Chequear headers de cache en `/menu` (MISS) y `/design-system` (HIT)
