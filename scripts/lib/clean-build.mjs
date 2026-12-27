import fs from "node:fs";
import path from "node:path";

export const NEUTRAL_MANIFEST = {
  name: "Pedidos en línea",
  short_name: "Pedidos",
  description: "Consultá el menú y hacé tu pedido en línea.",
  start_url: "/",
  display: "standalone",
  background_color: "#0a0a0a",
  theme_color: "#0a0a0a",
  lang: "es-VE",
  icons: [{ src: "/neutral-icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
};

/** Quita del resultado del build los archivos públicos exclusivos del negocio original. */
export function neutralizeBuildOutput(dir) {
  if (!fs.existsSync(dir)) return;
  const manifest = path.join(dir, "manifest.webmanifest");
  fs.writeFileSync(manifest, JSON.stringify(NEUTRAL_MANIFEST, null, 2) + "\n");
  const neutral = path.join(dir, "neutral-icon.svg");
  if (fs.existsSync(neutral)) fs.copyFileSync(neutral, path.join(dir, "favicon.svg"));
  for (const name of ["favicon.ico", "media", "menu"]) {
    fs.rmSync(path.join(dir, name), { recursive: true, force: true });
  }
}
