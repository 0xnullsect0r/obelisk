// First-run provisioner: idempotent, re-runnable. Every step reads state first and only changes what
// differs, returning {changed}. A second run on a provisioned stack must report changed=false everywhere.
import fs from "node:fs";
import path from "node:path";
import { arr, bazarr, call, getSetting, hostd, jellyfin, jellyfinLogin, jf, qbit, openDb, setSetting, type ArrName } from "@obelisk/backends";
import { APPDATA, env, hookToken, log, readOr, retry, writeIfChanged } from "./util.ts";

export interface StepResult { step: string; status: "ok" | "error" | "skipped"; changed: boolean; detail?: string }
type Step = () => Promise<{ changed: boolean; detail?: string } | "skip">;

const WORKER_HOOK = (name: string) => `http://obelisk-worker:8090/hooks/${name}/${hookToken(name)}`;

// --- Jellyfin ----------------------------------------------------------------------------------------
async function jellyfinWizard() {
  // /System/Info/Public answers while Jellyfin is still starting (everything else 503s): wait for /health.
  await retry(async () => { if ((await call<string>(jellyfin(), "GET", "/health")) !== "Healthy") throw new Error("starting"); }, "jellyfin healthy");
  const info = await retry(() => call<{ StartupWizardCompleted: boolean }>(jellyfin(), "GET", "/System/Info/Public"), "jellyfin up");
  if (info.StartupWizardCompleted) return { changed: false };
  const ep = jellyfin();
  await call(ep, "POST", "/Startup/Configuration", { body: { UICulture: "en-US", MetadataCountryCode: "US", PreferredMetadataLanguage: "en" } });
  await call(ep, "GET", "/Startup/User");
  await call(ep, "POST", "/Startup/User", { body: { Name: env("JELLYFIN_ADMIN_USER", "obelisk-admin"), Password: env("JELLYFIN_ADMIN_PASSWORD") } });
  await call(ep, "POST", "/Startup/RemoteAccess", { body: { EnableRemoteAccess: true, EnableAutomaticPortMapping: false } });
  await call(ep, "POST", "/Startup/Complete");
  return { changed: true, detail: "wizard completed" };
}

interface JfUser { Id: string; Name: string; Policy: Record<string, unknown> }
async function jellyfinOwnerUser() {
  const name = env("JELLYFIN_OWNER_USER", "owner");
  const users = await jf<JfUser[]>("GET", "/Users", {}, "admin");
  let u = users.find((x) => x.Name === name);
  let changed = false;
  if (!u) {
    u = await jf<JfUser>("POST", "/Users/New", { body: { Name: name, Password: env("JELLYFIN_OWNER_PASSWORD") } }, "admin");
    changed = true;
  } else {
    try { await jellyfinLogin(name, env("JELLYFIN_OWNER_PASSWORD")); } catch {
      await jf("POST", `/Users/${u.Id}/Password`, { body: { NewPw: env("JELLYFIN_OWNER_PASSWORD"), ResetPassword: false } }, "admin");
      changed = true;
    }
  }
  const want = { IsAdministrator: false, EnableAllFolders: true, EnableMediaPlayback: true, EnableAudioPlaybackTranscoding: true,
    EnableVideoPlaybackTranscoding: true, EnablePlaybackRemuxing: true, EnableContentDownloading: true, EnableRemoteAccess: true,
    EnableContentDeletion: false, IsHidden: true };
  const full = (await jf<JfUser>("GET", `/Users/${u.Id}`, {}, "admin")).Policy;
  if (Object.entries(want).some(([k, v]) => full[k] !== v)) {
    await jf("POST", `/Users/${u.Id}/Policy`, { body: { ...full, ...want } }, "admin");
    changed = true;
  }
  return { changed };
}

