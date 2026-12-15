// A tiny stand-in for Jellyfin, Radarr and the worker, for the Playwright suite. One port, path
// prefixes: / (Jellyfin), /radarr/api/v3/…, /worker/…  Never used outside tests.
import http from "node:http";

const PORT = Number(process.env.MOCK_PORT ?? 4599);
const MOVIE = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1";
const ALBUM = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb1";
const TRACK = "ccccccccccccccccccccccccccccccc1";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

const movie = { Id: MOVIE, Name: "Big Buck Bunny", Type: "Movie", ProductionYear: 2008, Overview: "A giant rabbit.", RunTimeTicks: 5960000000, ImageTags: { Primary: "t1" }, UserData: { PlaybackPositionTicks: 0, Played: false } };
const album = { Id: ALBUM, Name: "Public Domain Hits", Type: "MusicAlbum", AlbumArtist: "Various", ImageTags: { Primary: "t2" }, IsFolder: true, UserData: {} };
const track = { Id: TRACK, Name: "Maple Leaf Rag", Type: "Audio", AlbumId: ALBUM, Album: "Public Domain Hits", AlbumArtist: "Various", IndexNumber: 1, RunTimeTicks: 1800000000, ArtistItems: [{ Id: "d1", Name: "Scott Joplin" }], UserData: {} };
const items = { [MOVIE]: movie, [ALBUM]: album, [TRACK]: track };

const send = (res, status, body, type = "application/json") => {
  const b = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === "string" ? body : JSON.stringify(body));
  res.writeHead(status, { "content-type": type, "content-length": b.length });
  res.end(b);
};

function jellyfin(req, res, url) {
  const p = url.pathname;
  const auth = req.headers.authorization ?? "";
  if (p === "/Users/AuthenticateByName" && req.method === "POST") return send(res, 200, { AccessToken: "jf-owner-token", User: { Id: "owneruser0000000000000000000000a", Name: "owner" } });
  if (!auth.includes('Token="jf-owner-token"')) return send(res, 401, "unauthorized", "text/plain");
  if (p === "/UserItems/Resume" || p === "/Shows/NextUp") return send(res, 200, { Items: [], TotalRecordCount: 0 });
  if (p === "/Items/Latest") return send(res, 200, url.searchParams.get("IncludeItemTypes") === "Movie" ? [movie] : url.searchParams.get("IncludeItemTypes") === "MusicAlbum" ? [album] : []);
  if (p === "/Items") {
    const t = url.searchParams.get("IncludeItemTypes");
    const parent = url.searchParams.get("ParentId");
    const list = parent === ALBUM ? [track] : t === "Movie" ? [movie] : t === "MusicAlbum" ? [album] : [];
    return send(res, 200, { Items: list, TotalRecordCount: list.length });
  }
  let m = /^\/Items\/([0-9a-f]{32})$/.exec(p);
  if (m) return items[m[1]] ? send(res, 200, { ...items[m[1]], MediaSources: [{ Id: m[1], Container: "mkv", MediaStreams: [{ Index: 0, Type: "Video", Codec: "h264" }, { Index: 1, Type: "Audio", Codec: "ac3", DisplayTitle: "English AC3 5.1", IsDefault: true }, { Index: 2, Type: "Subtitle", Codec: "srt", DisplayTitle: "English", IsTextSubtitleStream: true }] }] }) : send(res, 404, "nope", "text/plain");
  m = /^\/Items\/([0-9a-f]{32})\/Images\/\w+$/.exec(p);
  if (m) return send(res, 200, PNG, "image/png");
  m = /^\/Items\/([0-9a-f]{32})\/PlaybackInfo$/.exec(p);
  if (m && req.method === "POST") {
    const id = m[1];
    if (id === TRACK) return send(res, 200, { PlaySessionId: "ps-audio", MediaSources: [{ Id: id, Container: "mp3", SupportsDirectPlay: true, SupportsDirectStream: true, RunTimeTicks: 1800000000, MediaStreams: [] }] });
    return send(res, 200, {
      PlaySessionId: "ps-video",
      MediaSources: [{
        Id: id, Container: "mkv", SupportsDirectPlay: false, SupportsDirectStream: true, RunTimeTicks: 5960000000,
        TranscodingUrl: `/videos/${id}/master.m3u8?DeviceId=obelisk&MediaSourceId=${id}&VideoCodec=h264&AudioCodec=aac&PlaySessionId=ps-video&ApiKey=jf-owner-token`,
        MediaStreams: [{ Index: 0, Type: "Video", Codec: "h264" }, { Index: 1, Type: "Audio", Codec: "ac3", DisplayTitle: "English AC3 5.1", IsDefault: true }, { Index: 2, Type: "Subtitle", Codec: "srt", DisplayTitle: "English", IsTextSubtitleStream: true }],
      }],
    });
  }
  m = /^\/videos\/([0-9a-f]{32})\/master\.m3u8$/i.exec(p);
  if (m) return send(res, 200, `#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1000000\nmain.m3u8?${url.searchParams}\n`, "application/vnd.apple.mpegurl");
  m = /^\/videos\/([0-9a-f]{32})\/main\.m3u8$/i.exec(p);
  if (m) return send(res, 200, "#EXTM3U\n#EXT-X-TARGETDURATION:3\n#EXTINF:3.0,\nhls1/main/0.ts?api_key=jf-owner-token\n#EXT-X-ENDLIST\n", "application/vnd.apple.mpegurl");
  if (/^\/videos\/[0-9a-f]{32}\/hls1\/main\/0\.ts$/i.test(p)) return send(res, 200, Buffer.alloc(188 * 10, 0x47), "video/mp2t");
  if (/^\/Videos\/[0-9a-f]{32}\/[0-9a-f]{32}\/Subtitles\/\d+\/0\/Stream\.vtt$/.test(p)) return send(res, 200, "WEBVTT\n\n00:00.000 --> 00:02.000\nHello\n", "text/vtt");
  if (/^\/Audio\/[0-9a-f]{32}\/stream/.test(p)) {
    const range = req.headers.range;
    const body = Buffer.alloc(1000, 1);
    if (range) {
      res.writeHead(206, { "content-type": "audio/mpeg", "content-range": "bytes 0-99/1000", "content-length": 100, "accept-ranges": "bytes" });
      return res.end(body.subarray(0, 100));
    }
    return send(res, 200, body, "audio/mpeg");
  }
  if (p.startsWith("/Sessions/Playing")) {
    res.writeHead(204);
    return res.end();
  }
  return send(res, 404, { error: `mock: no ${req.method} ${p}` });
}

