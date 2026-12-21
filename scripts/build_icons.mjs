// Draws docs/icons/icon.svg at each icon size. Run scripts/build_icons.py, which calls this.
// Uses the Playwright copy installed in /tests.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const { webkit } = createRequire(here("../tests/package.json"))("playwright");
const svg = readFileSync(here("../docs/icons/icon.svg"), "utf8");
const browser = await webkit.launch();
for (const [name, size] of [["apple-touch-icon", 180], ["icon-192", 192], ["icon-512", 512]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  await page.screenshot({ path: here(`../docs/icons/${name}.png`) });
}
await browser.close();
