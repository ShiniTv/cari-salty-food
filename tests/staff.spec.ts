import { test, expect, type Page } from "@playwright/test";
import { completeGmMfa } from "./helpers/mfa";

/**
 * Staff circuit E2E — the walk a dine-in order actually takes:
 * counter (/pos) → kitchen (/cocina) → paid at the end (Cuentas abiertas).
 *
 * Uses the GM account, which reaches all three staff screens, so no extra
 * credentials are needed beyond the ones the GM suite already requires:
 *   GM_TEST_EMAIL / GM_TEST_PASSWORD
 *
 * This writes a REAL order to the database. Cleanup deletes it via
 * `DELETE /api/pos/pedidos` (gm/recepcion only) so the run does not leave
 * a cancelled stub in the table. It is tagged as `E2E` so it is recognizable
 * if delete fails.
 */

const EMAIL = process.env.GM_TEST_EMAIL;
const PASSWORD = process.env.GM_TEST_PASSWORD;

test.skip(
  !(EMAIL && PASSWORD),
  "Staff E2E skipped: set GM_TEST_EMAIL and GM_TEST_PASSWORD (Supabase GM test account) to run.",
);

test.describe("Staff circuit", () => {
  test("a dine-in order goes from the counter to the kitchen and gets paid at the end", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const marker = `E2E ${Date.now()}`;
    let codigo = "";

    try {
      /* ---------------- 1. Counter: take the order ---------------- */
      await staffLogin(page, "/pos");
      await expect(page.getByRole("heading", { level: 1, name: "Nuevo pedido" })).toBeVisible({
        timeout: 20000,
      });

      const productos = page.getByRole("region", { name: "Productos" });
      // Skip category chips ("Categoría: …"); product tiles always include a $ price.
      const firstProduct = productos.getByRole("button", { name: /(\$\s*\d|\d\s*\$)/ }).first();
      await expect(firstProduct).toBeVisible({ timeout: 20000 });
      const rawName = ((await firstProduct.getAttribute("aria-label")) ?? (await firstProduct.innerText())).trim();
      const producto = rawName.replace(/\s*(?:\$\s*[\d.,]+|[\d.,]+\s*\$)\s*$/, "").trim();
      expect(producto).not.toBe("");

      await firstProduct.click();

      const ticket = page.getByRole("complementary", { name: "Ticket" });
      await expect(ticket.getByRole("button", { name: /Agregar uno de/ })).toBeVisible();

      await ticket.getByRole("button", { name: "En local", exact: true }).click();
      const mesaSelect = ticket.locator('select[aria-label="Mesa"]');
      const mesaButton = ticket.getByRole("button", { name: "Mesa", exact: true });
      let expectedMesa = "Mesa E2E";
      if (await mesaButton.isVisible().catch(() => false)) {
        await mesaButton.click();
        await page.getByRole("listbox", { name: "Mesa" }).getByRole("option").nth(1).click();
        expectedMesa = "Mesa ";
      } else if (await mesaSelect.isVisible().catch(() => false)) {
        const firstOpt = await mesaSelect.locator("option").nth(1).getAttribute("value");
        if (firstOpt) {
          await mesaSelect.selectOption(firstOpt);
          expectedMesa = "Mesa ";
        }
      } else {
        await ticket.getByPlaceholder("Mesa (opcional)").fill("E2E");
      }
      await ticket.getByPlaceholder("Nombre (opcional)").fill(marker);

      // The response is the source of truth for the code: the on-screen flash
      // clears itself after a few seconds.
      const created = page.waitForResponse(
        (r) => r.url().includes("/api/pos/pedidos") && r.request().method() === "POST",
        { timeout: 20000 },
      );
      await ticket.getByRole("button", { name: "Enviar a cocina" }).click();
      const res = await created;
      const body = await res.json();

      // Creating an order needs the service role key, which CI does not export.
      // Without it there is nothing to test, so skip rather than fail.
      test.skip(
        res.status() === 503,
        "Sin SUPABASE_SERVICE_ROLE_KEY en el entorno: el server no puede crear pedidos.",
      );

      expect(body.ok, `POST /api/pos/pedidos falló: ${body.error ?? "sin detalle"}`).toBe(true);
      codigo = body.codigo;
      expect(codigo).toMatch(/^CARI-[A-Z0-9]{6}$/);

      /* ---------------- 2. Kitchen: cook it ---------------- */
      // A dine-in order is sent straight to the line, so it lands already cooking
      // rather than waiting in the queue.
      await page.goto("/cocina");
      await expect(page.getByRole("heading", { level: 1, name: /Cocina en vivo/ })).toBeVisible({
        timeout: 20000,
      });

      const preparando = page.getByRole("region", { name: "Preparando" });
      const orden = preparando.locator("article").filter({ hasText: codigo });
      await expect(orden).toHaveCount(1, { timeout: 20000 });
      // The items survived the trip through the API, not just the code.
      await expect(orden).toContainText(producto);
      await expect(orden).toContainText(expectedMesa);

      await page.getByRole("button", { name: `Listo ${codigo}` }).click();

      const listos = page.getByRole("region", { name: "Listos" });
      await expect(listos.locator("article").filter({ hasText: codigo })).toHaveCount(1, {
        timeout: 20000,
      });
      await expect(preparando.locator("article").filter({ hasText: codigo })).toHaveCount(0);

      /* ---------------- 3. Counter: settle the bill ---------------- */
      await page.goto("/pos");
      await expect(page.getByRole("heading", { level: 1, name: "Nuevo pedido" })).toBeVisible({
        timeout: 20000,
      });
      await page.getByRole("button", { name: /^Cuentas abiertas|^Cuentas/ }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Cuentas abiertas" })).toBeVisible({
        timeout: 10000,
      });

      await page.getByRole("button", { name: `Cobrar ${codigo}`, exact: true }).click();
      await page.getByRole("button", { name: `Cobrar ${codigo} con Efectivo en dólares` }).click();

      // Once paid it stops being an open tab, so it leaves the list.
      await expect(page.getByRole("button", { name: `Cobrar ${codigo}`, exact: true })).toHaveCount(0, {
        timeout: 20000,
      });
    } finally {
      if (codigo) await deleteOrder(page, codigo);
    }
  });
});

