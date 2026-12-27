import { test, expect, type Page } from "@playwright/test";
import { completeGmMfa } from "./helpers/mfa";

/**
 * GM panel E2E — requires real Supabase test accounts.
 *
 * Configure in the environment (NOT committed):
 *   GM_TEST_EMAIL / GM_TEST_PASSWORD      GM account (required)
 *   GM_TEST_VIEWER_EMAIL / GM_TEST_VIEWER_PASSWORD   viewer account (optional, RLS deny)
 *
 * If GM_TEST_EMAIL/GM_TEST_PASSWORD are missing the suite is skipped, so CI
 * (which has no secrets) stays green. All data the tests create is cleaned up.
 */

const GM_EMAIL = process.env.GM_TEST_EMAIL;
const GM_PASSWORD = process.env.GM_TEST_PASSWORD;
const VIEWER_EMAIL = process.env.GM_TEST_VIEWER_EMAIL;
const VIEWER_PASSWORD = process.env.GM_TEST_VIEWER_PASSWORD;

const SKIP_REASON =
  "GM E2E skipped: set GM_TEST_EMAIL and GM_TEST_PASSWORD (Supabase GM test account) to run.";

test.skip(!(GM_EMAIL && GM_PASSWORD), SKIP_REASON);

test.describe("GM panel", () => {
  test("GM login reaches the panel", async ({ page }) => {
    await login(page, GM_EMAIL!, GM_PASSWORD!);
    await expect(page.getByRole("heading", { level: 1, name: "Menú" })).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole("navigation", { name: "Secciones" })).toBeVisible();
  });

  test("price CRUD: create → edit → verify → delete (self-cleaning)", async ({ page }) => {
    await login(page, GM_EMAIL!, GM_PASSWORD!);
    await expect(page.getByRole("heading", { level: 1, name: "Menú" })).toBeVisible({ timeout: 20000 });

    const id = `e2e-${Date.now().toString(36)}`;
    const title = `E2E Test ${Date.now()}`;

    await page.getByPlaceholder("Título").fill(title);
    await page.getByPlaceholder("ID (slug)").fill(id);
    await page.getByPlaceholder("Precio ($)").fill("7.5");
    await page.getByRole("button", { name: "Crear ítem" }).click();

    const card = page.locator("li").filter({ has: page.locator(`input[value="${title}"]`) });
    await expect(card).toHaveCount(1, { timeout: 15000 });
    await expect(card.locator("input[type=number]")).toHaveValue("7.50");

    // Waiting on the "Guardado" badge is not enough: it is already lit from creating
    // the item, so the reload below could outrun the price write. Wait for the write.
    const priceSaved = page.waitForResponse(
      (r) => r.url().includes("/api/gm/items") && r.request().method() === "PATCH" && r.ok(),
      { timeout: 15000 },
    );
    await card.locator("input[type=number]").fill("9.9");
    await card.locator("input[type=number]").press("Enter");
    await priceSaved;

    await page.reload();
    const persisted = page.locator("li").filter({ has: page.locator(`input[value="${title}"]`) });
    await expect(persisted).toHaveCount(1, { timeout: 15000 });
    await expect(persisted.locator("input[type=number]")).toHaveValue("9.90");

    await page.goto("/menu");
    await expect(page.getByText(title)).toBeVisible({ timeout: 15000 });

    await page.goto("/gm?tab=menu");
    await expect(page.getByRole("heading", { level: 1, name: "Menú" })).toBeVisible({ timeout: 20000 });
    const toDelete = page.locator("li").filter({ has: page.locator(`input[value="${title}"]`) });
    await expect(toDelete).toHaveCount(1, { timeout: 15000 });
    await toDelete.getByRole("button", { name: "Eliminar ítem" }).click();
    await page.getByRole("dialog", { name: "Eliminar ítem" }).getByRole("button", { name: "Eliminar" }).click();
    await expect(page.locator(`input[value="${title}"]`)).toHaveCount(0, { timeout: 15000 });

    await page.goto("/menu");
    await expect(page.getByText(title)).toHaveCount(0, { timeout: 15000 });
  });

  test("non-GM account is denied (RLS / Sin acceso)", async ({ page }) => {
    test.skip(!(VIEWER_EMAIL && VIEWER_PASSWORD), "set GM_TEST_VIEWER_EMAIL/PASSWORD to run.");
    await login(page, VIEWER_EMAIL!, VIEWER_PASSWORD!);
    await expect(page.getByRole("heading", { name: "Sin acceso" })).toBeVisible({ timeout: 20000 });
    await expect(page.getByText(/sin acceso al sistema/i)).toBeVisible();
    // The panel itself must never render behind the gate.
    await expect(page.getByRole("heading", { level: 1, name: "Menú" })).toHaveCount(0);
  });

  test("media upload shows in library and can be deleted", async ({ page }) => {
    await login(page, GM_EMAIL!, GM_PASSWORD!);
    await expect(page.getByRole("heading", { level: 1, name: "Menú" })).toBeVisible({ timeout: 20000 });

    const fileName = `e2e-${Date.now().toString(36)}.png`;
    await page.getByRole("button", { name: "Sitio" }).click();
    await page.getByRole("button", { name: /Imágenes/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Imágenes" })).toBeVisible({ timeout: 10000 });

    await page.getByPlaceholder("Qué se ve en la foto").fill(fileName);
    await page.setInputFiles('input[type="file"][accept*="image/*"]', {
      name: fileName,
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
        "base64",
      ),
    });

    const mediaCard = page.locator("article", { hasText: fileName }).first();
    await expect(mediaCard).toBeVisible({ timeout: 20000 });
    await mediaCard.getByRole("button", { name: "Eliminar archivo" }).click();
    await page.getByRole("dialog", { name: "Eliminar archivo" }).getByRole("button", { name: "Eliminar" }).click();
    await expect(page.getByText(fileName)).toHaveCount(0, { timeout: 20000 });
  });
});

async function login(page: Page, email: string, password: string) {
  await page.goto("/gm");
  await expect(page.getByRole("heading", { level: 1, name: "Entrar al panel" })).toBeVisible({ timeout: 20000 });
  await page.getByPlaceholder("tu@email.com").fill(email);
  await page.getByPlaceholder("••••••••").fill(password);
  const authRes = page.waitForResponse((r) => r.url().includes("/auth/v1/token"), { timeout: 15000 });
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  const res = await authRes;
  if (!res.ok()) {
    const body = await res.text().catch(() => "");
    throw new Error(`Supabase Auth sign-in falló (${res.status()}): ${body.slice(0, 200)}`);
  }
  if (email === GM_EMAIL) {
    await completeGmMfa(page);
    // El panel abre en Pedidos; estas pruebas trabajan sobre el catálogo.
    await page.goto("/gm?tab=menu");
  }
}
