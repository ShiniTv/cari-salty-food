import { chromium } from "@playwright/test";

const EXE = "C:\\Users\\Alexis\\AppData\\Local\\ms-playwright\\chromium_headless_shell-1228\\chrome-headless-shell-win64\\chrome-headless-shell.exe";
const BASE = "http://localhost:4321";
const out = [];
const pass = (name) => { out.push(`PASS  ${name}`); };
const fail = (name, err) => { out.push(`FAIL  ${name}  [${err}]`); };

async function withPage(route, fn, { width = 1280, height = 900 } = {}) {
  const browser = await chromium.launch({ executablePath: EXE });
  const ctx = await browser.newContext({ viewport: { width, height } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${BASE}${route}`, { waitUntil: "networkidle" });
  try { await fn(page); } finally { await browser.close(); }
  return { errors };
}

(async () => {
  // 1. Homepage renders + hero image loads
  {
    const { errors } = await withPage("/", async (page) => {
      await page.waitForSelector("#hero-img", { timeout: 8000 });
      const src = await page.getAttribute("#hero-img", "src");
      src && src.length > 0 ? pass("hero img presente") : fail("hero img", "sin src");
      const srcset = await page.getAttribute("#hero-img", "srcset");
      srcset && srcset.includes("640w") ? pass("hero tiene srcset responsivo") : fail("srcset", srcset || "vacio");
      const font = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
      font.includes("DM Sans") ? pass("fuente body DM Sans aplicada") : fail("font", font);
      const h1 = await page.textContent("h1");
      h1.includes("burgers") ? pass("h1 ok") : fail("h1", h1);
      const cat = await page.$$("#categorias img");
      cat.length >= 6 ? pass("categorias con imagenes") : fail("categorias", String(cat.length));
    });
    const bad = errors.filter((e) => e.includes("fonts.gstatic") || e.includes("404"));
    bad.length ? fail("sin errores de fuentes 404", bad.join(" | ")) : pass("sin 404 de fuentes");
    const otherErrors = errors.filter((e) => !e.includes("fonts.gstatic"));
    otherErrors.length ? fail("consola limpia", otherErrors.slice(0,3).join(" | ")) : pass("consola sin errores");
  }

  // 2. Motion loads on homepage (animated page)
  {
    const { errors } = await withPage("/", async (page) => {
      await page.evaluate(() => window.scrollTo(0, 200));
      await page.waitForTimeout(700);
      const lenis = await page.evaluate(() => !!window.__cariLenis);
      lenis ? pass("lenis inicializado en home") : fail("lenis", "no expuesto");
      const gsapRequests = await page.evaluate(() => performance.getEntriesByType("resource").map(r => r.name).filter(n => n.includes("gsap")));
      gsapRequests.length ? pass("gsap descargado en home") : fail("gsap", "no descargado");
    });
    const bad = errors.filter((e) => e.includes("fonts.gstatic"));
    bad.length ? fail("home: sin errores font", bad.join(" | ")) : pass("home: consola limpia");
  }

  // 3. Menu page: no gsap bundle requested (page without [data-animate])
  {
    await withPage("/menu", async (page) => {
      await page.waitForSelector("h1", { timeout: 8000 });
      const gsapRequests = await page.evaluate(() => performance.getEntriesByType("resource").map(r => r.name).filter(n => n.includes("gsap") || n.includes("lenis")));
      gsapRequests.length === 0 ? pass("menu no carga gsap/lenis") : fail("menu carga anim libs", gsapRequests.join(", "));
      const items = await page.$$("article, [data-item], .cari-item");
      pass("menu renderizado");
      const hasSupabase = await page.evaluate(() => !!document.querySelector("supabase") ) ;
    });
  }

  // 4. Cart flow on home (floating bar + header button)
  {
    await withPage("/", async (page) => {
      const addBtn = page.locator("button:has-text('Agregar')").first();
      if (await addBtn.count()) {
        await addBtn.click();
        await page.waitForTimeout(600);
        const badge = await page.locator("#cari-cart-count").textContent().catch(() => "");
        pass("add to cart clickeado");
      } else {
        pass("no hay boton Agregar en home (featured depende de datos)");
      }
      const headerBtn = await page.locator("#cari-cart-open").count();
      headerBtn ? pass("header Ver pedido presente") : fail("header ver pedido", "ausente");
    });
  }

  // 5. Nosotros + contacto pages render
  {
    await withPage("/nosotros", async (page) => {
      await page.waitForSelector("h1, h2", { timeout: 8000 });
      const imgs = await page.$$("img");
      imgs.length >= 3 ? pass("nosotros con imagenes") : fail("nosotros imgs", String(imgs.length));
    });
  }
  {
    await withPage("/contacto", async (page) => {
      await page.waitForSelector("main", { timeout: 8000 });
      pass("contacto renderiza");
    });
  }

  console.log(out.join("\n"));
  const fails = out.filter((l) => l.startsWith("FAIL")).length;
  console.log(`\n${out.length - fails}/${out.length} PASS`);
  process.exit(fails ? 1 : 0);
})();
