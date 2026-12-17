// Offline copies for the Android app: original file or a Jellyfin server-side transcode, cached on
// /scratch/offline and processed one at a time (the CPU is the constraint).
import fs from "node:fs";
import { spawn } from "node:child_process";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { backends, jellyfin, jellyfinOwner, openDb } from "@obelisk/backends";
import { emit } from "./events.ts";
import { log } from "./util.ts";

export const OFFLINE_DIR = process.env.OFFLINE_DIR ?? "/scratch/offline";
const PROFILES: Record<string, { ext: string; path: (id: string) => string; query: Record<string, string> }> = {
  original: { ext: "", path: (id) => `/Items/${id}/Download`, query: {} },
  "720p": { ext: "mkv", path: (id) => `/Videos/${id}/stream.mkv`, query: { VideoCodec: "h264", AudioCodec: "aac", MaxHeight: "720", VideoBitrate: "2500000", AudioBitrate: "160000", AudioChannels: "2", static: "false" } },
  "1080p": { ext: "mkv", path: (id) => `/Videos/${id}/stream.mkv`, query: { VideoCodec: "h264", AudioCodec: "aac", MaxHeight: "1080", VideoBitrate: "5000000", AudioBitrate: "192000", AudioChannels: "2", static: "false" } },
  "music-opus": { ext: "ogg", path: (id) => `/Audio/${id}/stream.ogg`, query: { AudioCodec: "opus", AudioBitrate: "128000", static: "false" } },
  "music-aac": { ext: "m4a", path: (id) => `/Audio/${id}/stream.m4a`, query: { AudioCodec: "aac", AudioBitrate: "192000", static: "false" } },
};
const MAX_CACHE_BYTES = Number(process.env.OFFLINE_CACHE_BYTES ?? 100 * 1024 ** 3);

export function enqueueOffline(itemId: string, profile: string): number {
  if (!/^[a-f0-9]{32}$/i.test(itemId)) throw new Error("bad itemId");
  if (!PROFILES[profile]) throw new Error("bad profile");
  const db = openDb();
  const dup = db.prepare("SELECT id FROM jobs WHERE kind = 'offline' AND input = ? AND status IN ('queued','running','done')").get(JSON.stringify({ itemId, profile })) as { id: number } | undefined;
  if (dup) return dup.id;
  const r = db.prepare("INSERT INTO jobs (kind, status, input, created_at) VALUES ('offline', 'queued', ?, ?)").run(JSON.stringify({ itemId, profile }), Date.now());
  void drain();
  return Number(r.lastInsertRowid);
}
export function offlineJob(id: number) {
  const j = openDb().prepare("SELECT * FROM jobs WHERE id = ? AND kind = 'offline'").get(id) as Record<string, any> | undefined;
  if (!j) return null;
  const res = j.result ? JSON.parse(j.result) : {};
  return { status: j.status, progress: res.progress ?? (j.status === "done" ? 1 : 0), file: res.file, size: res.size, error: j.error ?? undefined };
}

/** Jellyfin's live transcodes are written as a stream: fragmented MP4 / MKV without cues, so players can't seek
 * or know the length. A lossless remux (-c copy) writes the index (and moves the MP4 index to the front). */
