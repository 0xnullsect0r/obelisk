// M5 live acceptance: Discover → Get (movie, show, album), downloads feed with live progress + VPN state,
// manual "pick release". Uses the legal Internet Archive indexer, added through Settings → Sources for
// the test and removed again afterwards (Obelisk ships with no indexers).
// OBELISK_SESSION=<sid> node apps/web/e2e/live/m5-live.mjs <base>
const base = process.argv[2];
const H = { cookie: `__Host-obelisk=${process.env.OBELISK_SESSION}`, origin: base, "content-type": "application/json" };
const api = async (p, o = {}) => { const r = await fetch(base + p, { ...o, headers: { ...H, ...(o.headers ?? {}) } }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { status: r.status, j }; };
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); if (!c) process.exitCode = 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const created = { indexer: null, movie: null, series: null, artist: null };

const list = await api("/api/v1/settings/sources");
let ia = (list.j.indexers ?? []).find((i) => i.definition === "internetarchive");
if (!ia) { const idx = await api("/api/v1/settings/sources", { method: "POST", body: JSON.stringify({ definition: "internetarchive", name: "Internet Archive (M5 test)" }) }); ia = idx.j; }
ok(!!ia?.id, `Sources: Internet Archive indexer present (id ${ia?.id})`);
created.indexer = ia?.id;

const pick = async (kind, q, match) => { const r = await api(`/api/v1/discover/search?kind=${kind}&q=${encodeURIComponent(q)}`); return (r.j.items ?? []).find(match) ?? r.j.items?.[0]; };
const movie = await pick("movie", "Night of the Living Dead 1968", (i) => i.year === 1968);
ok(!!movie, `Discover finds the 1968 film (${movie?.title} ${movie?.year}, ${movie?.status})`);
const g1 = await api("/api/v1/discover/get", { method: "POST", body: JSON.stringify({ kind: movie.kind ?? "movie", foreignId: String(movie.foreignId) }) });
ok(g1.status === 201 || g1.status === 409, `Get movie → Radarr entry (${g1.status})`);
const show = await pick("tv", "The Life of Riley", () => true);
const g2 = show?.status === "in-library" || show?.inLibrary ? { status: 201, j: "already" } : await api("/api/v1/discover/get", { method: "POST", body: JSON.stringify({ kind: show.kind ?? "tv", foreignId: String(show.foreignId) }) });
const show2 = await pick("tv", "Dragnet 1951", () => true);
const g2b = await api("/api/v1/discover/get", { method: "POST", body: JSON.stringify({ kind: show2.kind ?? "tv", foreignId: String(show2.foreignId) }) });
ok(g2b.status === 201 || g2b.status === 409, `Get show → Sonarr entry (${show2?.title}, ${g2b.status})`);
const album = await pick("music", "Chopin Nocturnes Rubinstein", (i) => i.kind === "album");
const g3 = await api("/api/v1/discover/get", { method: "POST", body: JSON.stringify({ kind: album?.kind ?? "album", foreignId: String(album?.foreignId) }) });
ok(g3.status === 201 || g3.status === 409, `Get album → Lidarr entry (${album?.title}, ${g3.status} ${typeof g3.j === "string" ? g3.j.slice(0, 120) : JSON.stringify(g3.j).slice(0, 120)})`);
const again = await pick("movie", "Night of the Living Dead 1968", (i) => i.year === 1968);
ok(again?.status && again.status !== "none", `badge after Get: ${again?.status}`);

// Manual "pick release"
const radarrId = g1.j?.id ?? g1.j?.arrId ?? again?.arrId ?? again?.id ?? Number(process.env.RADARR_ID);
const rel = await api(`/api/v1/downloads/radarr/${radarrId}/releases`);
const releases = Array.isArray(rel.j?.items) ? rel.j.items : [];
ok(rel.status === 200 && releases.length > 0, `pick release lists ${releases.length} release(s) from the indexer (${rel.status} ${rel.j?.error ?? ""})`);
const best = releases.filter((r) => !r.rejected).sort((a, b) => (a.size ?? 0) - (b.size ?? 0))[0] ?? releases[0];
if (best) { const gr = await api("/api/v1/downloads/radarr/releases/grab", { method: "POST", body: JSON.stringify({ guid: best.guid, indexerId: best.indexerId }) }); ok(gr.status === 201, `grabbed "${best.title}" (${gr.status})`); }

// Live downloads over SSE
let sawProgress = false, vpn = null;
const ac = new AbortController();
const ev = await fetch(base + "/api/v1/events", { headers: H, signal: ac.signal });
const reader = ev.body.getReader(); const dec = new TextDecoder(); let buf = ""; const t0 = Date.now();
while (Date.now() - t0 < 240000 && !sawProgress) {
  const { value, done } = await reader.read(); if (done) break;
  buf += dec.decode(value);
  for (const block of buf.split("\n\n").slice(0, -1)) {
    if (block.includes("event: downloads")) {
      const d = JSON.parse(block.split("\n").find((l) => l.startsWith("data: ")).slice(6));
      vpn = d.vpn;
      const it = d.items.find((i) => /night/i.test(i.title) && i.progress > 0);
      if (it) { sawProgress = true; console.log(`  live: ${it.title} ${(it.progress * 100).toFixed(1)}% ${it.status} ${Math.round(it.speedBps / 1024)} KiB/s`); }
    }
  }
  buf = buf.split("\n\n").slice(-1)[0];
}
ac.abort();
ok(sawProgress, "Downloads feed shows live progress over SSE");
ok(vpn && vpn.on === false && vpn.configured === true, `VPN state in feed: ${JSON.stringify(vpn)}`);
console.log(JSON.stringify({ created: { indexer: created.indexer, radarr: radarrId } }));