const LIBRARIES = [
  { name: "Movies", type: "movies", path: "/data/media/movies" },
  { name: "Shows", type: "tvshows", path: "/data/media/tv" },
  { name: "Music", type: "music", path: "/data/media/music" },
];
async function jellyfinLibraries() {
  const have = await jf<{ Name: string; Locations: string[] }[]>("GET", "/Library/VirtualFolders", {}, "admin");
  const added: string[] = [];
  for (const l of LIBRARIES) {
    if (have.some((h) => h.Locations.includes(l.path))) continue;
    await jf("POST", "/Library/VirtualFolders", { query: { name: l.name, collectionType: l.type, refreshLibrary: false, paths: l.path },
      body: { LibraryOptions: { EnableRealtimeMonitor: true, EnableChapterImageExtraction: false, ExtractChapterImagesDuringLibraryScan: false,
        SaveLocalMetadata: false, EnableEmbeddedTitles: false, PathInfos: [{ Path: l.path }] } } }, "admin");
    added.push(l.name);
  }
  return { changed: added.length > 0, detail: added.length ? `added ${added.join(", ")}` : undefined };
}

/** GET a Jellyfin configuration section, patch keys, POST it back only if something differs. */
async function jfConfig(section: string, want: Record<string, unknown>) {
  const p = section ? `/System/Configuration/${section}` : "/System/Configuration";
  const cur = await jf<Record<string, unknown>>("GET", p, {}, "admin");
  const diff = Object.entries(want).filter(([k, v]) => JSON.stringify(cur[k]) !== JSON.stringify(v));
  if (!diff.length) return { changed: false };
  await jf("POST", p, { body: { ...cur, ...want } }, "admin");
  return { changed: true, detail: diff.map(([k]) => k).join(", ") };
}
const jellyfinNetwork = () => jfConfig("network", { KnownProxies: ["172.30.0.10"], EnableUPnP: false, EnableRemoteAccess: true });
const jellyfinEncoding = () => jfConfig("encoding", { TranscodingTempPath: "/transcode", HardwareAccelerationType: "none",
  EnableThrottling: true, EnableSegmentDeletion: true, EncodingThreadCount: -1, H264Crf: 23, EncoderPreset: "veryfast" });
const jellyfinGeneral = () => jfConfig("", { EnableMetrics: false, QuickConnectAvailable: false, LibraryMonitorDelay: 30,
  RemoteClientBitrateLimit: Number(env("OBELISK_REMOTE_BITRATE", "12000000")) });

// --- qBittorrent categories --------------------------------------------------------------------------------
const CATEGORIES: Record<string, string> = { radarr: "/data/torrents/movies", sonarr: "/data/torrents/tv", lidarr: "/data/torrents/music" };
async function qbitCategories() {
  const have = await retry(() => qbit<Record<string, { savePath: string }>>("GET", "torrents/categories"), "qbittorrent up", 30);
  const changes: string[] = [];
  for (const [name, savePath] of Object.entries(CATEGORIES)) {
    if (!have[name]) { await qbit("POST", "torrents/createCategory", { form: { category: name, savePath } }); changes.push(`+${name}`); }
    else if (have[name].savePath.replace(/\/$/, "") !== savePath) { await qbit("POST", "torrents/editCategory", { form: { category: name, savePath } }); changes.push(`~${name}`); }
  }
  return { changed: changes.length > 0, detail: changes.join(" ") || undefined };
}

// --- *arr helpers -----------------------------------------------------------------------------------
interface Field { name: string; value?: unknown }
interface Provider { id?: number; name: string; implementation: string; configContract?: string; fields: Field[]; [k: string]: unknown }
function setFields(p: Provider, values: Record<string, unknown>): Provider {
  return { ...p, fields: p.fields.map((f) => (f.name in values ? { ...f, value: values[f.name] } : f)) };
}
function fieldsDiffer(p: Provider, values: Record<string, unknown>): boolean {
  return Object.entries(values).some(([k, v]) => {
    const f = p.fields.find((x) => x.name === k);
    // Passwords/keys come back masked ("********"); treat masked as equal.
    return f && f.value !== "********" && JSON.stringify(f.value) !== JSON.stringify(v);
  });
}
/** Ensure a provider (downloadclient/notification/applications/...) named `name` exists with those field values. */
async function ensureProvider(app: ArrName, kind: string, name: string, implementation: string, values: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  extra = Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined));
  const existing = (await arr<Provider[]>(app, "GET", kind)).find((p) => p.name === name);
  if (existing) {
    const extraDiff = Object.entries(extra).some(([k, v]) => k in existing && JSON.stringify(existing[k]) !== JSON.stringify(v));
    if (!fieldsDiffer(existing, values) && !extraDiff) return false;
    await arr(app, "PUT", `${kind}/${existing.id}`, { body: { ...setFields(existing, values), ...extra }, query: { forceSave: true } });
    return true;
  }
  const schema = (await arr<Provider[]>(app, "GET", `${kind}/schema`)).find((s) => s.implementation === implementation);
  if (!schema) throw new Error(`${app}: no ${kind} schema ${implementation}`);
  await arr(app, "POST", kind, { body: { ...setFields(schema, values), name, enable: true, ...extra }, query: { forceSave: true } });
  return true;
}

