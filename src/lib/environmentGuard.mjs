// Guardas compartidas por la aplicación, el build y los scripts.
// No incluir valores de claves en los mensajes de error.

/** @typedef {Record<string, string | boolean | undefined>} Env */

/** @param {unknown} value */
function str(value) {
  return typeof value === "string" ? value.trim() : "";
}

/** @param {string} host */
function isLoopback(host) {
  const h = host.toLowerCase();
  return h === "localhost" || h === "127.0.0.1" || h === "[::1]" || h === "::1";
}

/**
 * Identifica un proyecto Supabase a partir de su ref o de una URL.
 * @param {string} input
 */
export function supabaseProjectId(input) {
  const value = str(input);
  if (!value) throw new Error("Identificador de Supabase vacío.");

  if (/^[a-z0-9]{20}$/i.test(value)) return value.toLowerCase();

  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("URL o identificador de Supabase inválido.");
  }

  const protocol = url.protocol.toLowerCase();
  if (!["http:", "https:", "postgres:", "postgresql:"].includes(protocol)) {
    throw new Error("Protocolo de Supabase no admitido.");
  }

  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (protocol === "http:" || protocol === "https:") {
    if (url.username || url.password) {
      throw new Error("La URL de Supabase no debe contener credenciales.");
    }
  }

  if (isLoopback(host)) {
    const port = url.port || (protocol === "https:" ? "443" : protocol === "http:" ? "80" : "5432");
    return `local:${port}`;
  }

  const hosted = host.match(/^(?:db\.)?([a-z0-9]+)\.(?:storage\.)?supabase\.(?:co|in)$/);
  if (hosted) return hosted[1];

  if ((protocol === "postgres:" || protocol === "postgresql:") && host.endsWith(".pooler.supabase.com")) {
    const user = decodeURIComponent(url.username);
    const match = user.match(/^[a-z_]+\.([a-z0-9]+)$/i);
    if (match) return match[1].toLowerCase();
    throw new Error("No se pudo identificar el proyecto en la conexión del pooler.");
  }

  return url.port ? `${host}:${url.port}` : host;
}

/**
 * @param {unknown} value
 * @returns {string[]}
 */
export function projectList(value) {
  return str(value)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => supabaseProjectId(s));
}

/**
 * Extrae el proyecto de una clave JWT legacy de Supabase.
 * Las claves nuevas (sb_publishable_/sb_secret_) no contienen esta información.
 * @param {unknown} key
 */
export function keyProjectId(key) {
  const value = str(key);
  const parts = value.split(".");
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded));
    return typeof payload?.ref === "string" && payload.ref ? payload.ref.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** @param {Env} env */
export function isProductionDeployment(env) {
  return (
    str(env.VERCEL_ENV) === "production" ||
    str(env.VERCEL_TARGET_ENV) === "production" ||
    str(env.CARI_ENV) === "production"
  );
}

/** @param {Env} env */
export function requiresIsolation(env) {
  const vercel = str(env.VERCEL_ENV);
  const target = str(env.VERCEL_TARGET_ENV);
  const cari = str(env.CARI_ENV);
  if (vercel && vercel !== "production") return true;
  if (target && target !== "production") return true;
  if (cari && cari !== "production") return true;
  return false;
}

/**
 * Valida la configuración de la aplicación.
 * Producción conserva su comportamiento actual y no requiere variables nuevas.
 * @param {Env} env
 * @param {{ requireConfigured?: boolean }} [options]
 */
