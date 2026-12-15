// Import drop folder (/data/import/{movies,tv,music}): purchases, public-domain works, Ari's own library.
// Movies/TV: anything named "Title (Year)" that Radarr/Sonarr don't know yet is looked up and added
// (monitored, no search), then a manual import in copy mode imports it, which hardlinks (same inode)
// into /data/media. Music goes through beets (MusicBrainz tags, ReplayGain, art) and moves into the library.
import fs from "node:fs";
import { arr, getSetting, setSetting } from "@obelisk/backends";
import { importMusicDir, refreshLibrary } from "./discs.ts";
import { log } from "./util.ts";

const entries = (d: string) => { try { return fs.readdirSync(d).filter((f) => !f.startsWith(".")); } catch { return []; } };
const lastScan: Record<string, string> = {};
const signature = (d: string) => entries(d).map((f) => { try { return `${f}:${fs.statSync(`${d}/${f}`).mtimeMs}`; } catch { return f; } }).join("|");
const seen = new Set<string>();

/** "Night of the Living Dead (1968)" / "Show.Name.2019" → {title, year} */
export function parseName(name: string): { title: string; year?: number } {
  const base = name.replace(/\.[a-z0-9]{2,4}$/i, "");
  const m = /^(.*?)[ ._(\[]+((?:19|20)\d{2})(?:[)\]]|[ ._]|$)/.exec(base);
  const title = (m ? m[1] : base).replace(/[._]+/g, " ").replace(/\s+S\d{1,2}(E\d+)?.*$/i, "").trim();
  return { title, year: m ? Number(m[2]) : undefined };
}

async function profileFor(app: "radarr" | "sonarr"): Promise<{ profileId: number; root: string }> {
  const q = getSetting<Record<string, { profileId?: number }>>("quality", {})[app];
  const profiles = await arr<{ id: number }[]>(app, "GET", "qualityprofile");
  const roots = await arr<{ path: string }[]>(app, "GET", "rootfolder");
  return { profileId: profiles.find((p) => p.id === q?.profileId)?.id ?? profiles[0].id, root: roots[0].path };
}

async function ensureKnown(app: "radarr" | "sonarr", name: string) {
  const key = `${app}:${name}`;
  if (seen.has(key)) return;
  const { title, year } = parseName(name);
  if (!title) return;
  const existing = await arr<{ title: string; year: number }[]>(app, "GET", app === "radarr" ? "movie" : "series");
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (existing.some((e) => norm(e.title) === norm(title) && (!year || e.year === year))) { seen.add(key); return; }
  const found = await arr<Record<string, any>[]>(app, "GET", app === "radarr" ? "movie/lookup" : "series/lookup", { query: { term: year ? `${title} ${year}` : title } });
  const pick = found.find((f) => norm(f.title) === norm(title) && (!year || f.year === year)) ?? (year ? found.find((f) => f.year === year) : undefined);
  if (!pick) { log("import: no match for", app, name); seen.add(key); return; }
  const { profileId, root } = await profileFor(app);
  const body = app === "radarr"
    ? { ...pick, qualityProfileId: profileId, rootFolderPath: root, monitored: true, minimumAvailability: "released", addOptions: { searchForMovie: false } }
    : { ...pick, qualityProfileId: profileId, rootFolderPath: root, monitored: true, seasonFolder: true, addOptions: { searchForMissingEpisodes: false, monitor: "all" } };
  await arr(app, "POST", app === "radarr" ? "movie" : "series", { body });
  log("import: added", app, pick.title, pick.year);
  seen.add(key);
}

interface Candidate { path: string; movie?: { id: number }; series?: { id: number }; episodes?: { id: number }[]; quality: unknown; languages: unknown; releaseGroup?: string; rejections?: { reason: string }[] }

/** Manual import in "copy" mode: Radarr/Sonarr hardlink when source and library share a filesystem. */
async function manualImport(app: "radarr" | "sonarr", dir: string): Promise<number> {
  const cands = await arr<Candidate[]>(app, "GET", "manualimport", { query: { folder: dir, filterExistingFiles: true } });
  const done = new Set(getSetting<string[]>(`imports.done.${app}`, []));
  const files = cands.filter((c) => !c.rejections?.length && !done.has(c.path) && (app === "radarr" ? c.movie : c.series && c.episodes?.length)).map((c) =>
    app === "radarr"
      ? { path: c.path, movieId: c.movie!.id, quality: c.quality, languages: c.languages, releaseGroup: c.releaseGroup ?? "" }
      : { path: c.path, seriesId: c.series!.id, episodeIds: c.episodes!.map((e) => e.id), quality: c.quality, languages: c.languages, releaseGroup: c.releaseGroup ?? "" });
  for (const c of cands) if (c.rejections?.length && !done.has(c.path)) log("import rejected", app, c.path, c.rejections.map((r) => r.reason).join("; "));
  if (!files.length) return 0;
  await arr(app, "POST", "command", { body: { name: "ManualImport", files, importMode: "copy" } });
  setSetting(`imports.done.${app}`, [...done, ...files.map((f) => f.path)].slice(-5000));
  return files.length;
}

export async function scanImports() {
  for (const [dir, app] of [["/data/import/movies", "radarr"], ["/data/import/tv", "sonarr"]] as const) {
    const sig = signature(dir);
    if (!sig || sig === lastScan[dir]) continue;
    lastScan[dir] = sig;
    try {
      for (const e of entries(dir)) await ensureKnown(app, e).catch((err) => log("import add", e, (err as Error).message));
      const n = await manualImport(app, dir);
      if (n) { log("import", app, n, "file(s)"); setTimeout(() => void refreshLibrary("import"), 30_000); }
    } catch (e) { log("import scan", app, (e as Error).message); }
  }
  const m = "/data/import/music";
  const sig = signature(m);
  if (sig && sig !== lastScan[m]) {
    lastScan[m] = sig;
    await importMusicDir(m, "import");
    await refreshLibrary("import");
  }
}
