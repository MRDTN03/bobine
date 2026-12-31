// Mesure le travail du navigateur pendant les gestes, processeur ralenti 6 fois.
import { spawn } from "child_process"; import { createRequire } from "module"; const { chromium, devices } = createRequire("/")("playwright");
const s = spawn("python3", ["-m", "http.server", "8127", "-d", new URL("../docs", import.meta.url).pathname], { stdio: "ignore" }); await new Promise(r => setTimeout(r, 700));
const nav = await chromium.launch(), ctx = await nav.newContext({ ...devices["Pixel 7"], serviceWorkers: "block" }), page = await ctx.newPage(), c = await ctx.newCDPSession(page);
await page.goto("http://localhost:8127/"); await page.tap("#essai"); await page.locator(".case img.pret").nth(5).waitFor(); await page.waitForTimeout(500);
await c.send("Emulation.setCPUThrottlingRate", { rate: 6 }); await c.send("Performance.enable");
await page.evaluate(() => { window.longues = []; new PerformanceObserver(l => longues.push(...l.getEntries().map(e => Math.round(e.duration)))).observe({ entryTypes: ["longtask"] }); });
const lire = async () => Object.fromEntries((await c.send("Performance.getMetrics")).metrics.map(m => [m.name, m.value]));
const t = (type, x, y) => c.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
const geste = async (dx, dy) => { await t("touchStart", 200, 350); for (let k = 1; k <= 10; k++) { await t("touchMove", 200 + dx * k / 10, 350 + dy * k / 10); await page.waitForTimeout(16); } await t("touchEnd"); await page.waitForTimeout(450); };
async function mesurer(nom, f) { await page.evaluate(() => longues.length = 0); const a = await lire(), d = Date.now(); await f(); const b = await lire(), ms = Date.now() - d;
  console.log(nom.padEnd(24), `calcul ${(100 * (b.TaskDuration - a.TaskDuration) * 1000 / ms).toFixed(0)} % du temps`.padEnd(26), `mises en page ${b.LayoutCount - a.LayoutCount}`.padEnd(20), "blocages > 50 ms :", (await page.evaluate(() => longues)).join(", ") || "aucun"); }
await mesurer("ouvrir", async () => { await page.evaluate(() => document.querySelector(".case").click()); await page.waitForTimeout(800); });
await mesurer("glisser 5 fois", async () => { for (let k = 0; k < 5; k++) await geste(-180, 0); });
await mesurer("fermer vers le bas", () => geste(10, 260));
await mesurer("défiler la grille", async () => { for (let k = 0; k < 40; k++) { await page.evaluate(() => scrollBy(0, 60)); await page.waitForTimeout(16); } });
if (await page.locator("#onglets").count()) {
  await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(500); await page.evaluate(() => scrollBy(0, 3)); await page.waitForTimeout(100); const b = await page.locator(".poignee").boundingBox();
  await mesurer("barre de dates", async () => { await t("touchStart", b.x + 40, b.y + 28); for (let k = 1; k <= 40; k++) { await t("touchMove", b.x + 40, b.y + 28 + k * 12); await page.waitForTimeout(16); } await t("touchEnd"); });
  await mesurer("ouvrir les récaps", async () => { await page.evaluate(() => document.querySelector("#onglet-recaps").click()); await page.waitForTimeout(900); });
  await mesurer("regarder un récap", async () => { await page.evaluate(() => document.querySelector(".une").click()); await page.waitForTimeout(8000); });
}
await nav.close(); s.kill();