async function rootFolder(app: ArrName, folder: string, extra: Record<string, unknown> = {}) {
  const have = await arr<{ path: string }[]>(app, "GET", "rootfolder");
  if (have.some((r) => r.path.replace(/\/$/, "") === folder)) return false;
  await arr(app, "POST", "rootfolder", { body: { path: folder, ...extra } });
  return true;
}

const ARR_PORT: Record<ArrName, number> = { sonarr: 8989, radarr: 7878, lidarr: 8686, prowlarr: 9696 };
const QBIT_CAT_FIELD: Record<string, string> = { sonarr: "tvCategory", radarr: "movieCategory", lidarr: "musicCategory" };

function arrSteps(app: "sonarr" | "radarr" | "lidarr"): Record<string, Step> {
  const media = { sonarr: "/data/media/tv", radarr: "/data/media/movies", lidarr: "/data/media/music" }[app];
  return {
    [`${app}.rootfolder`]: async () => {
      await retry(() => arr(app, "GET", "system/status"), `${app} up`, 60);
      let extra: Record<string, unknown> = {};
      if (app === "lidarr") {
        const qp = (await arr<{ id: number }[]>(app, "GET", "qualityprofile"))[0];
        const mp = (await arr<{ id: number }[]>(app, "GET", "metadataprofile"))[0];
        extra = { name: "Music", defaultQualityProfileId: qp?.id ?? 1, defaultMetadataProfileId: mp?.id ?? 1, defaultMonitorOption: "all", defaultNewItemMonitorOption: "all" };
      }
      return { changed: await rootFolder(app, media, extra) };
    },
    [`${app}.qbittorrent`]: async () => ({ changed: await ensureProvider(app, "downloadclient", "qBittorrent", "QBittorrent", {
      host: "qbittorrent", port: 8080, useSsl: false, username: env("QBIT_USER", "obelisk"), password: env("QBIT_PASSWORD"), [QBIT_CAT_FIELD[app]]: app,
    }, { priority: 1, removeCompletedDownloads: true, removeFailedDownloads: true }) }),
    [`${app}.webhook`]: async () => ({ changed: await ensureProvider(app, "notification", "Obelisk", "Webhook", {
      url: WORKER_HOOK(app), method: 1,
    }, { onGrab: true, onDownload: true, onUpgrade: true, onImportComplete: app !== "lidarr" ? undefined : true,
      onReleaseImport: app === "lidarr" ? true : undefined, onRename: true, onHealthIssue: true, includeHealthWarnings: false }) }),
    [`${app}.media`]: async () => {
      const mm = await arr<Record<string, unknown>>(app, "GET", "config/mediamanagement");
      const want: Record<string, unknown> = { copyUsingHardlinks: true, deleteEmptyFolders: true, importExtraFiles: app !== "lidarr" ? true : mm.importExtraFiles,
        extraFileExtensions: app !== "lidarr" ? "srt,ass" : mm.extraFileExtensions, recycleBin: "", setPermissionsLinux: false };
      const diff = Object.entries(want).filter(([k, v]) => v !== undefined && mm[k] !== v);
      if (!diff.length) return { changed: false };
      await arr(app, "PUT", "config/mediamanagement", { body: { ...mm, ...want } });
      return { changed: true, detail: diff.map(([k]) => k).join(", ") };
    },
    [`${app}.naming`]: async () => {
      const n = await arr<Record<string, unknown>>(app, "GET", "config/naming");
      const key = { sonarr: "renameEpisodes", radarr: "renameMovies", lidarr: "renameTracks" }[app];
      if (n[key] === true) return { changed: false };
      await arr(app, "PUT", "config/naming", { body: { ...n, [key]: true } });
      return { changed: true };
    },
  };
}

