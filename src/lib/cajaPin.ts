import { randomBytes, scryptSync, timingSafeEqual, createHash } from "node:crypto";

import { CAJA_UNLOCK_HEADER, PIN_IDLE_MS } from "./cajaPinShared";

export { CAJA_UNLOCK_HEADER, PIN_IDLE_MS };
export const PIN_MAX_ATTEMPTS = 5;
export const PIN_LOCK_MS = 5 * 60 * 1000;

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 32;

export function normalizePin(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const pin = value.trim();
  return /^\d{4,6}$/.test(pin) ? pin : null;
}

export function hashPin(pin: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(pin, salt, KEY_LEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export function verifyPin(pin: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
  let salt: Buffer;
  let expected: Buffer;
  try {
    salt = Buffer.from(parts[4], "base64");
    expected = Buffer.from(parts[5], "base64");
  } catch {
    return false;
  }
  if (salt.length === 0 || expected.length === 0) return false;
  const actual = scryptSync(pin, salt, expected.length, { N: n, r, p });
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export function newUnlockToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashUnlockToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function unlockMatches(token: string, storedHash: string): boolean {
  const actual = Buffer.from(hashUnlockToken(token), "hex");
  let expected: Buffer;
  try {
    expected = Buffer.from(storedHash, "hex");
  } catch {
    return false;
  }
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export function pinRoleAllowed(role: string): boolean {
  return role === "gm" || role === "recepcion";
}

export function isPinLocked(bloqueadoHasta: string | null | undefined, nowMs: number): boolean {
  if (!bloqueadoHasta) return false;
  const until = Date.parse(bloqueadoHasta);
  return Number.isFinite(until) && until > nowMs;
}

export function unlockExpired(expiresAt: string, nowMs: number): boolean {
  const until = Date.parse(expiresAt);
  return !Number.isFinite(until) || until <= nowMs;
}

export function nextUnlockExpiry(nowMs: number): string {
  return new Date(nowMs + PIN_IDLE_MS).toISOString();
}

/** After a failed attempt: lock for 5 minutes once the fifth miss lands. */
export function nextPinFailure(intentos: number, nowMs: number): { intentos: number; bloqueado_hasta: string | null } {
  const next = intentos + 1;
  if (next >= PIN_MAX_ATTEMPTS) {
    return { intentos: next, bloqueado_hasta: new Date(nowMs + PIN_LOCK_MS).toISOString() };
  }
  return { intentos: next, bloqueado_hasta: null };
}
