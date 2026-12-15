// M4 live acceptance: library, direct play, forced HLS transcode, subtitles, resume sync, music, UI on
// desktop + phone. Needs an owner session cookie: OBELISK_SESSION=<sid> node apps/web/e2e/live/m4-live.mjs <base>
import { chromium, devices } from "@playwright/test";
const base = process.argv[2];
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); if (!c) process.exitCode = 1; };
const cookie = { name: "__Host-obelisk", value: process.env.OBELISK_SESSION, domain: new URL(base).hostname, path: "/", secure: true, httpOnly: true, sameSite: "Lax" };
const browser = await chromium.launch();
const ctx = await browser.newContext({ baseURL: base });
await ctx.addCookies([cookie]);
const H = { origin: base };
const api = (p, o = {}) => ctx.request.fetch(p, { ...o, headers: { ...H, ...(o.headers ?? {}) } });
const find = async (q, type) => ((await (await api(`/api/v1/library/search?q=${encodeURIComponent(q)}`)).json()).items ?? []).find((i) => !type || i.type === type);

const home = await (await api("/api/v1/library/home")).json();
ok(JSON.stringify(home).includes("Big Buck Bunny"), "home lists recently added movie");
const movie = await find("Big Buck Bunny", "movie"), ep = await find("Riley", "episode"), track = await find(process.env.TRACK_QUERY ?? "Ballade", "track");
ok(!!movie && !!ep && !!track, `search finds movie/episode/track (${movie?.id?.slice(0,6)}/${ep?.id?.slice(0,6)}/${track?.id?.slice(0,6)})`);
const shows = await (await api("/api/v1/library/items?type=shows")).json();
ok(JSON.stringify(shows).toLowerCase().includes("life of riley"), "TV browse lists the series");
const artists = await (await api("/api/v1/library/items?type=artists")).json();
ok(JSON.stringify(artists).includes("Chopin"), "music browse lists the artist");

const info = async (id, extra = {}) => (await api(`/api/v1/playback/${id}/info`, { method: "POST", data: { caps: { video: ["h264"], audio: ["aac", "mp3", "opus"], containers: ["mp4", "webm"] }, ...extra } })).json();
const d = await info(ep.id);
ok(d.mode === "direct" && !d.hls, `episode plays direct (${d.mode}, ${d.container})`);
const r = await api(d.url, { headers: { range: "bytes=0-1023" } });
ok(r.status() === 206 && (await r.body()).length === 1024, `direct stream honours Range (${r.status()})`);
const t = await info(movie.id, { forceTranscode: true });
ok(t.mode === "transcode" && t.hls, `forced transcode gives HLS (${t.mode})`);
const master = await (await api(t.url)).text();
ok(master.includes("/api/v1/stream/") && !/api_key=/i.test(master), "HLS playlist rewritten to /api/v1/stream, no api key");
const variant = master.split("\n").find((l) => l && !l.startsWith("#"));
const vtext = await (await api(new URL(variant, base + t.url).pathname + new URL(variant, base + t.url).search)).text();
const seg = vtext.split("\n").find((l) => l && !l.startsWith("#"));
const segRes = await api(new URL(seg, new URL(variant, base + t.url)).pathname + new URL(seg, new URL(variant, base + t.url)).search, { timeout: 120000 });
ok(segRes.ok() && (await segRes.body()).length > 10000, `first transcoded segment served (${segRes.status()})`);
const m = await info(movie.id);
const sub = m.subtitles?.[0];
ok(!!sub, `subtitle track listed (${sub?.title})`);
if (sub) { const v = await (await api(sub.url)).text(); ok(v.replace(/^\uFEFF/, "").startsWith("WEBVTT") && v.includes("Obelisk subtitle test"), "subtitle served as WebVTT"); }
for (const [event, positionSec] of [["start", 0], ["progress", 300], ["stopped", 300]]) await api("/api/v1/playback/progress", { method: "POST", data: { event, itemId: ep.id, mediaSourceId: d.mediaSourceId, playSessionId: d.playSessionId, positionSec } });
const again = await info(ep.id);
ok(Math.round(again.startSec) === 300, `resume position synced with Jellyfin (${again.startSec}s)`);
const a = await info(track.id);
const ar = await api(a.url, { headers: { range: "bytes=0-4095" } });
ok(ar.status() === 206 || ar.ok(), `music track streams (${a.mode}, ${ar.status()})`);

for (const [label, dev] of [["desktop", {}], ["phone", devices["Pixel 7"]]]) {
  const c = await browser.newContext({ ...dev, baseURL: base });
  await c.addCookies([cookie]);
  const p = await c.newPage();
  await p.goto("/library");
  await p.waitForLoadState("networkidle");
  ok(await p.getByText("Big Buck Bunny").first().isVisible().catch(() => false), `${label}: library grid shows the movie`);
  await p.screenshot({ path: `/tmp/obelisk-m4-${label}-library.png` });
  await p.goto(`/watch/${ep.id}`);
  const src = await p.waitForFunction(() => document.querySelector("video")?.currentSrc || document.querySelector("video")?.src, null, { timeout: 20000 }).then((h) => h.jsonValue()).catch(() => "");
  ok(String(src).includes("/api/v1/stream/") || String(src).startsWith("blob:"), `${label}: player loads a stream`);
  await p.screenshot({ path: `/tmp/obelisk-m4-${label}-player.png` });
  await c.close();
}
// Music bar + Media Session (desktop)
const c = await browser.newContext({ baseURL: base });
await c.addCookies([cookie]);
const p = await c.newPage();
await p.goto(`/item/${track.id}`);
await p.waitForLoadState("networkidle");
const play = p.getByRole("button", { name: /^play/i }).first();
if (await play.isVisible().catch(() => false)) await play.click();
await p.waitForTimeout(3000);
const ms = await p.evaluate(() => navigator.mediaSession?.metadata?.title ?? null);
ok(!!ms, `music bar sets Media Session metadata (${ms})`);
await p.screenshot({ path: "/tmp/obelisk-m4-musicbar.png" });
await browser.close();
