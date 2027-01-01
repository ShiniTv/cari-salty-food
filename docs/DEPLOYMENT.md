# Deploy — Cari Salty Food

Vercel + GitHub Actions. Deploy automático por push a `main`.

El control de publicación requiere activar una de las opciones de la sección **Publicación controlada por CI**. Mientras no se active, Vercel conserva el despliegue automático actual.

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

### Publicación controlada por CI

CI ejecuta tres trabajos:

- `verify`: tipos, lint, pruebas unitarias, build, E2E, auditoría y Lighthouse.
- `Database migrations and RLS`: compatibilidad de migraciones, migraciones en un Supabase temporal, pruebas de RLS y concurrencia, carga de datos ficticios y ensayo de restauración.
- `CI gate`: termina correctamente solo si los dos trabajos anteriores terminaron correctamente.

Vercel despliega de forma independiente al recibir un push. El repositorio no desactiva ese despliegue automáticamente, para evitar dejar el proyecto sin una vía de publicación. Elegir **una** de estas opciones:

#### Opción A: Vercel Deployment Checks

1. Integrar este cambio y comprobar que `CI gate` aparece en GitHub.
2. En Vercel → proyecto → Settings → Deployment Checks, agregar un GitHub Check para **CI gate**.
3. Crear un despliegue y verificar que Vercel espere a CI antes de asignar el dominio de producción.

#### Opción B: esperar a CI durante el build de Vercel

1. En Vercel → Production, definir `CARI_VERCEL_CI_GATE=true`.
2. Definir `CARI_GITHUB_REPOSITORY=ShiniTv/cari-salty-food`.
3. Si el repositorio es privado, definir `CARI_GITHUB_TOKEN` con permiso de lectura de Actions.
4. Activar las variables de sistema de Vercel para disponer de `VERCEL_GIT_COMMIT_SHA`.

Con esta opción, `scripts/deployment-gate.mjs` espera hasta 30 minutos a que CI apruebe el mismo commit. Si CI falla o no se puede comprobar, el build de producción falla. Un despliegue manual con `npx vercel --prod` que no incluya el commit también queda bloqueado.

#### Opción C: desplegar desde GitHub Actions

1. Crear en GitHub los secretos `VERCEL_TOKEN`, `VERCEL_ORG_ID` y `VERCEL_PROJECT_ID`, preferiblemente en el entorno `production`.
2. Crear la variable de repositorio `CARI_DEPLOY_MODE=github-actions`.
3. Verificar un despliegue de prueba del workflow `Deploy production`.
4. Solo después, desactivar el despliegue automático de producción de Vercel. Por ejemplo, agregar a `vercel.json`:

   ```json
   "git": { "deploymentEnabled": { "main": false } }
   ```

   Las demás ramas conservan sus vistas previas.
5. Para volver atrás, eliminar esa configuración o desactivar la opción equivalente en Vercel.

El workflow `.github/workflows/deploy-production.yml` publica únicamente commits de `main` cuyo CI terminó correctamente y omite commits si `main` ya avanzó.

#### Protección de ramas

En GitHub → Settings → Branches o Rulesets, exigir el check **CI gate** para integrar cambios en `main`.

Las migraciones de base de datos se aplican antes de publicar, siguiendo [MIGRACIONES.md](./MIGRACIONES.md). Ninguno de estos workflows aplica migraciones a producción.

## 2. Variables de entorno en Vercel

Production y Preview deben usar proyectos Supabase distintos. Ver [ENTORNOS.md](./ENTORNOS.md). Una vista previa sin esas variables compila con el catálogo local; si se configuran, tienen que ser del proyecto de pruebas.

Obligatorias en Production. En Preview y Development hacen falta para pedidos, login y datos de prueba:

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
- **KV / Upstash:** obligatorias en producción. Sin ellas, las solicitudes limitadas responden 503. En desarrollo y pruebas se usa memoria. Ver [SEGURIDAD.md](./SEGURIDAD.md).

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
- [ ] Respaldo de base de datos y Storage antes de migraciones ([RESPALDOS.md](./RESPALDOS.md))
- [ ] `CI gate` aprobado
- [ ] `npx vercel --prod` o push a `main`
- [ ] Post-deploy: `npm run test:verify:prod` (6 prod + 10 botones)
- [ ] Chequear headers de cache en `/menu` (MISS) y `/design-system` (HIT)
