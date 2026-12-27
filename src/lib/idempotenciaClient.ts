const PREFIX = "cari-idem-v1:";
const memory = new Map<string, string>();

function nuevaClave(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function huella(url: string, method: string, body: string): Promise<string> {
  const text = `${method}:${url}:${body}`;
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return PREFIX + Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  }
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return PREFIX + (h >>> 0).toString(16) + ":" + text.length;
}

function leer(id: string): string | null {
  try {
    return sessionStorage.getItem(id) ?? memory.get(id) ?? null;
  } catch {
    return memory.get(id) ?? null;
  }
}

function guardar(id: string, key: string) {
  memory.set(id, key);
  try {
    sessionStorage.setItem(id, key);
  } catch {
    // La memoria conserva la clave si el almacenamiento no está disponible.
  }
}

function borrar(id: string) {
  memory.delete(id);
  try {
    sessionStorage.removeItem(id);
  } catch {
    // Sin almacenamiento persistente.
  }
}

const DURABLE_PREFIX = "cari-idem-durable-v1:";
const DURABLE_MS = 7 * 24 * 60 * 60 * 1000;

export function crearClaveIdempotencia(): string {
  return nuevaClave();
}

function leerDurable(id: string): string | null {
  try {
    const raw = localStorage.getItem(DURABLE_PREFIX + id);
    if (!raw) return null;
    const value = JSON.parse(raw) as { key?: unknown; at?: unknown };
    if (typeof value.key === "string" && typeof value.at === "number" && Date.now() - value.at < DURABLE_MS) {
      return value.key;
    }
    localStorage.removeItem(DURABLE_PREFIX + id);
  } catch {
    // Se conserva el mecanismo habitual si localStorage no está disponible.
  }
  return null;
}

export interface OpcionesIdempotencia {
  /** Conserva la clave aunque se cierre el navegador. */
  persistente?: boolean;
  /** Clave guardada previamente junto con un borrador. */
  clave?: string;
}

/** Conserva la misma clave hasta recibir una respuesta definitiva del servidor. */
export async function fetchIdempotente(
  url: string,
  init: RequestInit,
  opciones: OpcionesIdempotencia = {},
): Promise<Response> {
  const method = (init.method ?? "POST").toUpperCase();
  const body = typeof init.body === "string" ? init.body : "";
  const id = await huella(url, method, body);
  const persistente = Boolean(opciones.persistente || opciones.clave);
  const key = opciones.clave ?? (persistente ? leerDurable(id) : null) ?? leer(id) ?? nuevaClave();
  guardar(id, key);
  if (persistente) {
    try {
      localStorage.setItem(DURABLE_PREFIX + id, JSON.stringify({ key, at: Date.now() }));
    } catch {
      // El borrador o sessionStorage conservan la clave.
    }
  }

  const headers = new Headers(init.headers);
  headers.set("Idempotency-Key", key);
  const response = await fetch(url, { ...init, headers });

  let definitiva = response.status < 500 && response.status !== 408 && response.status !== 429;
  if (persistente && definitiva) {
    // Una respuesta intermedia no permite saber si el servidor guardó la operación.
    if (response.ok) {
      const body = await response.clone().json().catch(() => null) as { ok?: unknown } | null;
      if (!body || body.ok !== true) definitiva = false;
    } else if (response.status === 401 || response.status === 403 || response.status === 423) {
      definitiva = false;
    }
  }

  // Un error 5xx puede ocurrir después de guardar; el reintento debe usar la misma clave.
  if (definitiva) {
    borrar(id);
    if (persistente) {
      try {
        localStorage.removeItem(DURABLE_PREFIX + id);
      } catch {
        // Sin almacenamiento persistente.
      }
    }
  }
  return response;
}
