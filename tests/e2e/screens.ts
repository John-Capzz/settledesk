/** Screenshot key pages for visual review: BASE=... OUT=... npx tsx tests/e2e/screens.ts /path1 /path2 */
import { chromium } from "playwright";
const BASE = process.env.BASE ?? "http://localhost:3123";
const OUT = process.env.OUT!;
const paths = process.argv.slice(2);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: Number(process.env.W ?? 1440), height: 900 } });
for (const path of paths) {
  await p.goto(BASE + path, { waitUntil: "networkidle" });
  await p.waitForTimeout(400);
  const name = path.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "home";
  await p.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
  console.log("shot", path);
}
await b.close();
