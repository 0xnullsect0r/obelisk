// Disc ingest around ARM: drive state from udev events + ARM's job DB, auto/manual mode, post-processing
// of finished rips into the library, and the Review queue for anything ARM couldn't identify.
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { hostd, jf, openDb, getSetting, setSetting } from "@obelisk/backends";
import { APPDATA, log } from "./util.ts";
import { emit } from "./events.ts";

export interface Drive { id: string; name: string; state: string; media?: string; label?: string; title?: string; progress?: number; armJobId?: number; updatedAt: number }
const DRIVE_NAMES: Record<string, string> = { drive0: "Apple SuperDrive" };
const VIDEO = /\.(mkv|mp4|m4v|avi)$/i;
const AUDIO_DIR_MIN_AGE_MS = 60_000;

export const autoArchive = () => getSetting<boolean>("discs.autoArchive", true);
export function setAutoArchive(on: boolean) { setSetting("discs.autoArchive", on); emitDrives(); }

function upsertDrive(d: Partial<Drive> & { id: string }) {
  const db = openDb();
  const cur = db.prepare("SELECT * FROM drives WHERE id = ?").get(d.id) as Record<string, unknown> | undefined;
  const next = { dev: null, model: DRIVE_NAMES[d.id] ?? d.id, state: "empty", media: null, label: null, arm_job_id: null, progress: null, ...(cur ?? {}),
    ...(d.state !== undefined ? { state: d.state } : {}), ...(d.media !== undefined ? { media: d.media } : {}), ...(d.label !== undefined ? { label: d.label } : {}),
    ...(d.armJobId !== undefined ? { arm_job_id: d.armJobId } : {}), ...(d.progress !== undefined ? { progress: d.progress } : {}) };
  db.prepare(`INSERT INTO drives (id, dev, model, state, media, label, arm_job_id, progress, updated_at) VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET dev=excluded.dev, model=excluded.model, state=excluded.state, media=excluded.media, label=excluded.label,
    arm_job_id=excluded.arm_job_id, progress=excluded.progress, updated_at=excluded.updated_at`)
    .run(d.id, next.dev as string | null, next.model as string, next.state as string, next.media as string | null, next.label as string | null, next.arm_job_id as number | null, next.progress as number | null, Date.now());
}

export function drives(): Drive[] {
  const rows = openDb().prepare("SELECT * FROM drives ORDER BY id").all() as Record<string, any>[];
  if (!rows.length) return [{ id: "drive0", name: DRIVE_NAMES.drive0, state: "empty", updatedAt: Date.now() }];
  return rows.map((r) => ({ id: r.id, name: r.model ?? r.id, state: r.state, media: r.media ?? undefined, label: r.label ?? undefined,
    progress: r.progress ?? undefined, armJobId: r.arm_job_id ?? undefined, title: armTitle(r.arm_job_id) ?? undefined, updatedAt: r.updated_at }));
}
function emitDrives() { emit("discs", { drives: drives(), autoArchive: autoArchive() }); }

// --- udev → disc agent -----------------------------------------------------------------------------------
export interface DiscEvent { dev: string; media: string; label?: string; audioTracks?: string; dvd?: number; serial?: string }
export async function onDiscEvent(e: DiscEvent) {
  const id = "drive0";                       // single drive in v1 (SuperDrive); sr0 SATA is a stretch goal
  if (e.media !== "1") {
    const cur = drives().find((d) => d.id === id);
    if (cur && (cur.state === "ripping" || cur.state === "transcoding")) return;   // ARM ejects at the end; keep job state
    upsertDrive({ id, state: "empty", media: null as unknown as string, label: null as unknown as string, progress: null as unknown as number });
    emitDrives();
    return;
  }
  const media = Number(e.audioTracks) > 0 ? "cd" : e.dvd ? "dvd" : "data";
  upsertDrive({ id, state: "loaded", media, label: e.label || undefined });
  emitDrives();
  log(`disc inserted: ${media} ${e.label ?? ""} auto=${autoArchive()}`);
  if (autoArchive() && media !== "data") await importDisc(id);
}

export async function importDisc(id: string) {
  const d = drives().find((x) => x.id === id);
  if (!d || d.state === "empty") throw new Error("no disc in drive");
  if (d.state === "ripping" || d.state === "transcoding") throw new Error("already ripping");
  // ARM's newest job id before this rip: the first job above it is ours (ARM stores local-time timestamps,
  // so matching by start time against UTC missed every job).
  let baseline = 0;
  try { baseline = Number((arm()?.prepare("SELECT max(job_id) AS m FROM job").get() as { m?: number } | undefined)?.m ?? 0); } catch { /* no ARM db yet */ }
  setSetting(`discs.baseline.${id}`, baseline);
  await hostd("POST", "/arm/rip", { drive: id });
  // Forget the previous job, or pollArm would read its final status and end this rip at once.
  upsertDrive({ id, state: "ripping", progress: 0, armJobId: null as unknown as number });
  openDb().prepare("INSERT INTO disc_history (drive_id, kind, label, status, started_at) VALUES (?, ?, ?, 'ripping', ?)").run(id, d.media ?? null, d.label ?? null, Date.now());
  emitDrives();
}
export async function ejectDisc(id: string) { await hostd("POST", "/eject", { drive: id }); }