async function staffLogin(page: Page, route: "/pos" | "/cocina") {
  await page.goto(route);
  // Exact: the GM login heading is "Entrar al panel" and would match a substring.
  await expect(page.getByRole("heading", { level: 1, name: "Entrar", exact: true })).toBeVisible({
    timeout: 20000,
  });
  await page.getByPlaceholder("tu@email.com").fill(EMAIL!);
  await page.getByPlaceholder("••••••••").fill(PASSWORD!);
  const authRes = page.waitForResponse((r) => r.url().includes("/auth/v1/token"), { timeout: 15000 });
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  const res = await authRes;
  if (!res.ok()) {
    const body = await res.text().catch(() => "");
    throw new Error(`Supabase Auth sign-in falló (${res.status()}): ${body.slice(0, 200)}`);
  }
  await completeGmMfa(page);
}

/**
 * Hard-delete via the same staff API the cashier uses. Avoids coupling cleanup to
 * GM nav layout (groups like Operación → Pedidos change often).
 */
async function deleteOrder(page: Page, codigo: string) {
  const result = await page.evaluate(async (code) => {
    let token: string | null = null;
    for (const key of Object.keys(localStorage)) {
      if (!key.includes("auth-token") && !key.startsWith("sb-")) continue;
      try {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw) as {
          access_token?: string;
          currentSession?: { access_token?: string };
        };
        token = parsed.access_token || parsed.currentSession?.access_token || null;
        if (token) break;
      } catch {
        // ignore malformed storage
      }
    }
    if (!token) return { ok: false, status: 0, error: "sin token de sesión" };

    const res = await fetch("/api/pos/pedidos", {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ codigo: code }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    return { ok: res.ok, status: res.status, error: body.error ?? null };
  }, codigo);

  test.skip(
    result.status === 503,
    "Sin SUPABASE_SERVICE_ROLE_KEY en el entorno: el server no puede borrar pedidos.",
  );
  expect(result.ok, `DELETE /api/pos/pedidos falló: ${result.status} ${result.error ?? ""}`).toBe(true);
}
