import { test, expect } from "@playwright/test";

test("nosotros loads story and CTA", async ({ page }) => {
  await page.goto("/nosotros");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("#1");
  await expect(page.getByRole("link", { name: /Ver el menú/i }).first()).toBeVisible();
});

test("design system documents radius policy", async ({ page }) => {
  await page.goto("/design-system");
  await expect(page.getByRole("heading", { name: /Tokens/i })).toBeVisible();
  await expect(page.getByText("cta near-pill")).toBeVisible();
});

test("home has accessible main landmark", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("main")).toBeVisible();
});

test("home loads brand and CTA", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("#1");
  await expect(page.getByRole("link", { name: /Ver menú/i }).first()).toBeVisible();
});

test("menu has categories and add button", async ({ page }) => {
  await page.goto("/menu");
  await expect(page.getByRole("heading", { name: /CariBurgers/i }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Agregar/i }).first()).toBeVisible();
});

test("contacto shows whatsapp", async ({ page }) => {
  await page.goto("/contacto");
  await expect(page.getByRole("link", { name: /0426-0478368/ }).first()).toBeVisible();
});

test("gm is noindex and loads panel shell", async ({ page }) => {
  await page.goto("/gm");
  const robots = await page.locator('meta[name="robots"]').getAttribute("content");
  expect(robots).toContain("noindex");
  await expect(page.getByRole("heading", { name: /Entrar al panel|Panel|Configurar|Sin acceso/i }).first()).toBeVisible();
});

test("add to cart opens ticket bar", async ({ page }) => {
  await page.goto("/menu");
  const addBtn = page.getByRole("button", { name: /Agregar/i }).first();
  await expect(addBtn).toBeVisible();
  await expect(async () => {
    await addBtn.click();
    await expect(page.getByRole("button", { name: /Ver pedido/i }).first()).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15000, intervals: [500, 1000, 2000] });
});

test("mobile hamburger opens nav drawer", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/menu");
  const toggle = page.getByRole("button", { name: /Abrir menú/i });
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(page.getByRole("dialog", { name: /Navegación/i })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Móvil" }).getByRole("link", { name: "Inicio" })).toBeVisible();
});

test("pedidos api rejects invalid payload", async ({ request }) => {
  const res = await request.post("/api/pedidos", {
    data: { items_json: [] },
  });
  expect(res.status()).toBe(400);
  const body = await res.json();
  expect(body.ok).toBe(false);
});

test("pedidos api recalculates known item", async ({ request }) => {
  const res = await request.post("/api/pedidos", {
    data: {
      items_json: [{ id: "cari", qty: 1, price: 0.01 }],
      nombre_cliente: "Test",
      telefono: "04261234567",
      tipo: "pickup",
    },
  });
  // Two things put this out of reach: the shop being closed (409) and a server with
  // no service role key, which cannot insert the order (503). Neither is a defect.
  test.skip(res.status() === 409, "local cerrado: el endpoint no acepta pedidos fuera de horario.");
  test.skip(res.status() === 503, "sin SUPABASE_SERVICE_ROLE_KEY: el server no puede crear pedidos.");
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.ok).toBe(true);
  expect(body.total).toBe(10);
  expect(body.codigo).toMatch(/^CARI-[A-Z0-9]{4}$/);
});