function remux(src: string, dst: string, ext: string): Promise<void> {
  const args = ["-v", "error", "-y", "-i", src, "-map", "0", "-c", "copy", ...(ext === "m4a" || ext === "mp4" ? ["-movflags", "+faststart"] : []), "-f", ext === "m4a" ? "ipod" : ext === "mkv" ? "matroska" : ext === "ogg" ? "ogg" : ext, dst + ".remux"];
  return new Promise((resolve, reject) => {
    const ff = spawn("ffmpeg", args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    ff.stderr.on("data", (c) => { err += c; });
    ff.on("error", reject);
    ff.on("close", (code) => {
      if (code === 0) { fs.renameSync(dst + ".remux", dst); fs.unlinkSync(src); resolve(); }
      else { fs.rmSync(dst + ".remux", { force: true }); reject(new Error(`remux failed: ${err.slice(-200)}`)); }
    });
  });
}

let draining = false;
async function drain() {
  if (draining) return;
  draining = true;
  try {
    const db = openDb();
    for (;;) {
      const j = db.prepare("SELECT * FROM jobs WHERE kind = 'offline' AND status = 'queued' ORDER BY id LIMIT 1").get() as Record<string, any> | undefined;
      if (!j) break;
      db.prepare("UPDATE jobs SET status = 'running', started_at = ? WHERE id = ?").run(Date.now(), j.id);
      try {
        const { itemId, profile } = JSON.parse(j.input);
        const p = PROFILES[profile];
        const owner = await jellyfinOwner();
        const url = new URL(backends.jellyfin().url + p.path(itemId));
        for (const [k, v] of Object.entries(p.query)) url.searchParams.set(k, v);
        if (p.ext) url.searchParams.set("MediaSourceId", itemId);
        const res = await fetch(url, { headers: jellyfin(owner.AccessToken).headers });
        if (!res.ok || !res.body) throw new Error(`jellyfin ${res.status}`);
        const ext = p.ext || (/filename="?[^"]*\.([a-z0-9]+)"?/i.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "bin");
        fs.mkdirSync(OFFLINE_DIR, { recursive: true });
        const file = `${OFFLINE_DIR}/${j.id}.${ext}`;
        const total = Number(res.headers.get("content-length") ?? 0);
        let done = 0, lastEmit = 0;
        const body = Readable.fromWeb(res.body as any);
        body.on("data", (c: Buffer) => {
          done += c.length;
          if (total && Date.now() - lastEmit > 2000) { lastEmit = Date.now(); db.prepare("UPDATE jobs SET result = ? WHERE id = ?").run(JSON.stringify({ progress: done / total }), j.id); }
        });
        await pipeline(body, fs.createWriteStream(file + ".part"));
        if (p.ext) await remux(file + ".part", file, ext);   // live transcodes arrive without a seek index
        else fs.renameSync(file + ".part", file);
        const size = fs.statSync(file).size;
        db.prepare("UPDATE jobs SET status = 'done', finished_at = ?, result = ? WHERE id = ?").run(Date.now(), JSON.stringify({ progress: 1, file: `${j.id}.${ext}`, size }), j.id);
        emit("job", { id: j.id, kind: "offline", status: "done" });
        prune();
      } catch (e) {
        log("offline", j.id, (e as Error).message);
        db.prepare("UPDATE jobs SET status = 'failed', finished_at = ?, error = ? WHERE id = ?").run(Date.now(), (e as Error).message.slice(0, 300), j.id);
        emit("job", { id: j.id, kind: "offline", status: "failed" });
      }
    }
  } finally { draining = false; }
}

/** Keep the cache under its cap, oldest first. Jobs whose file is gone are marked expired. */
function prune() {
  const files = fs.readdirSync(OFFLINE_DIR).filter((f) => !f.endsWith(".part") && !f.endsWith(".remux")).map((f) => ({ f, s: fs.statSync(`${OFFLINE_DIR}/${f}`) })).sort((a, b) => a.s.mtimeMs - b.s.mtimeMs);
  let total = files.reduce((n, x) => n + x.s.size, 0);
  for (const x of files) {
    if (total <= MAX_CACHE_BYTES) break;
    fs.unlinkSync(`${OFFLINE_DIR}/${x.f}`); total -= x.s.size;
    openDb().prepare("UPDATE jobs SET status = 'expired' WHERE id = ?").run(Number(x.f.split(".")[0]));
  }
}
export const resumeOffline = () => { openDb().prepare("UPDATE jobs SET status = 'queued' WHERE kind = 'offline' AND status = 'running'").run(); void drain(); };
