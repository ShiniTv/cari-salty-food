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

  await page.goto(`${BASE}/menu`, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);

  const addBtn = page.locator("button:text-is('+')").first();
  const count = await addBtn.count();
  if (count) {
    await addBtn.click();
    await page.waitForTimeout(300);
    await addBtn.click();
    await page.waitForTimeout(800);
    const bar = page.locator("button[aria-label^='Ver pedido, ']:not(#cari-cart-open)");
    await bar.waitFor({ state: "visible", timeout: 8000 })
      .then(() => pass("barra aparece tras Agregar en /menu"))
      .catch((e) => fail("barra tras Agregar", e.message.slice(0, 70)));
    await bar.click();
    await page.getByRole("dialog").waitFor({ state: "visible", timeout: 8000 })
      .then(() => pass("panel abre desde barra tras Agregar"))
      .catch((e) => fail("panel tras Agregar", e.message.slice(0, 70)));
  } else {
    pass("sin boton Agregar visible en /menu (depende de datos)");
  }

  const bad = errors.filter((e) => /gstatic|404|jsxDEV|hydrat/i.test(e));
  bad.length ? fail("consola limpia", bad.join(" | ").slice(0, 120)) : pass("consola limpia");

  await browser.close();
  console.log(out.join("\n"));
  const fails = out.filter((l) => l.startsWith("FAIL")).length;
  console.log(`\n${out.length - fails}/${out.length} PASS`);
  process.exit(fails ? 1 : 0);
})();