const vpn = { on: false, configured: true, healthy: null };
const sseItem = { id: "h1", source: "qbit", title: "Night of the Living Dead (1968) [SSE]", kind: "movie", status: "downloading", progress: 0.42, sizeBytes: 1_400_000_000, speedBps: 2_500_000, etaSec: 300 };

function worker(req, res, p) {
  if (req.headers.authorization !== "Bearer e2e-internal-token") return send(res, 401, { error: "unauthorized" });
  if (p === "/events") {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
    const push = () => {
      res.write(`event: downloads\ndata: ${JSON.stringify({ items: [sseItem], vpn })}\n\n`);
      res.write(`event: discs\ndata: ${JSON.stringify({ drives: [{ id: "drive0", name: "SuperDrive", state: "empty", updatedAt: Date.now() }], autoArchive: false })}\n\n`);
    };
    push();
    const t = setInterval(push, 1000);
    req.on("close", () => clearInterval(t));
    return;
  }
  if (p === "/downloads") return send(res, 200, { items: [], vpn });
  if (p === "/discs") return send(res, 200, { drives: [{ id: "drive0", name: "SuperDrive", state: "empty", updatedAt: Date.now() }], autoArchive: false });
  if (p === "/discs/history" || p === "/review") return send(res, 200, { items: [] });
  if (p === "/status") return send(res, 200, { provision: [], services: [{ Service: "jellyfin", State: "running", Health: "healthy", Image: "jellyfin/jellyfin:10.11.11" }], vpn, disks: {}, snapraid: {}, version: "0.1.0" });
  return send(res, 404, { error: "not found" });
}

function radarr(req, res, p) {
  if (req.headers["x-api-key"] !== "e2e-radarr") return send(res, 401, { error: "unauthorized" });
  if (p === "/api/v3/movie/lookup") return send(res, 200, [{ tmdbId: 10378, title: "Big Buck Bunny", year: 2008, images: [] }]);
  if (p === "/api/v3/queue") return send(res, 200, { records: [] });
  if (p === "/api/v3/history") return send(res, 200, { records: [] });
  return send(res, 404, { error: "not found" });
}

http
  .createServer((req, res) => {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`);
    if (url.pathname === "/healthz") return send(res, 200, { ok: true });
    if (url.pathname.startsWith("/worker/")) return worker(req, res, url.pathname.slice(7));
    if (url.pathname.startsWith("/radarr/")) return radarr(req, res, url.pathname.slice(7));
    if (/^\/(sonarr|lidarr|prowlarr)\//.test(url.pathname)) return send(res, 200, url.pathname.endsWith("/history") ? { records: [] } : []);
    return jellyfin(req, res, url);
  })
  .listen(PORT, "127.0.0.1", () => console.log(`mock backend on ${PORT}`));
