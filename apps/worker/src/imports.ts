// Import drop folder (/data/import/{movies,tv,music}): purchases, public-domain works, Ari's own library.
// Movies/TV go through Radarr/Sonarr "downloaded scan" in Copy mode, which hardlinks (same inode) into
// /data/media. Music goes through beets (MusicBrainz tags, ReplayGain, art) and moves into the library.
import fs from "node:fs";
import { arr } from "@obelisk/backends";
import { importMusicDir, refreshLibrary } from "./discs.ts";
import { log } from "./util.ts";

const nonEmpty = (d: string) => { try { return fs.readdirSync(d).some((f) => !f.startsWith(".")); } catch { return false; } };
const lastScan: Record<string, string> = {};
const signature = (d: string) => { try { return fs.readdirSync(d).map((f) => `${f}:${fs.statSync(`${d}/${f}`).mtimeMs}`).join("|"); } catch { return ""; } };

export async function scanImports() {
  for (const [dir, app, cmd] of [["/data/import/movies", "radarr", "DownloadedMoviesScan"], ["/data/import/tv", "sonarr", "DownloadedEpisodesScan"]] as const) {
    const sig = signature(dir);
    if (!nonEmpty(dir) || sig === lastScan[dir]) continue;
    lastScan[dir] = sig;
    try { await arr(app, "POST", "command", { body: { name: cmd, path: dir, importMode: "Copy" } }); log("import scan", app); }
    catch (e) { log("import scan", app, (e as Error).message); }
  }
  const m = "/data/import/music";
  const sig = signature(m);
  if (nonEmpty(m) && sig !== lastScan[m]) {
    lastScan[m] = sig;
    await importMusicDir(m, "import");
    await refreshLibrary("import");
  }
}
