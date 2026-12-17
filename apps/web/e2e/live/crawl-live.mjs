// Visit every app page (desktop + phone) with an owner session; report console errors, failed API calls and
// horizontal overflow. OBELISK_SESSION=<sid> node apps/web/e2e/live/crawl-live.mjs <base>
import { chromium, devices } from "@playwright/test";
const base = process.argv[2];
const pages = ["/", "/library", "/library?tab=shows", "/library?tab=artists", "/discover", "/downloads", "/discs", "/search?q=riley",
  "/settings/sources", "/settings/quality", "/settings/storage", "/settings/devices", "/settings/security", "/settings/backups", "/settings/services"];
const browser = await chromium.launch();
let bad = 0;
for (const [label, dev] of [["desktop", {}], ["phone", devices["Pixel 7"]]]) {
  const ctx = await browser.newContext({ ...dev, baseURL: base });
  await ctx.addCookies([{ name: "__Host-obelisk", value: process.env.OBELISK_SESSION, domain: new URL(base).hostname, path: "/", secure: true, httpOnly: true, sameSite: "Lax" }]);
  for (const p of pages) {
    const page = await ctx.newPage();
    const errs = [];
    page.on("console", (m) => { if (m.type() === "error") errs.push(m.text().slice(0, 160)); });
    page.on("response", (r) => { if (r.url().includes("/api/v1/") && r.status() >= 400 && r.status() !== 404) errs.push(`${r.status()} ${new URL(r.url()).pathname}`); });
    await page.goto(p, { waitUntil: "load", timeout: 60000 }).catch((e) => errs.push("nav: " + e.message.slice(0, 80)));
    await page.waitForTimeout(3000);   // not networkidle: the SSE stream never goes idle
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (overflow > 2) errs.push(`horizontal overflow ${overflow}px`);
    const text = await page.evaluate(() => document.body.innerText);
    if (/Something went wrong|Unhandled|undefined|NaN|\[object Object\]/.test(text)) errs.push("suspicious text: " + (text.match(/.{0,30}(Something went wrong|Unhandled|undefined|NaN).{0,30}/)?.[0] ?? ""));
    if (p === "/settings/storage") await page.screenshot({ path: `/tmp/obelisk-${label}-storage.png`, fullPage: true });
    console.log(`${errs.length ? "FAIL" : "ok  "} ${label} ${p}${errs.length ? "\n      " + errs.join("\n      ") : ""}`);
    bad += errs.length ? 1 : 0;
    await page.close();
  }
  await ctx.close();
}
await browser.close();
console.log(bad ? `${bad} page(s) with problems` : "all pages clean");
