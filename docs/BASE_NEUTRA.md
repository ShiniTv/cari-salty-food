# Base neutra

La base neutra es una copia autónoma del proyecto sin la marca, el contenido ni las fotos de Cari Salty Food. Sirve como punto de partida para otros negocios de comida.

Este repositorio mantiene a CARI como comportamiento predeterminado: el despliegue actual y las pruebas existentes no cambian. El exportador solo escribe en la carpeta de destino.

## Dónde están los datos

| Archivo | Contenido |
|---|---|
| `src/legado/cari/site.ts` | Identidad, contacto, horario y coordenadas. |
| `src/legado/cari/menu.ts` | Categorías, tipos de categoría y productos de respaldo. |
| `src/legado/cari/catalog.ts` | Reseñas, autores descartados, zonas de entrega y contenido predeterminado. |
| `src/legado/neutro/` | Las mismas exportaciones con valores neutros. |

`src/data/site.ts`, `src/data/menu.ts` y `src/lib/catalog.ts` siguen ofreciendo las mismas exportaciones. Las coordenadas heredadas viven en `SITE.geo`. Las fotos permanecen en `src/assets/media/` para no alterar sus rutas.

## Exportar

```bash
npm run base:neutra -- --destino ../base-pedidos
npm run base:neutra -- --destino ../pizza-norte --nombre pizza-norte --dominio https://pedidos.pizzanorte.com
```

| Opción | Descripción |
|---|---|
| `--destino` | Obligatoria. Carpeta nueva o vacía fuera de este repositorio. |
| `--nombre` | Identificador en `package.json`, `package-lock.json` y `supabase/config.toml`. Predeterminado: `base-pedidos`. |
| `--dominio` | Origen https para `site` en `astro.config.mjs` y `.env.example`. Sin él, Astro usa `https://example.com`. En ejecución, `PUBLIC_SITE_URL` sigue teniendo prioridad. |

La copia incluye los cambios sin confirmar y los archivos nuevos no ignorados que estén dentro de las rutas permitidas. Conviene exportar desde un árbol limpio y verificado.

## Qué se retira

- Historial de Git, archivos `.env` (se genera un `.env.example` depurado), `.vercel`, dependencias, builds, resultados de pruebas, respaldos y rutas que suelen contener secretos.
- `src/legado/cari/`, `src/assets/`, `public/media/`, `public/menu/` y `favicon.ico`. El manifiesto y `favicon.svg` son neutros.
- Las semillas de CARI de las migraciones, con la misma lógica de `scripts/lib/clean-install.mjs`. Se conservan los nombres de archivo y las transacciones. Las migraciones que quedan vacías contienen `select 1;`.
- Literales sueltos de CARI en nombres, prefijos de pedido, teléfonos, dominios, fotos, textos de las ramas heredadas y datos de prueba.
- `AGENTS.md`, `CLAUDE.md`, `DESIGN.md`, `PRODUCT.md`, las herramientas de agentes y la documentación específica de CARI o de su historia.
- Pruebas E2E y sus scripts de CI, verificaciones visuales de CARI, Lighthouse y la prueba de carga. También se quitan los comandos `test:coverage` (umbrales calibrados con la suite original) y `preview` (no funciona con el adaptador de Vercel).
- El exportador, sus reglas y su prueba.

La selección usa una lista de rutas permitidas: scripts, documentos y archivos raíz nuevos no se copian hasta agregarlos en `scripts/lib/base-neutra-reglas.mjs`.

## Qué conserva la copia

- El código de la aplicación, fijado en modo limpio en `src/lib/installation.ts`, `astro.config.mjs` y `scripts/clean-build.mjs`. No necesita `PUBLIC_CARI_INSTALLATION`.
- Instalador, respaldos, suscripciones, control de migraciones y pruebas de base de datos. Dos pruebas SQL crean su propia categoría dentro de la transacción de prueba.
- Documentación operativa y un `README.md` nuevo.
- Pruebas unitarias con datos ficticios y `src/lib/baseNeutraChecks.test.ts`.
- Un CI con verificación, build y pruebas de base de datos. Los flujos de respaldo y despliegue siguen desactivados hasta configurarlos.

### Identificadores internos

Se conservan por compatibilidad nombres técnicos que no se muestran a los clientes: `CariIcon`, clases CSS `cari-*`, eventos `cari:*`, claves de `localStorage`, variables `CARI_*`, `isCariSeed`, `cariScanSql`, la restricción `membresias_sincronizacion_cari`, la firma `CARIBK01` de los respaldos y los nombres históricos de las migraciones.

## Control de fugas

Antes de escribir, el exportador busca `CARI_DATA_PATTERN`, otros datos reconocibles (autores de reseñas, coordenadas, códigos `CARI-…`, menciones sueltas de «Cari») y formatos comunes de secretos. Si encuentra algo, cancela y no escribe archivos.

Excepciones deliberadas, limitadas a esos archivos:

| Excepción | Motivo |
|---|---|
| `'cari'` en `20261227000040_instalacion_limpia.sql` | Estado interno previo a la inicialización en `public.instalacion.modo`. El esquema y el instalador dependen de él. |
| `modo: "cari"` en `database.types.ts` e `InstalacionPanel.tsx` | Refleja ese mismo valor del esquema. |
| `cari` en `environmentGuard.mjs` | Variable local con el valor de `CARI_ENV`. |

## Mantenimiento

- Agregá datos del negocio original en `src/legado/cari/` y su equivalente en `src/legado/neutro/`.
- Si un contenido depende del negocio, usá `isCleanInstallation()`, `businessName()` o `mediaFallback()` y agregá una regla de neutralización si el literal es identificable.
- Si en el código aparece un ref de Supabase de CARI, registralo en `LEGACY_SUPABASE_REFS`. Hoy no hay ninguno versionado.
- `npm run test:unit` ejecuta `src/lib/baseNeutra.test.ts` y avisa si el exportador deja de funcionar.
