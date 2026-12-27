# Instalación limpia de un negocio

Cada cliente piloto tiene un proyecto Vercel y un proyecto Supabase dedicados. El negocio original conserva su comportamiento cuando no se define otra configuración.

## Configuración

| Variable | Uso |
|---|---|
| `PUBLIC_CARI_INSTALLATION=clean` | Activa los valores neutros y el bloqueo de publicación en el despliegue del cliente nuevo. Definirla antes del build. |
| `PUBLIC_SITE_URL` | Origen HTTPS público del cliente. |
| `INSTALL_DATABASE_URL` | Conexión PostgreSQL del propietario de la base. Solo se usa en la terminal del instalador; no guardarla en el repositorio. |
| `INSTALL_ALLOW_REMOTE=1` | Permite explícitamente que el instalador modifique una base remota. |

La tabla `public.instalacion` también identifica el modo. El servidor usa ese dato aunque falte la variable, pero la variable es necesaria para quitar durante el build los archivos estáticos del negocio original.

## Instalar

1. Crear un proyecto Supabase vacío para el cliente. Instalar las herramientas de PostgreSQL en la máquina que ejecuta el instalador.
2. Definir `INSTALL_DATABASE_URL` en la terminal. En PowerShell:
   ```powershell
   $env:INSTALL_DATABASE_URL = "<conexión del proyecto nuevo>"
   ```
3. Revisar el plan. Sin `--yes` no se modifica nada:
   ```powershell
   npm run install:business -- --nombre "Pizza Norte" --slug pizza-norte --prefijo PIZZ --dominio https://pedidos.pizzanorte.com
   ```
4. Ejecutar con el destino que mostró el paso anterior:
   ```powershell
   $env:INSTALL_ALLOW_REMOTE = "1"
   npm run install:business -- --nombre "Pizza Norte" --slug pizza-norte --prefijo PIZZ --dominio https://pedidos.pizzanorte.com --yes --confirm <destino>
   ```
5. Crear el usuario del dueño en **Supabase → Authentication → Users** y repetir el comando agregando `--owner-email dueno@ejemplo.com`.
6. Desplegar en un proyecto Vercel dedicado siguiendo [ONBOARDING_CLIENTE.md](./ONBOARDING_CLIENTE.md).
7. El dueño entra a `/gm?tab=instalacion`, configura pagos, WhatsApp, horarios y entrega, importa el catálogo, prueba el circuito y publica.

El instalador genera una copia de las migraciones sin las semillas de CARI y la ejecuta en una sola transacción. Los archivos históricos de `supabase/migrations/` no cambian. Rechaza cualquier base que ya tenga tablas, por lo que no puede instalarse sobre CARI ni sobre otro cliente existente. Repetir la instalación del mismo negocio conserva sus datos.

`--output <archivo>` guarda el SQL fuera del repositorio para revisarlo. `--export-seeds <archivo>` exporta por separado las semillas históricas de CARI.

## Versiones y actualizaciones

`public.instalacion` guarda la versión de la aplicación, el commit, la última migración y el dominio. `public.instalacion_versiones` conserva el historial.

```powershell
npm run install:business -- --status
npm run install:business -- --upgrade --slug pizza-norte
npm run install:business -- --upgrade --slug pizza-norte --yes --confirm <destino>
```

Antes de actualizar, crear un respaldo según [RESPALDOS.md](./RESPALDOS.md). Después de desplegar la aplicación, el dueño puede registrar la versión en ejecución desde **GM → Instalación**.

## Control de cuentas y dominios

| Recurso | Control predeterminado | Alternativa |
|---|---|---|
| Dominio y DNS | El cliente registra y paga el dominio a su nombre. | El proveedor puede administrar el DNS con acceso delegado y revocable. |
| Supabase | El cliente es propietario (`--control cliente`). El proveedor recibe acceso de colaborador. | `--control proveedor`: el proveedor aloja el proyecto y entrega acceso al cliente. |
| Vercel | El cliente es propietario. El proveedor recibe acceso de colaborador. | Con `--control proveedor`, el proveedor administra el despliegue. |
| Datos del negocio y de sus clientes | El cliente. | — |
| Código de la plataforma | El proveedor. | Confirmar las condiciones en el contrato. |

El dueño controla las cuentas de su personal desde **GM → Equipo**. Cada cuenta de administrador usa MFA. Al terminar el servicio, el cliente conserva su dominio, recibe la exportación de sus datos y el proveedor retira sus accesos. Si las cuentas estaban a nombre del proveedor, se transfieren al cliente o se eliminan después de la entrega acordada.

## Importar el catálogo

En **GM → Instalación → Importar catálogo**, descargar la plantilla CSV. Columnas obligatorias: `titulo`, `categoria`, `precio` (USD). Opcionales: `descripcion`, `imagen_url` (https), `stock`, `disponible`, `destacado`, `nuevo`, `orden`.

Ejemplo:

```csv
titulo,categoria,precio,descripcion,imagen_url,stock,disponible,destacado,nuevo,orden
Pizza margarita,Pizzas,8.50,Tomate y mozzarella,,20,si,no,no,1
```

Se aceptan archivos separados por comas o por punto y coma, con hasta 500 productos. La importación es transaccional: si una fila es inválida, no se importa ninguna. Cada producto recibe un identificador nuevo; una columna `id` se ignora.

## Publicación y datos de prueba

Antes de publicar, los visitantes ven una página de preparación y el servidor rechaza la creación de pedidos. El administrador con MFA puede abrir la vista previa. Los pedidos de esa vista previa se marcan como prueba, igual que los turnos de caja abiertos antes de publicar.

**GM → Instalación → Datos de prueba** permite crear pedidos marcados y borrar solo los registros seleccionados que estén marcados como prueba. Se devuelve el inventario y se eliminan los pagos y comprobantes asociados. El restablecimiento general `npm run data:reset-demo` sigue limitado a entornos locales y de prueba autorizados.

## Pruebas automáticas

`npm run test:clean-install` crea una base temporal en el servidor local indicado por `TEST_DATABASE_URL`, instala y actualiza un negocio, y comprueba el circuito de pedido, cocina, cobro, cierre de caja, publicación y limpieza selectiva. Al terminar elimina solo esa base temporal.