async function prowlarrApps() {
  await retry(() => arr("prowlarr", "GET", "system/status"), "prowlarr up", 60);
  let changed = false;
  for (const app of ["sonarr", "radarr", "lidarr"] as const) {
    const impl = app[0].toUpperCase() + app.slice(1);
    changed = (await ensureProvider("prowlarr", "applications", impl, impl, {
      prowlarrUrl: "http://prowlarr:9696", baseUrl: `http://${app}:${ARR_PORT[app]}`, apiKey: env(`${app.toUpperCase()}_API_KEY`),
    }, { syncLevel: "fullSync" })) || changed;
  }
  return { changed };
}
async function prowlarrQbit() {
  // Prowlarr can grab directly from search too; it needs the same client (category "prowlarr").
  return { changed: await ensureProvider("prowlarr", "downloadclient", "qBittorrent", "QBittorrent", {
    host: "qbittorrent", port: 8080, useSsl: false, username: env("QBIT_USER", "obelisk"), password: env("QBIT_PASSWORD"), category: "prowlarr",
  }, { priority: 1 }) };
}

// FlareSolverr (compose service "flaresolverr") as a Prowlarr indexer proxy. Prowlarr only sends an indexer
// through a proxy that shares one of its tags, so the proxy carries the "flaresolverr" tag and Settings →
// Sources puts that tag on Cloudflare-protected indexers (1337x and the like); every other indexer goes direct.
// 1337x's challenge took 100-125 s to solve on the node (2026-12-17), so the default 60 s timeout never passes.
export const FLARESOLVERR_TAG = "flaresolverr";
async function prowlarrFlareSolverr() {
  let changed = false;
  let tag = (await arr<{ id: number; label: string }[]>("prowlarr", "GET", "tag")).find((t) => t.label === FLARESOLVERR_TAG);
  if (!tag) { tag = await arr<{ id: number; label: string }>("prowlarr", "POST", "tag", { body: { label: FLARESOLVERR_TAG } }); changed = true; }
  changed = (await ensureProvider("prowlarr", "indexerProxy", "FlareSolverr", "FlareSolverr",
    { host: "http://flaresolverr:8191/", requestTimeout: 180 }, { tags: [tag.id] })) || changed;
  return { changed };
}

// --- Lidarr + Tubifarry: Soulseek (slskd) as indexer and download client ---------------------------------
async function lidarrTubifarry() {
  const plugins = await arr<{ name: string }[]>("lidarr", "GET", "system/plugins");
  if (plugins.some((p) => p.name === "Tubifarry")) return { changed: false };
  const c = await arr<{ id: number }>("lidarr", "POST", "command", { body: { name: "InstallPlugin", githubUrl: "https://github.com/TypNull/Tubifarry" } });
  for (let i = 0; i < 120; i++) {
    const s = await arr<{ status: string; message?: string }>("lidarr", "GET", `command/${c.id}`);
    if (s.status === "failed") throw new Error(`Tubifarry install failed: ${s.message ?? ""}`);
    if (s.status === "completed") break;
    await new Promise((r) => setTimeout(r, 5000));
  }
  await arr("lidarr", "POST", "system/restart").catch(() => {});
  await new Promise((r) => setTimeout(r, 15000));
  await retry(() => arr("lidarr", "GET", "system/status"), "lidarr back", 40, 3000);
  return { changed: true, detail: "Tubifarry installed, Lidarr restarted" };
}
async function lidarrSlskd() {
  const plugins = await arr<{ name: string }[]>("lidarr", "GET", "system/plugins");
  if (!plugins.some((p) => p.name === "Tubifarry")) return "skip" as const;
  const conn = { baseUrl: "http://slskd:5030", apiKey: env("SLSKD_API_KEY") };
  const a = await ensureProvider("lidarr", "indexer", "Soulseek", "SlskdIndexer", conn, { enableRss: false, enableAutomaticSearch: true, enableInteractiveSearch: true, priority: 30 });
  const b = await ensureProvider("lidarr", "downloadclient", "Soulseek", "SlskdClient", { ...conn, host: "slskd" }, { priority: 2, removeCompletedDownloads: true, removeFailedDownloads: true });
  return { changed: a || b };
}

