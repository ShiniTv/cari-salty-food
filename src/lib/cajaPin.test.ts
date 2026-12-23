import { describe, expect, it } from "vitest";
import {
  hashPin,
  hashUnlockToken,
  isPinLocked,
  newUnlockToken,
  nextPinFailure,
  normalizePin,
  pinRoleAllowed,
  unlockExpired,
  unlockMatches,
  verifyPin,
} from "./cajaPin";

describe("PIN de caja", () => {
  it("acepta solo 4 a 6 dígitos", () => {
    expect(normalizePin("1234")).toBe("1234");
    expect(normalizePin("123456")).toBe("123456");
    expect(normalizePin("123")).toBeNull();
    expect(normalizePin("12ab")).toBeNull();
    expect(normalizePin(" 4321 ")).toBe("4321");
  });

  it("guarda el PIN hasheado y lo verifica sin devolver el valor", () => {
    const stored = hashPin("2468");
    expect(stored.startsWith("scrypt$")).toBe(true);
    expect(stored).not.toContain("2468");
    expect(verifyPin("2468", stored)).toBe(true);
    expect(verifyPin("0000", stored)).toBe(false);
  });

  it("bloquea al quinto fallo y solo aplica a caja", () => {
    const now = Date.parse("2026-12-23T16:00:00.000Z");
    expect(nextPinFailure(3, now)).toEqual({ intentos: 4, bloqueado_hasta: null });
    const locked = nextPinFailure(4, now);
    expect(locked.intentos).toBe(5);
    expect(isPinLocked(locked.bloqueado_hasta, now)).toBe(true);
    expect(isPinLocked(locked.bloqueado_hasta, now + 5 * 60 * 1000)).toBe(false);
    expect(pinRoleAllowed("recepcion")).toBe(true);
    expect(pinRoleAllowed("gm")).toBe(true);
    expect(pinRoleAllowed("cocina")).toBe(false);
  });

  it("el desbloqueo vence y el token no se guarda en claro", () => {
    const token = newUnlockToken();
    const stored = hashUnlockToken(token);
    expect(stored).not.toBe(token);
    expect(unlockMatches(token, stored)).toBe(true);
    expect(unlockMatches("otro", stored)).toBe(false);
    const now = Date.now();
    expect(unlockExpired(new Date(now + 1000).toISOString(), now)).toBe(false);
    expect(unlockExpired(new Date(now - 1).toISOString(), now)).toBe(true);
  });
});
