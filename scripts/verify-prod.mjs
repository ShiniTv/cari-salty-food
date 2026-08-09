import { chromium } from "@playwright/test";

const EXE = "C:\\Users\\Alexis\\AppData\\Local\\ms-playwright\\chromium_headless_shell-1234\\chrome-headless-shell-win64\\chrome-headless-shell.exe";
const BASE = "https://cari-five.vercel.app";
const out = [];
const pass = (n) => out.push(`PASS  ${n}`);
const fail = (n, e) => out.push(`FAIL  ${n}  [${String(e).slice(0, 120)}]`);

(async () => {
  const browser = await chromium.launch({ executablePath: EXE });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errs.push(m.text().slice(0, 150)); });

  const t = async (name, fn) => { try { await fn(); pass(name); } catch (e) { fail(name, e.message); } };

  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  await t("home carga", async () => {
    const h1 = await page.locator("h1").first().innerText();
    if (!/#1/.test(h1)) throw new Error("h1 no tiene #1");
  });
  await t("imagen hero via /_image", async () => {
    const src = await page.locator("img").first().getAttribute("src");
    if (!src || !/\/_vercel\/image\?/.test(src)) throw new Error(`hero no optimizado: ${src}`);
    const r = await page.request.get(new URL(src, BASE).toString());
    if (r.status() !== 200) throw new Error(`img status ${r.status()}`);
  });

  await page.goto(BASE + "/menu", { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  await t("menu con datos de Supabase", async () => {
    const txt = await page.locator("body").innerText();
    const hasCari = /CariBurgers|Menú/.test(txt);
    const cards = await page.locator("button:text-is('+')").count();
    if (cards < 3) throw new Error(`pocos items (${cards})`);
  });
  await t("agregar desde menu en prod", async () => {
    await page.locator("button:text-is('+')").first().click();
    await page.waitForTimeout(700);
    await page.locator("button[aria-label^='Ver pedido, ']:not(#cari-cart-open)").waitFor({ state: "visible", timeout: 8000 });
  });

  await page.goto(BASE + "/contacto", { waitUntil: "networkidle" });
  await t("contacto ok", async () => {
    await page.getByRole("link", { name: /0426-0478368/i }).first().waitFor({ state: "visible", timeout: 8000 });
  });

  await t("consola sin errores", () => { if (errs.length) throw new Error(errs.join(" | ")); });

  await browser.close();
  console.log(out.join("\n"));
  const fails = out.filter((l) => l.startsWith("FAIL")).length;
  console.log(`\n${out.length - fails}/${out.length} PASS`);
  process.exit(fails ? 1 : 0);
})();