// --- Bazarr: languages + default profile + keyless providers ----------------------------------------------
async function bazarrSettings() {
  const s = await retry(() => bazarr<Record<string, any>>("GET", "system/settings"), "bazarr up", 60);
  const profiles = await bazarr<unknown[]>("GET", "system/languages/profiles");
  const g = s.general ?? {};
  const providers = ["embeddedsubtitles", "podnapisi", "gestdown"];
  const enabled: string[] = (g.enabled_providers ?? []).flatMap((p: string) => (p.startsWith("[") ? JSON.parse(p) : [p]));
  const ok = profiles.length > 0 && g.serie_default_enabled && g.movie_default_enabled && providers.every((p) => enabled.includes(p)) && enabled.length === (g.enabled_providers ?? []).length;
  if (ok) return { changed: false };
  const form: Record<string, string | string[]> = {
    "languages-enabled": ["en"],
    "languages-profiles": JSON.stringify([{ profileId: 1, name: "English", items: [{ id: 1, language: "en", hi: "False", forced: "False", audio_exclude: "False" }], cutoff: null, mustContain: [], mustNotContain: [], originalFormat: false }]),
    "settings-general-serie_default_enabled": "true", "settings-general-serie_default_profile": "1",
    "settings-general-movie_default_enabled": "true", "settings-general-movie_default_profile": "1",
    "settings-general-enabled_providers": providers,
  };
  await bazarr("POST", "system/settings", { form });
  return { changed: true };
}

// --- Recyclarr (TRaSH profiles). Runs daily; "changed" is not tracked (recyclarr is itself idempotent).
let lastRecyclarr = 0;
async function recyclarrSync() {
  if (Date.now() - lastRecyclarr < 20 * 3600_000) return "skip" as const;
  const r = await hostd<{ ok: boolean; log: string }>("POST", "/recyclarr/sync", {}, 900_000);
  lastRecyclarr = Date.now();
  return { changed: false, detail: r.log.split("\n").filter((l) => /Created|Updated|Deleted|ERR|WRN/i.test(l)).slice(-3).join(" | ").slice(0, 300) || undefined };
}

// --- ARM: config keys + notify URL ------------------------------------------------------------------------
const ARM_KEYS: Record<string, string> = {
  RAW_PATH: '"/home/arm/raw/"', TRANSCODE_PATH: '"/home/arm/raw/transcode/"', COMPLETED_PATH: '"/home/arm/media/completed/"',
  AUTO_EJECT: "true", MAINFEATURE: "true", DELRAWFILES: "true", MINLENGTH: '"600"', MANUAL_WAIT: "false",
  ALLOW_DUPLICATES: "true", RIP_POSTER: "false", NOTIFY_RIP: "true", NOTIFY_TRANSCODE: "true", PREVENT_99: "true",
  METADATA_PROVIDER: '"omdb"', GET_VIDEO_TITLE: "true",
};
async function armConfig() {
  const file = path.join(APPDATA, "arm/config/arm.yaml");
  const cur = readOr(file);
  if (!cur) return "skip" as const;          // ARM writes its default config on first start
  let next = cur;
  for (const [k, v] of Object.entries({ ...ARM_KEYS, JSON_URL: `"${WORKER_HOOK("arm")}"` })) {
    next = new RegExp(`^${k}:.*$`, "m").test(next) ? next.replace(new RegExp(`^${k}:.*$`, "m"), `${k}: ${v}`) : `${next.trimEnd()}\n${k}: ${v}\n`;
  }
  const abcde = path.join(APPDATA, "arm/config/abcde.conf");
  const abcdeCur = readOr(abcde);
  let abcdeNext = abcdeCur;
  const abcdeWant: Record<string, string> = { OUTPUTTYPE: "flac", OUTPUTDIR: '"/home/arm/music/"', PADTRACKS: "y", EJECTCD: "n",
    OUTPUTFORMAT: "'${ARTISTFILE}/${ALBUMFILE}/${TRACKNUM} - ${TRACKFILE}'", VAOUTPUTFORMAT: "'Various Artists/${ALBUMFILE}/${TRACKNUM} - ${ARTISTFILE} - ${TRACKFILE}'",
    CDDBMETHOD: "musicbrainz", ACTIONS: "cddb,read,encode,tag,move,clean" };
  if (abcdeCur) for (const [k, v] of Object.entries(abcdeWant)) {
    abcdeNext = new RegExp(`^${k}=.*$`, "m").test(abcdeNext) ? abcdeNext.replace(new RegExp(`^${k}=.*$`, "m"), () => `${k}=${v}`) : `${abcdeNext.trimEnd()}\n${k}=${v}\n`;
  }
  const a = writeIfChanged(file, next);
  const b = abcdeCur ? writeIfChanged(abcde, abcdeNext) : false;
  if (a || b) { fs.chownSync(file, 1500, 1500); if (b) fs.chownSync(abcde, 1500, 1500); }
  return { changed: a || b };
}

