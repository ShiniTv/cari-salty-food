import { chromium } from "@playwright/test";

const EXE = "C:\\Users\\Alexis\\AppData\\Local\\ms-playwright\\chromium_headless_shell-1228\\chrome-headless-shell-win64\\chrome-headless-shell.exe";
const BASE = "http://localhost:4321";
const out = [];
const pass = (n) => out.push(`PASS  ${n}`);
const fail = (n, e) => out.push(`FAIL  ${n}  [${e}]`);

(async () => {
  const browser = await chromium.launch({ executablePath: EXE });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  // Seed cart on home, then reload -> CartTicket (client:load) must hydrate & show bar
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.evaluate(() => {
    localStorage.setItem("cari-cart-v1", JSON.stringify([
      { id: "test-burger", title: "Test Burger", price: 5.5, qty: 1, notes: "" },
    ]));
  });
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(700);

  // 1. Floating bar appears (island hydrated)
  const bar = page.locator("button[aria-label^='Ver pedido, ']:not(#cari-cart-open)");
  await bar.waitFor({ state: "visible", timeout: 8000 })
    .then(() => pass("barra inferior visible"))
    .catch((e) => fail("barra inferior visible", e.message.slice(0, 80)));

  // 2. Header button visible + badge
  const headerBtn = page.locator("#cari-cart-open");
  await headerBtn.waitFor({ state: "visible", timeout: 8000 })
    .then(() => pass("header Ver pedido visible"))
    .catch((e) => fail("header Ver pedido visible", e.message.slice(0, 80)));
  const badge = await headerBtn.locator("#cari-cart-count").textContent().catch(() => "");
  badge === "1" ? pass("badge header = 1") : fail("badge header = 1", badge || "vacio");
  const aria = await headerBtn.getAttribute("aria-label").catch(() => "");
  aria.includes("1 ítem") ? pass("aria-label header ok") : fail("aria-label header ok", aria);

  // 3. Click header button -> panel opens
  await headerBtn.click();
  const dlg = page.getByRole("dialog");
  await dlg.waitFor({ state: "visible", timeout: 8000 })
    .then(() => pass("panel abre desde header"))
    .catch((e) => fail("panel abre desde header", e.message.slice(0, 80)));
  const txt = await dlg.textContent().catch(() => "");
  txt.includes("Tu pedido") ? pass("panel muestra Tu pedido") : fail("panel muestra Tu pedido", "");
  txt.includes("Test Burger") ? pass("panel muestra el item") : fail("panel muestra el item", "");

  // 4. Close with Escape, open from floating bar
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  await bar.click();
  await dlg.waitFor({ state: "visible", timeout: 8000 })
    .then(() => pass("panel abre desde barra inferior"))
    .catch((e) => fail("panel abre desde barra inferior", e.message.slice(0, 80)));

  // 5. Console clean
  const bad = errors.filter((e) => /gstatic|404|hydrat|undefined is not/i.test(e));
  bad.length ? fail("consola limpia", bad.join(" | ").slice(0, 140)) : pass("consola limpia");

  await browser.close();
  console.log(out.join("\n"));
  const fails = out.filter((l) => l.startsWith("FAIL")).length;
  console.log(`\n${out.length - fails}/${out.length} PASS`);
  process.exit(fails ? 1 : 0);
})();
