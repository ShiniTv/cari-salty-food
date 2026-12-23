import { CAJA_UNLOCK_HEADER } from "./cajaPinShared";

const STORAGE_KEY = "cari-caja-unlock";

export function readCajaUnlockToken(): string | null {
  try {
    return sessionStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function saveCajaUnlockToken(token: string): void {
  sessionStorage.setItem(STORAGE_KEY, token);
}

export function clearCajaUnlockToken(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // sessionStorage puede no estar disponible
  }
}

/** Authorization plus the short caja unlock, when this tab already unlocked. */
export function cajaAuthHeaders(token: string, json = false): Record<string, string> {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (json) headers["Content-Type"] = "application/json";
  const unlock = readCajaUnlockToken();
  if (unlock) headers[CAJA_UNLOCK_HEADER] = unlock;
  return headers;
}
