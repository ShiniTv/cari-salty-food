import { test, expect, type Page } from "@playwright/test";

/**
 * Staff circuit E2E — the walk a dine-in order actually takes:
 * counter (/pos) → kitchen (/cocina) → paid at the end (Cuentas abiertas).
 *
 * Uses the GM account, which reaches all three staff screens, so no extra
 * credentials are needed beyond the ones the GM suite already requires:
 *   GM_TEST_EMAIL / GM_TEST_PASSWORD
 *
 * This writes a REAL order to the database — there is no delete policy on
 * `pedidos` on purpose (orders are an audit trail). So the order is cancelled in
 * cleanup, which keeps it out of the revenue totals, and it is tagged as `E2E`
 * so it is recognizable in the table.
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
    const marker = `E2E ${Date.now()}`;
    let codigo = "";

    try {
      /* ---------------- 1. Counter: take the order ---------------- */
      await staffLogin(page, "/pos");
      await expect(page.getByRole("heading", { level: 1, name: "Recepción" })).toBeVisible({
        timeout: 20000,
      });

      const productos = page.getByRole("region", { name: "Productos" });
      const firstProduct = productos.getByRole("button").first();
      await expect(firstProduct).toBeVisible({ timeout: 20000 });
      // The tile renders the title and the price as separate spans; only the title
      // reaches the kitchen ticket.
      const producto = ((await firstProduct.locator("span").first().textContent()) ?? "").trim();
      expect(producto).not.toBe("");

      await firstProduct.click();

      const ticket = page.getByRole("complementary", { name: "Ticket" });
      await expect(ticket.getByRole("button", { name: /Agregar uno de/ })).toBeVisible();

      await ticket.getByRole("button", { name: "En local", exact: true }).click();
      await ticket.getByPlaceholder("Mesa (opcional)").fill("E2E");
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
      expect(codigo).toMatch(/^CARI-[A-Z0-9]{4}$/);

      /* ---------------- 2. Kitchen: cook it ---------------- */
      // A dine-in order is sent straight to the line, so it lands already cooking
      // rather than waiting in the queue.
      await page.goto("/cocina");
      await expect(page.getByRole("heading", { level: 1, name: "Pantalla de preparación" })).toBeVisible({
        timeout: 20000,
      });

      const preparando = page.getByRole("region", { name: "Preparando" });
      const orden = preparando.locator("article").filter({ hasText: codigo });
      await expect(orden).toHaveCount(1, { timeout: 20000 });
      // The items survived the trip through the API, not just the code.
      await expect(orden).toContainText(producto);
      await expect(orden).toContainText("Mesa E2E");

      await page.getByRole("button", { name: `Listo ${codigo}` }).click();

      const listos = page.getByRole("region", { name: "Listos" });
      await expect(listos.locator("article").filter({ hasText: codigo })).toHaveCount(1, {
        timeout: 20000,
      });
      await expect(preparando.locator("article").filter({ hasText: codigo })).toHaveCount(0);

      /* ---------------- 3. Counter: settle the bill ---------------- */
      await page.goto("/pos");
      await expect(page.getByRole("heading", { level: 1, name: "Recepción" })).toBeVisible({
        timeout: 20000,
      });
      await page.getByRole("button", { name: /^Cuentas abiertas/ }).click();

      await page.getByRole("button", { name: `Cobrar ${codigo}`, exact: true }).click();
      await page.getByRole("button", { name: `Cobrar ${codigo} con Efectivo` }).click();

      // Once paid it stops being an open tab, so it leaves the list.
      await expect(page.getByRole("button", { name: `Cobrar ${codigo}`, exact: true })).toHaveCount(0, {
        timeout: 20000,
      });
    } finally {
      if (codigo) await cancelOrder(page, codigo);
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
  await page.getByRole("button", { name: "Continuar" }).click();
}

/**
 * Cancelling is the only cleanup available: `pedidos` has no delete policy, and
 * cancelled orders are excluded from the sales totals. Done from the GM desk,
 * which is the one screen that can set any state.
 */
async function cancelOrder(page: Page, codigo: string) {
  await page.goto("/gm");
  await expect(page.getByRole("heading", { level: 1, name: "Menú" })).toBeVisible({ timeout: 20000 });
  // The sidebar button carries a pending-orders badge, so match on the prefix.
  await page.getByRole("button", { name: /^Pedidos/ }).first().click();

  const row = page.getByRole("button", { name: new RegExp(codigo) }).first();
  await expect(row).toBeVisible({ timeout: 20000 });
  await row.click();

  await page.getByLabel(/^Motivo/).fill("Pedido de prueba automatizada (E2E)");
  await page.getByLabel(`Estado de ${codigo}`).selectOption("cancelado");
  await expect(page.getByLabel(`Estado de ${codigo}`)).toHaveValue("cancelado", { timeout: 20000 });
}
