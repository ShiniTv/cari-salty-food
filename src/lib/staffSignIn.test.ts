import { describe, expect, it } from "vitest";
import { STAFF_AUTH_GENERIC, STAFF_AUTH_LOCKED, STAFF_FAIL_LIMIT, STAFF_LOCK_MS, nextStaffFailState, normalizeStaffEmail, staffAuthMessage } from "./staffSignIn";

describe("normalizeStaffEmail", () => {
  it("trims and lowercases", () => {
    expect(normalizeStaffEmail("  Alex@Cari.COM ")).toBe("alex@cari.com");
  });
});

describe("staffAuthMessage", () => {
  it("never forwards the provider text", () => {
    expect(staffAuthMessage({ message: "Invalid login credentials" })).toBe(STAFF_AUTH_GENERIC);
    expect(staffAuthMessage({ message: "Email not confirmed" })).toBe(STAFF_AUTH_GENERIC);
    expect(staffAuthMessage({ message: "User not found" })).toBe(STAFF_AUTH_GENERIC);
  });

  it("names rate limits and network without leaking accounts", () => {
    expect(staffAuthMessage({ message: "Too many requests", status: 429 })).toBe(STAFF_AUTH_LOCKED);
    expect(staffAuthMessage({ message: "Failed to fetch" })).toMatch(/conexión/i);
    expect(staffAuthMessage({ message: "Invalid login credentials" })).not.toMatch(/conexión/i);
  });
});

describe("nextStaffFailState", () => {
  it("locks on the fifth failure and resets the counter", () => {
    const now = 1_000_000;
    let fails = 0;
    let lockedUntil = 0;
    for (let i = 1; i <= STAFF_FAIL_LIMIT; i++) {
      const next = nextStaffFailState(fails, now);
      fails = next.fails;
      if (next.lockedUntil) lockedUntil = next.lockedUntil;
      if (i < STAFF_FAIL_LIMIT) {
        expect(fails).toBe(i);
        expect(lockedUntil).toBe(0);
      }
    }
    expect(fails).toBe(0);
    expect(lockedUntil).toBe(now + STAFF_LOCK_MS);
  });

  it("starts a new streak after a lock", () => {
    const afterLock = nextStaffFailState(0, 50);
    expect(afterLock).toEqual({ fails: 1, lockedUntil: 0 });
  });
});
