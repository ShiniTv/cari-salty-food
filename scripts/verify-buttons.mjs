import { chromium } from "@playwright/test";

const EXE = "C:\\Users\\Alexis\\AppData\\Local\\ms-playwright\\chromium_headless_shell-1234\\chrome-headless-shell-win64\\chrome-headless-shell.exe";
const BASE = process.argv[2] || "http://localhost:4321";
const out = [];
const pass = (n) => out.push(`PASS  ${n}`);
const fail = (n, e) => out.push(`FAIL  ${n}  [${String(e).slice(0, 110)}]`);

async function state(page) {
  return page.evaluate(() => {
    const vis = (el) => el && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0 && getComputedStyle(el).display !== "none";
    const head = document.getElementById("cari-cart-open");
    const bars = Array.from(document.querySelectorAll("button[aria-label^='Ver pedido, ']")).filter((b) => b.id !== "cari-cart-open");
    return {
      header: head ? { visible: vis(head), active: head.classList.contains("cari-cart-active"), w: head ? Math.round(head.getBoundingClientRect().width) : 0, label: head.getAttribute("aria-label") } : null,
      floatingBars: bars.filter((b) => vis(b)).map((b) => b.getAttribute("aria-label")),
      count: document.getElementById("cari-cart-count")?.textContent ?? null,
    };
  });
}

async function panelOpen(page) {
  return page.locator('[role="dialog"]').filter({ has: page.locator("h2") }).filter({ hasText: /Tu pedido|Pedido listo/ }).isVisible().catch(() => false);
}

(async () => {
  const browser = await chromium.launch({ executablePath: EXE });
  const errs = [];

  const dctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const d = await dctx.newPage();
  d.on("pageerror", (e) => errs.push(String(e)));
  d.on("console", (m) => { if (m.type() === "error") errs.push(m.text().slice(0, 120)); });
  await d.goto(BASE + "/menu", { waitUntil: "networkidle" });
  await d.waitForTimeout(500);

  const s0 = await state(d);
  s0.header && !s0.header.visible && s0.floatingBars.length === 0
    ? pass("desktop vacío: nada visible")
    : fail("desktop vacío", JSON.stringify(s0));

  await d.locator("button:text-is('+')").first().click();
  await d.waitForTimeout(700);
  const s1 = await state(d);
  s1.header && s1.header.visible && s1.header.label.includes("1 ítem")
    ? pass("desktop agregado: icono bolsa visible en header")
    : fail("desktop agregado: botón superior", JSON.stringify(s1));
  s1.floatingBars.length === 1 ? pass("desktop agregado: barra inferior visible") : fail("desktop agregado: barra", JSON.stringify(s1));

  await d.locator("button[aria-label^='Ver pedido, ']:not(#cari-cart-open)").first().click();
  await d.waitForTimeout(500);
  (await panelOpen(d)) ? pass("desktop: barra abre el panel") : fail("desktop: barra abre panel");
  await d.keyboard.press("Escape");
  await d.waitForTimeout(400);

  await d.locator("#cari-cart-open").click();
  await d.waitForTimeout(500);
  (await panelOpen(d)) ? pass("desktop: botón superior abre el panel") : fail("desktop: botón superior abre panel");
  await d.keyboard.press("Escape");
  await d.waitForTimeout(400);

  // Regression: via SPA view-transition the header DOM is swapped; the bag must
  // show right after adding on the freshly navigated page (not only after reload).
  await d.locator('a[href="/"]:visible').first().click();
  await d.waitForTimeout(900);
  await d.locator('nav[aria-label="Principal"] a[href="/menu"]').click();
  await d.waitForTimeout(900);
  await d.locator('button:text-is("+")').first().click();
  await d.waitForTimeout(700);
  const s2 = await state(d);
  s2.header && s2.header.visible
    ? pass("desktop tras transición: bolsa visible al agregar")
    : fail("tras transición bolsa", JSON.stringify(s2));

  await dctx.close();

  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const m = await mctx.newPage();
  m.on("pageerror", (e) => errs.push(String(e)));
  m.on("console", (x) => { if (x.type() === "error") errs.push(x.text().slice(0, 120)); });
  await m.goto(BASE + "/menu", { waitUntil: "networkidle" });
  await m.waitForTimeout(500);
  const ms0 = await state(m);
  ms0.header && !ms0.header.visible && ms0.floatingBars.length === 0
    ? pass("mobile vacío: nada visible")
    : fail("mobile vacío", JSON.stringify(ms0));

  await m.locator("button:text-is('+')").first().click();
  await m.waitForTimeout(700);
  const ms1 = await state(m);
  ms1.header && ms1.header.visible && ms1.header.w <= 64
    ? pass("mobile agregado: botón superior compacto visible")
    : fail("mobile agregado: botón superior", JSON.stringify(ms1));
  ms1.floatingBars.length === 1 ? pass("mobile agregado: barra inferior visible") : fail("mobile agregado: barra", JSON.stringify(ms1));

  await m.locator("#cari-cart-open").click();
  await m.waitForTimeout(500);
  (await panelOpen(m)) ? pass("mobile: botón superior abre el panel") : fail("mobile: botón superior abre panel");
  await m.keyboard.press("Escape");
  await m.waitForTimeout(400);
  await mctx.close();

  errs.length ? fail("consola sin errores", errs.join(" | ").slice(0, 200)) : pass("consola sin errores");

  await browser.close();
  console.log(out.join("\n"));
  const fails = out.filter((l) => l.startsWith("FAIL")).length;
  console.log(`\n${out.length - fails}/${out.length} PASS`);
  process.exit(fails ? 1 : 0);
})();
