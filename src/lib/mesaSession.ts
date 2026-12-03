/** Client-side table context set when scanning a mesa QR (`/m/<token>`). */

export type MesaSession = {
  token: string;
  mesaId: string;
  label: string;
  numero: number;
};

const STORAGE_KEY = "cari-mesa-v1";
const listeners = new Set<() => void>();
let cached: MesaSession | null | undefined;
let bound = false;

function read(): MesaSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MesaSession>;
    if (
      typeof parsed.token !== "string" ||
      typeof parsed.mesaId !== "string" ||
      typeof parsed.label !== "string" ||
      typeof parsed.numero !== "number"
    ) {
      return null;
    }
    return {
      token: parsed.token,
      mesaId: parsed.mesaId,
      label: parsed.label,
      numero: parsed.numero,
    };
  } catch {
    return null;
  }
}

function ensureBound() {
  if (typeof window === "undefined" || bound) return;
  bound = true;
  window.addEventListener("storage", (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) {
      cached = undefined;
      listeners.forEach((l) => l());
    }
  });
}

function emit() {
  listeners.forEach((l) => l());
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent("cari:mesa-updated", {
      detail: cached === undefined ? read() : cached,
    }),
  );
}

export const mesaSessionStore = {
  subscribe(listener: () => void) {
    ensureBound();
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getSnapshot(): MesaSession | null {
    ensureBound();
    if (cached === undefined) cached = read();
    return cached;
  },
  getServerSnapshot(): MesaSession | null {
    return null;
  },
  set(session: MesaSession) {
    ensureBound();
    cached = session;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    } catch {
      /* ignore */
    }
    emit();
  },
  clear() {
    ensureBound();
    cached = null;
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    emit();
  },
};
