// M6 live: an album plays from the music bar as a queue; Next advances; Media Session follows.
// OBELISK_SESSION=<sid> ALBUM_QUERY="Music from The Bridge" node apps/web/e2e/live/m6-live.mjs <base>
import { chromium } from "@playwright/test";
const base = process.argv[2];
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); if (!c) process.exitCode = 1; };
const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const ctx = await browser.newContext({ baseURL: base });
await ctx.addCookies([{ name: "__Host-obelisk", value: process.env.OBELISK_SESSION, domain: new URL(base).hostname, path: "/", secure: true, httpOnly: true, sameSite: "Lax" }]);
const s = await (await ctx.request.get(`/api/v1/library/search?q=${encodeURIComponent(process.env.ALBUM_QUERY ?? "Music from The Bridge")}`)).json();
const album = s.items.find((i) => i.type === "album");
ok(!!album, `album found (${album?.name})`);
const p = await ctx.newPage();
await p.goto(`/item/${album.id}`);
await p.waitForLoadState("networkidle");
await p.getByRole("button", { name: /^play/i }).first().click();
await p.waitForTimeout(4000);
const t1 = await p.evaluate(() => navigator.mediaSession?.metadata?.title);
await p.getByRole("button", { name: "Next" }).click();
await p.waitForTimeout(4000);
const t2 = await p.evaluate(() => navigator.mediaSession?.metadata?.title);
ok(!!t1 && !!t2 && t1 !== t2, `queue advances with Next (${t1} → ${t2})`);
await p.getByRole("button", { name: "Queue" }).click({ timeout: 3000 }).catch(() => {});
await p.screenshot({ path: "/tmp/obelisk-m6-queue.png" });
await browser.close();