// Default "Get" profiles: TRaSH 1080p for video (direct-play friendly), Lossless for music (FLAC master).
// Only fills an unset choice; Settings → Quality overrides stick.
const PREFERRED: Record<"radarr" | "sonarr" | "lidarr", string[]> = { radarr: ["HD Bluray + WEB"], sonarr: ["WEB-1080p"], lidarr: ["Lossless", "Lossless (FLAC)"] };
async function qualityDefaults() {
  const q = getSetting<Record<string, { profileId?: number }>>("quality", {});
  const set: string[] = [];
  for (const app of ["radarr", "sonarr", "lidarr"] as const) {
    if (q[app]?.profileId) continue;
    const p = (await arr<{ id: number; name: string }[]>(app, "GET", "qualityprofile")).find((x) => PREFERRED[app].includes(x.name));
    if (p) { q[app] = { ...(q[app] ?? {}), profileId: p.id }; set.push(`${app}=${p.name}`); }
  }
  if (set.length) setSetting("quality", q);
  return { changed: set.length > 0, detail: set.join(", ") || undefined };
}

// --- runner -------------------------------------------------------------------------------------------
export function allSteps(): Record<string, Step> {
  return {
    "jellyfin.wizard": jellyfinWizard,
    "jellyfin.owner": jellyfinOwnerUser,
    "jellyfin.libraries": jellyfinLibraries,
    "jellyfin.network": jellyfinNetwork,
    "jellyfin.encoding": jellyfinEncoding,
    "jellyfin.general": jellyfinGeneral,
    "qbittorrent.categories": qbitCategories,
    ...arrSteps("radarr"),
    ...arrSteps("sonarr"),
    ...arrSteps("lidarr"),
    "lidarr.tubifarry": lidarrTubifarry,
    "lidarr.slskd": lidarrSlskd,
    "prowlarr.apps": prowlarrApps,
    "prowlarr.qbittorrent": prowlarrQbit,
    "prowlarr.flaresolverr": prowlarrFlareSolverr,
    "bazarr.settings": bazarrSettings,
    "recyclarr.sync": recyclarrSync,
    "arm.config": armConfig,
    "quality.defaults": qualityDefaults,
  };
}

let running: Promise<StepResult[]> | null = null;
export function provision(only?: string[]): Promise<StepResult[]> {
  if (running) return running;
  running = (async () => {
    const db = openDb();
    const results: StepResult[] = [];
    for (const [step, fn] of Object.entries(allSteps())) {
      if (only && !only.some((o) => step.startsWith(o))) continue;
      let r: StepResult;
      try {
        let out: Awaited<ReturnType<Step>> | undefined;
        for (let attempt = 0; ; attempt++) {
          try { out = await fn(); break; } catch (e) {
            const st = (e as { status?: number }).status;
            if (attempt >= 5 || !(st === 0 || st === 502 || st === 503)) throw e;
            await new Promise((r) => setTimeout(r, 15000));
          }
        }
        r = out === "skip" ? { step, status: "skipped", changed: false } : { step, status: "ok", changed: out.changed, detail: out.detail };
      } catch (e) {
        r = { step, status: "error", changed: false, detail: (e as Error).message.slice(0, 300) };
      }
      results.push(r);
      db.prepare("INSERT INTO provision_steps (step, status, detail, changed, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(step) DO UPDATE SET status=excluded.status, detail=excluded.detail, changed=excluded.changed, at=excluded.at")
        .run(step, r.status, r.detail ?? null, r.changed ? 1 : 0, Date.now());
      log(`provision ${step}: ${r.status}${r.changed ? " (changed)" : ""}${r.detail ? ` ${r.detail}` : ""}`);
    }
    return results;
  })().finally(() => { running = null; });
  return running;
}
