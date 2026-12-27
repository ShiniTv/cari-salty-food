import { test, expect } from "@playwright/test";

const PORTAL_TOKEN = `pt_${"a1".repeat(32)}`;
const PORTAL_URL = new RegExp(`/pedido/${PORTAL_TOKEN}$`);

test.describe("Web order persistence across reloads", () => {
  test("restores checkout step, open sheet, and typed fields after reload", async ({ page }) => {
    await page.route("**/api/catalog", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          items: [
            {
              id: "cari",
              title: "Cari Burger",
              price: 10,
              disponible: true,
              image: null,
              category: "burgers",
            },
          ],
          descuento_pct: 0,
          zonas: [{ id: "z-centro", nombre: "Centro", costo_usd: 2 }],
          open: { open: true, label: "Abierto", hours: "17:00–23:00" },
        }),
      });
    });

    await page.goto("/menu");
    await page.evaluate(() => {
      localStorage.setItem(
        "cari-cart-v1",
        JSON.stringify([{ id: "cari", title: "Cari Burger", price: 10, qty: 1 }]),
      );
    });
    await page.reload();

    const openBar = page.locator("button[aria-label^='Ver pedido, ']:not(#cari-cart-open)");
    await expect(openBar).toBeVisible();
    await openBar.click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Paso 1 de 3");

    await dialog.getByRole("button", { name: "Continuar" }).click();
    await expect(dialog).toContainText("Paso 2 de 3");
    await dialog.getByRole("button", { name: "Pick-up" }).click();
    await dialog.getByRole("button", { name: "Continuar" }).click();

    await expect(dialog).toContainText("Paso 3 de 3");
    await dialog.getByPlaceholder("Cómo te llamás").fill("María Pérez");
    await dialog.getByPlaceholder("0426…").fill("04261234567");
    await dialog.getByPlaceholder("Nota para todo el pedido…").fill("Sin pepinillos");

    // Simulate page reload mid-checkout
    await page.reload();

    const restoredDialog = page.getByRole("dialog");
    await expect(restoredDialog).toBeVisible();
    await expect(restoredDialog).toContainText("Paso 3 de 3");
    await expect(restoredDialog.getByPlaceholder("Cómo te llamás")).toHaveValue("María Pérez");
    await expect(restoredDialog.getByPlaceholder("0426…")).toHaveValue("04261234567");
    await expect(restoredDialog.getByPlaceholder("Nota para todo el pedido…")).toHaveValue("Sin pepinillos");
  });

  test("redirects to /pedido/[codigo] on submit, persists active order bar & payment draft, and clears on terminal state", async ({
    page,
  }) => {
    let currentEstado: "nuevo" | "esperando_pago" | "entregado" = "nuevo";

    await page.route("**/api/catalog", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          items: [
            {
              id: "cari",
              title: "Cari Burger",
              price: 10,
              disponible: true,
              image: null,
              category: "burgers",
            },
          ],
          descuento_pct: 0,
          zonas: [{ id: "z-centro", nombre: "Centro", costo_usd: 2 }],
          open: { open: true, label: "Abierto", hours: "17:00–23:00" },
        }),
      });
    });

    await page.route("**/api/pedidos", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          stored: true,
          id: "order-test-id",
          codigo: "CARI-T123",
          portal_token: PORTAL_TOKEN,
          total: 10,
        }),
      });
    });

    await page.route(`**/api/pedidos/${PORTAL_TOKEN}`, async (route) => {
      const labels: Record<typeof currentEstado, string> = {
        nuevo: "Nuevo — esperando local",
        esperando_pago: "Esperando tu pago",
        entregado: "Entregado",
      };
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          pedido: {
            codigo: "CARI-T123",
            estado: currentEstado,
            estado_label: labels[currentEstado],
            total_estimado: 10,
            total_bs: 450,
            tasa_usd_ves: 45,
            nombre_cliente: "Carlos",
            telefono: "****4567",
            tipo: "pickup",
            direccion: null,
            notas: null,
            items_json: [{ id: "cari", title: "Cari Burger", qty: 1, price: 10 }],
            comprobante_url: false,
            created_at: new Date().toISOString(),
            motivo: null,
          },
          pago: null,
          metodos_pago:
            currentEstado === "esperando_pago"
              ? [
                  {
                    id: "pm-1",
                    tipo: "pago_movil",
                    nombre: "Pago Móvil Banesco",
                    moneda: "VES",
                    datos_json: { banco: "Banesco", telefono: "04261234567", cedula: "V12345678" },
                    instrucciones: null,
                    orden: 0,
                  },
                  {
                    id: "usdt-1",
                    tipo: "binance",
                    nombre: "Binance Pay",
                    moneda: "USDT",
                    datos_json: { pay_id: "123456789" },
                    instrucciones: null,
                    orden: 1,
                  },
                ]
              : [],
          usdt: currentEstado === "esperando_pago" ? { tasa: 50, fecha: "2026-11-30", fuente: "BINANCE" } : null,
        }),
      });
    });

    await page.goto("/menu");
    await page.evaluate(() => {
      localStorage.setItem(
        "cari-cart-v1",
        JSON.stringify([{ id: "cari", title: "Cari Burger", price: 10, qty: 1 }]),
      );
    });
    await page.reload();

    await page.locator("button[aria-label^='Ver pedido, ']:not(#cari-cart-open)").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Continuar" }).click();
    await dialog.getByRole("button", { name: "Pick-up" }).click();
    await dialog.getByRole("button", { name: "Continuar" }).click();
    await dialog.getByPlaceholder("Cómo te llamás").fill("Carlos");
    await dialog.getByPlaceholder("0426…").fill("04261234567");
    await dialog.getByRole("button", { name: /Confirmar pedido/i }).click();

    // Automatically redirected to /pedido/CARI-T123
    await expect(page).toHaveURL(PORTAL_URL);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("CARI-T123");
    await expect(page.getByText("Pedido enviado y guardado")).toBeVisible();

    // Reloading on /pedido/CARI-T123 keeps the customer on their order
    currentEstado = "esperando_pago";
    await page.reload();
    await expect(page).toHaveURL(PORTAL_URL);
    await expect(page.getByRole("tab", { name: /Binance Pay/i })).toBeVisible();

    // Select second payment method and enter referencia, then reload (simulates switching to bank app)
    await page.getByRole("tab", { name: /Binance Pay/i }).click();
    await page.getByPlaceholder("Nº de referencia o ID de transacción").fill("REF-987654");
    await page.reload();

    await expect(page.getByRole("tab", { name: /Binance Pay/i })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByPlaceholder("Nº de referencia o ID de transacción")).toHaveValue("REF-987654");

    // Navigate away to /menu -> floating active order bar stays visible
    await page.goto("/menu");
    const activePill = page.getByRole("link", { name: /Seguir pedido CARI-T123/i });
    await expect(activePill).toBeVisible();
    await expect(activePill).toContainText("Esperando tu pago");

    // Clicking the floating bar returns to the order portal
    await activePill.click();
    await expect(page).toHaveURL(PORTAL_URL);

    // Once order becomes terminal (entregado), returning to /menu hides the active order bar
    currentEstado = "entregado";
    await page.reload();
    await expect(page.getByText("Pedido entregado. Gracias por elegir Cari.")).toBeVisible();

    await page.goto("/menu");
    await expect(page.getByRole("link", { name: /Seguir pedido CARI-T123/i })).toHaveCount(0);
  });
});
