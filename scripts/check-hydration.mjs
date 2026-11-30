import { chromium } from "playwright";

const base = process.argv[2] || "http://localhost:4321";
const routes = ["/gm", "/pos", "/cocina", "/salon", "/reparto", "/staff"];

const browser = await chromium.launch();
let failed = 0;

for (const route of routes) {
  const page = await browser.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e.message)));

  await page.goto(base + route, { waitUntil: "domcontentloaded" });

  let hydrated = true;
  try {
    // Every staff screen renders either a login form or a "configure Supabase" notice.
    await page.waitForSelector("form, code", { timeout: 15000 });
  } catch {
    hydrated = false;
  }

  const heading = await page.locator("h1").first().textContent().catch(() => null);
  const status = hydrated && errors.length === 0 ? "OK  " : "FAIL";
  if (status === "FAIL") failed++;
  console.log(`${status} ${route} · hydrated=${hydrated} · h1="${(heading || "").trim()}"`);
  for (const e of errors.slice(0, 3)) console.log(`       ${e}`);
  await page.close();
}

await browser.close();
console.log(failed === 0 ? "\nTodas las pantallas hidratan." : `\n${failed} pantalla(s) con problemas.`);
process.exit(failed === 0 ? 0 : 1);
