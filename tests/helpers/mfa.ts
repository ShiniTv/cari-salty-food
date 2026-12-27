import { createHmac } from "node:crypto";
import { expect, type Page } from "@playwright/test";

export function generateTotp(secret: string, now = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = secret.toUpperCase().replace(/[\s=-]/g, "");
  let bits = "";
  for (const char of clean) {
    const value = alphabet.indexOf(char);
    if (value < 0) throw new Error("GM_TEST_TOTP_SECRET debe estar codificado en base32");
    bits += value.toString(2).padStart(5, "0");
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 30_000)));
  const hmac = createHmac("sha1", Buffer.from(bytes)).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, "0");
}

/** Completes the real MFA challenge for the GM test account. */
export async function completeGmMfa(page: Page): Promise<void> {
  const secret = process.env.GM_TEST_TOTP_SECRET;
  if (!secret) {
    throw new Error("Definí GM_TEST_TOTP_SECRET con el secreto TOTP de la cuenta GM de pruebas. Ver docs/SEGURIDAD.md.");
  }
  const heading = page.getByRole("heading", { level: 1, name: "Verificación en dos pasos" });
  await expect(heading).toBeVisible({ timeout: 20000 });
  const input = page.getByLabel("Código de verificación");
  await expect(
    input,
    "La cuenta GM de pruebas debe tener un autenticador TOTP registrado previamente.",
  ).toBeVisible({ timeout: 20000 });

  for (let attempt = 0; attempt < 2; attempt++) {
    await input.fill(generateTotp(secret));
    const verification = page.waitForResponse(
      (r) => r.url().includes("/auth/v1/factors/") && r.url().includes("/verify"),
      { timeout: 15000 },
    );
    await page.getByRole("button", { name: "Verificar", exact: true }).click();
    const response = await verification;
    if (response.ok()) {
      await expect(heading).toBeHidden({ timeout: 20000 });
      return;
    }
    if (attempt === 0) {
      // Wait for a fresh code if the previous one was rejected.
      await page.waitForTimeout(30_000 - (Date.now() % 30_000) + 250);
    }
  }
  throw new Error("No se pudo completar la verificación MFA de la cuenta GM de pruebas.");
}