// --- ARM job DB (read-only) ------------------------------------------------------------------------------
let armDb: DatabaseSync | null = null;
// Only the columns we use: ARM's job table also holds 64-bit hashes that node:sqlite refuses to read as numbers.
const JOB_COLS = "job_id, status, stage, title, title_manual, year, logfile, errors, video_type, hasnicetitle, disctype, label";
function arm(): DatabaseSync | null {
  const file = path.join(APPDATA, "arm/home/db/arm.db");
  if (!armDb && fs.existsSync(file)) armDb = new DatabaseSync(file, { readOnly: true });
  return armDb;
}
function armJob(jobId?: number | null): Record<string, any> | undefined {
  try { return jobId ? arm()?.prepare(`SELECT ${JOB_COLS} FROM job WHERE job_id = ?`).get(jobId) as Record<string, any> | undefined : undefined; } catch { return undefined; }
}
function armTitle(jobId?: number | null): string | undefined {
  const j = armJob(jobId);
  return j ? [j.title_manual || j.title, j.year].filter(Boolean).join(" ") || undefined : undefined;
}
export function armLogTail(id: string, lines = 200): string[] {
  const d = drives().find((x) => x.id === id);
  const j = armJob(d?.armJobId) ?? (() => { try { return arm()?.prepare(`SELECT ${JOB_COLS} FROM job ORDER BY job_id DESC LIMIT 1`).get() as Record<string, any>; } catch { return undefined; } })();
  if (!j?.logfile) return [];
  const text = (() => { try { return fs.readFileSync(path.join(APPDATA, "arm/home/logs", path.basename(j.logfile)), "utf8"); } catch { return ""; } })();
  return text.split("\n").slice(-lines);
}

/** Poll ARM: attach the newest job to a ripping drive and mirror its status/progress. */
export async function pollArm() {
  const db = arm();
  if (!db) return;
  for (const d of drives()) {
    if (d.state !== "ripping" && d.state !== "transcoding") continue;
    let j: Record<string, any> | undefined;
    try { j = (d.armJobId ? armJob(d.armJobId) : db.prepare(`SELECT ${JOB_COLS} FROM job WHERE job_id > ? ORDER BY job_id ASC LIMIT 1`).get(getSetting<number>(`discs.baseline.${d.id}`, 0))) as Record<string, any> | undefined; } catch { j = undefined; }
    if (!j) continue;
    const status = String(j.status ?? "").toLowerCase();
    const state = /success|complete/.test(status) ? "done" : /fail|error/.test(status) ? "error" : /transcod/.test(status) ? "transcoding" : "ripping";
    const progress = typeof j.progress === "number" ? j.progress / 100 : undefined;
    if (state !== d.state || j.job_id !== d.armJobId || progress !== d.progress) {
      upsertDrive({ id: d.id, state, armJobId: j.job_id, progress });
      emitDrives();
    }
    if (state === "done" || state === "error") {
      openDb().prepare("UPDATE disc_history SET status = ?, arm_job_id = ?, title = ?, error = ?, finished_at = ? WHERE drive_id = ? AND finished_at IS NULL")
        .run(state, j.job_id, armTitle(j.job_id) ?? null, state === "error" ? String(j.errors ?? status) : null, Date.now(), d.id);
      if (state === "done") await postProcess().catch((e) => log("postprocess", e));
      upsertDrive({ id: d.id, state: "empty", media: null as unknown as string, label: null as unknown as string, progress: null as unknown as number });
      emitDrives();
    }
  }
}

// --- post-processing -------------------------------------------------------------------------------------
function move(src: string, dst: string) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  if (fs.existsSync(dst)) throw new Error(`exists: ${dst}`);
  try { fs.renameSync(src, dst); } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EXDEV") throw e;
    fs.copyFileSync(src, dst); fs.unlinkSync(src);
  }
}
function walk(dir: string, out: string[] = []): string[] {
  for (const e of (() => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } })()) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
function addReview(source: string, p: string, kind: string, guess?: string) {
  openDb().prepare("INSERT OR IGNORE INTO review_items (source, path, kind, guess, created_at) VALUES (?, ?, ?, ?, ?)").run(source, p, kind, guess ?? null, Date.now());
}
const niceTitle = /^(.+?) \((\d{4})\)$/;