export function assertSupabaseEnvironment(env, options = {}) {
  const cari = str(env.CARI_ENV);
  if (cari && !["local", "test", "preview", "production"].includes(cari)) {
    throw new Error("CARI_ENV inválido. Usá local, test, preview o production.");
  }

  if (!requiresIsolation(env)) return;

  const urls = [str(env.PUBLIC_SUPABASE_URL), str(env.SUPABASE_URL)].filter(Boolean);
  const vercelNonProd =
    (str(env.VERCEL_ENV) !== "" && str(env.VERCEL_ENV) !== "production") ||
    (str(env.VERCEL_TARGET_ENV) !== "" && str(env.VERCEL_TARGET_ENV) !== "production");

  if (urls.length === 0) {
    if (options.requireConfigured && (vercelNonProd || cari === "preview")) {
      throw new Error("La vista previa necesita un proyecto Supabase de pruebas. Ver docs/ENTORNOS.md.");
    }
    return;
  }

  const production = projectList(env.CARI_PRODUCTION_SUPABASE_REFS);
  const tests = projectList(env.CARI_TEST_SUPABASE_REFS);
  const ids = urls.map((u) => supabaseProjectId(u));

  for (const id of ids) {
    if (production.includes(id)) {
      throw new Error("Entorno bloqueado: un despliegue que no es de producción intenta usar Supabase de producción.");
    }
  }

  for (const key of [env.PUBLIC_SUPABASE_ANON_KEY, env.SUPABASE_SERVICE_ROLE_KEY]) {
    const ref = keyProjectId(key);
    if (!ref) continue;
    if (production.includes(ref)) {
      throw new Error("Entorno bloqueado: se detectó una clave de Supabase de producción fuera de producción.");
    }
    if (!ids.includes(ref)) {
      throw new Error("Entorno bloqueado: una clave de Supabase pertenece a otro proyecto.");
    }
  }

  if (new Set(ids).size > 1) {
    throw new Error("Entorno bloqueado: PUBLIC_SUPABASE_URL y SUPABASE_URL apuntan a proyectos distintos.");
  }

  for (const id of ids) {
    if (id.startsWith("local:") && !vercelNonProd) continue;
    if (production.length === 0 || tests.length === 0) {
      throw new Error(
        "Entorno bloqueado: configurá CARI_PRODUCTION_SUPABASE_REFS y CARI_TEST_SUPABASE_REFS. Ver docs/ENTORNOS.md.",
      );
    }
    if (!tests.includes(id)) {
      throw new Error("Entorno bloqueado: el proyecto Supabase no está en la lista de proyectos de prueba.");
    }
  }

  if (production.some((id) => tests.includes(id))) {
    throw new Error("Entorno bloqueado: las listas de producción y pruebas se superponen.");
  }
}

/**
 * Autoriza operaciones destructivas o de carga de datos ficticios.
 * @param {Env} env
 * @param {string | undefined} url
 * @param {string | undefined} key
 */
export function assertTestDataTarget(env, url, key) {
  const cari = str(env.CARI_ENV);
  if (cari !== "local" && cari !== "test") {
    throw new Error("Operación bloqueada: definí CARI_ENV=local o CARI_ENV=test explícitamente.");
  }
  if (
    str(env.VERCEL_ENV) === "production" ||
    str(env.VERCEL_TARGET_ENV) === "production"
  ) {
    throw new Error("Operación bloqueada en producción.");
  }
  if (!url) throw new Error("Falta la URL de Supabase.");

  const id = supabaseProjectId(url);
  const production = projectList(env.CARI_PRODUCTION_SUPABASE_REFS);
  const tests = projectList(env.CARI_TEST_SUPABASE_REFS);

  for (const other of [env.PUBLIC_SUPABASE_URL, env.SUPABASE_URL]) {
    if (str(other) && supabaseProjectId(str(other)) !== id) {
      throw new Error("Operación bloqueada: las URL de Supabase configuradas no coinciden.");
    }
  }

  const keyRef = keyProjectId(key);
  if (production.includes(id) || (keyRef && production.includes(keyRef))) {
    throw new Error("Operación bloqueada: el destino es Supabase de producción.");
  }
  if (keyRef && keyRef !== id) {
    throw new Error("Operación bloqueada: la clave de Supabase pertenece a otro proyecto.");
  }

  if (cari === "local") {
    if (!id.startsWith("local:")) {
      throw new Error("Operación bloqueada: CARI_ENV=local solo permite Supabase en localhost.");
    }
    return id;
  }

  if (production.length === 0) {
    throw new Error("Operación bloqueada: CARI_ENV=test requiere CARI_PRODUCTION_SUPABASE_REFS.");
  }
  if (production.some((p) => tests.includes(p))) {
    throw new Error("Operación bloqueada: las listas de producción y pruebas se superponen.");
  }
  if (!tests.includes(id)) {
    throw new Error("Operación bloqueada: el destino no está en CARI_TEST_SUPABASE_REFS.");
  }
  return id;
}