export async function postProcess() {
  // DVD rips: ARM writes COMPLETED_PATH/<type>/<Title (Year)>/<file>. Identified movies go straight in.
  for (const f of walk("/data/import/dvd").filter((x) => VIDEO.test(x) && Date.now() - fs.statSync(x).mtimeMs > 30_000)) {
    const dir = path.basename(path.dirname(f));
    const m = niceTitle.exec(dir);
    if (m && /\/movies\//.test(f)) {
      const dst = `/data/media/movies/${dir}/${dir}${path.extname(f)}`;
      try { move(f, dst); log("dvd → library", dst); } catch (e) { addReview("dvd", f, "movie", dir); log("dvd move failed", (e as Error).message); }
    } else addReview("dvd", f, /\/tv\//.test(f) ? "tv" : "movie", m ? dir : undefined);
  }
  // CD rips: abcde wrote /data/import/cd/<Artist>/<Album>/. beets tags + moves matched albums into the library.
  await importMusicDir("/data/import/cd", "cd");
  await refreshLibrary("disc");
}

export async function importMusicDir(root: string, source: string, inPlace = false) {
  const albums = new Set(walk(root).filter((x) => /\.(flac|mp3|m4a|ogg|opus|wav)$/i.test(x) && Date.now() - fs.statSync(x).mtimeMs > AUDIO_DIR_MIN_AGE_MS).map((x) => path.dirname(x)));
  const pending = new Set((openDb().prepare("SELECT path FROM review_items WHERE status = 'pending'").all() as { path: string }[]).map((r) => r.path));
  for (const a of albums) {
    if (pending.has(a)) continue;   // already waiting for a name in Review: don't ask MusicBrainz again every 5 minutes
    try { await hostd("POST", "/beets/import", { path: a, inPlace }, 3_600_000); } catch (e) { log("beets", a, (e as Error).message); }
    if (!inPlace && fs.existsSync(a) && fs.readdirSync(a).some((x) => /\.(flac|mp3|m4a|ogg|opus|wav)$/i.test(x))) addReview(source, a, "music", path.relative(root, a));
  }
  if (!inPlace) pruneEmpty(root);
}

/** Remove folders left empty under an import/rip root after their files moved into the library (root itself stays). */
export function pruneEmpty(root: string) {
  const visit = (dir: string): boolean => {
    let empty = true;
    for (const e of (() => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } })()) {
      const p = path.join(dir, e.name);
      // Only folders untouched for 10 minutes: a rip in progress may have just created an empty one.
      if (e.isDirectory() && visit(p) && Date.now() - fs.statSync(p).mtimeMs > 600_000) { try { fs.rmdirSync(p); } catch { empty = false; } }
      else if (e.isDirectory()) empty = false;
      else empty = false;
    }
    return empty;
  };
  visit(root);
}

export async function refreshLibrary(reason: string) {
  try { await jf("POST", "/Library/Refresh", {}, "admin"); } catch (e) { log("jellyfin refresh", (e as Error).message); }
  emit("library", { reason });
}

// --- Review --------------------------------------------------------------------------------------------
export function reviewItems() {
  return openDb().prepare("SELECT id, source, path, kind, guess, created_at AS createdAt FROM review_items WHERE status = 'pending' ORDER BY id").all()
    .map((r: any) => ({ ...r, name: path.basename(r.path) }));
}
const clean = (s: string) => { const c = s.replace(/[\\/:*?"<>|\x00-\x1f]/g, "").replace(/\s+/g, " ").trim().slice(0, 120); return /^\.+$/.test(c) ? "" : c; };
export async function resolveReview(id: number, b: { type: string; title: string; year?: number; season?: number; episode?: number; artist?: string }) {
  const r = openDb().prepare("SELECT * FROM review_items WHERE id = ? AND status = 'pending'").get(id) as Record<string, any> | undefined;
  if (!r) throw new Error("not found");
  const title = clean(b.title ?? "");
  if (!title) throw new Error("title required");
  const yr = b.year ? ` (${Number(b.year)})` : "";
  if (b.type === "movie") move(r.path, `/data/media/movies/${title}${yr}/${title}${yr}${path.extname(r.path)}`);
  else if (b.type === "tv") {
    const s = String(Number(b.season ?? 1)).padStart(2, "0"), e = String(Number(b.episode ?? 1)).padStart(2, "0");
    move(r.path, `/data/media/tv/${title}${yr}/Season ${s}/${title} - S${s}E${e}${path.extname(r.path)}`);
  } else if (b.type === "music") {
    const artist = clean(b.artist ?? "") || "Unknown Artist";
    await hostd("POST", "/beets/import-asis", { path: r.path, artist, album: title, year: b.year ? Number(b.year) : undefined }, 3_600_000);
  } else throw new Error("bad type");
  openDb().prepare("UPDATE review_items SET status = 'resolved', resolved_at = ? WHERE id = ?").run(Date.now(), id);
  await refreshLibrary("review");
}

export function history() {
  return openDb().prepare("SELECT id, drive_id AS driveId, kind, label, title, status, error, started_at AS startedAt, finished_at AS finishedAt FROM disc_history ORDER BY id DESC LIMIT 100").all();
}
