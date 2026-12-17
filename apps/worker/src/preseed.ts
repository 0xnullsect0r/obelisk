// `preseed`: config files that must exist before a backend's first start. Runs as the compose `init`
// one-shot before qbittorrent/slskd/bazarr/recyclarr/beets/arm start. Idempotent: only rewrites what
// differs, and patches existing files key by key instead of clobbering user changes elsewhere.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { APPDATA, env, log, readOr, writeIfChanged } from "./util.ts";

// --- INI (qBittorrent) -------------------------------------------------------------------------------
export function patchIni(text: string, patch: Record<string, Record<string, string>>): string {
  const lines = text.split("\n");
  const out: string[] = [];
  let section = "";
  const pending = new Map(Object.entries(patch).map(([s, kv]) => [s, new Map(Object.entries(kv))]));
  const flush = (s: string) => {
    const kv = pending.get(s);
    if (kv) { for (const [k, v] of kv) out.push(`${k}=${v}`); pending.delete(s); }
  };
  for (const line of lines) {
    const m = /^\[(.+)\]\s*$/.exec(line);
    if (m) {
      while (out.length && out[out.length - 1] === "") out.pop();
      flush(section);
      if (out.length) out.push("");
      section = m[1];
      out.push(line);
      continue;
    }
    const eq = line.indexOf("=");
    const kv = pending.get(section);
    if (eq > 0 && kv?.has(line.slice(0, eq))) {
      const k = line.slice(0, eq);
      out.push(`${k}=${kv.get(k)}`);
      kv.delete(k);
      continue;
    }
    out.push(line);
  }
  while (out.length && out[out.length - 1] === "") out.pop();
  flush(section);
  for (const [s, kv] of pending) {
    if (!kv.size) continue;
    out.push("", `[${s}]`);
    for (const [k, v] of kv) out.push(`${k}=${v}`);
  }
  return out.join("\n").replace(/^\n+/, "") + "\n";
}

/** qBittorrent's WebUI\Password_PBKDF2: PBKDF2-HMAC-SHA512, 100k iterations, 16-byte salt, 64-byte key. */
export function qbitPasswordHash(password: string, salt = crypto.randomBytes(16)): string {
  const key = crypto.pbkdf2Sync(password, salt, 100000, 64, "sha512");
  return `"@ByteArray(${salt.toString("base64")}:${key.toString("base64")})"`;
}
export function qbitHashMatches(stored: string, password: string): boolean {
  const m = /@ByteArray\(([^:]+):([^)]+)\)/.exec(stored);
  if (!m) return false;
  const key = crypto.pbkdf2Sync(password, Buffer.from(m[1], "base64"), 100000, 64, "sha512");
  return key.toString("base64") === m[2];
}

function qbittorrent(): boolean {
  const file = path.join(APPDATA, "qbittorrent/qBittorrent/qBittorrent.conf");
  const cur = readOr(file);
  // qBittorrent ≥5.2 migrates WebUI\* keys from [Preferences] into their own [WebUI] section.
  const modern = /^\[WebUI\]/m.test(cur);
  const storedHash = (modern ? /^Password_PBKDF2=(.*)$/m : /WebUI\\Password_PBKDF2=(.*)/).exec(cur)?.[1] ?? "";
  const pw = env("QBIT_PASSWORD");
  const webui: Record<string, string> = {
    Username: env("QBIT_USER", "obelisk"),
    Password_PBKDF2: storedHash && qbitHashMatches(storedHash, pw) ? storedHash : qbitPasswordHash(pw),
    LocalHostAuth: "true",           // with the VPN on, slskd shares this network namespace: no localhost bypass
    HostHeaderValidation: "false",
    Port: "8080",
    UseUPnP: "false",
  };
  const webuiPatch: Record<string, Record<string, string>> = modern ? { WebUI: webui } : { Preferences: Object.fromEntries(Object.entries(webui).map(([k, v]) => [`WebUI\\${k}`, v])) };
  const next = patchIni(patchIni(cur, webuiPatch), {
    LegalNotice: { Accepted: "true" },
    BitTorrent: {
      "Session\\DefaultSavePath": "/data/torrents",
      "Session\\TempPath": "/scratch/torrents-incomplete",
      "Session\\TempPathEnabled": "true",
      "Session\\Port": "6881",
      "Session\\AddExtensionToIncompleteFiles": "true",
      "Session\\DisableAutoTMMByDefault": "false",
      "Session\\DisableAutoTMMTriggers\\CategorySavePathChanged": "false",
      "Session\\DisableAutoTMMTriggers\\DefaultSavePathChanged": "false",
      "Session\\GlobalMaxRatio": "2",
      "Session\\GlobalMaxSeedingMinutes": "10080",
      "Session\\ShareLimitAction": "Stop",
      "Session\\QueueingSystemEnabled": "true",
      "Session\\MaxActiveDownloads": "4",
      "Session\\MaxActiveTorrents": "20",
      "Session\\MaxActiveUploads": "10",
      "Session\\AnonymousModeEnabled": "true",
    },
    Preferences: { "General\\Locale": "en" },
  });
  return writeIfChanged(file, next, 0o600);
}

function slskd(): boolean {
  const file = path.join(APPDATA, "slskd/slskd.yml");
  const doc = (YAML.parse(readOr(file)) ?? {}) as Record<string, any>;
  doc.web = { ...(doc.web ?? {}), port: 5030, authentication: {
    ...(doc.web?.authentication ?? {}), disabled: false, username: "obelisk", password: env("SLSKD_WEB_PASSWORD"),
    api_keys: { obelisk: { key: env("SLSKD_API_KEY"), role: "administrator", cidr: "172.30.0.0/24,127.0.0.1/32" } },
  } };
  doc.soulseek = { ...(doc.soulseek ?? {}), username: env("SOULSEEK_USERNAME"), password: env("SOULSEEK_PASSWORD"), listen_port: 50300, description: "Obelisk" };
  doc.directories = { incomplete: "/scratch/slskd-incomplete", downloads: "/data/soulseek/complete" };
  doc.shares ??= { directories: [] };
  doc.flags = { ...(doc.flags ?? {}), no_version_check: true };
  return writeIfChanged(file, "# managed keys: web.authentication, soulseek, directories (obelisk preseed)\n" + YAML.stringify(doc), 0o600);
}

function bazarr(): boolean {
  const file = path.join(APPDATA, "bazarr/config/config.yaml");
  const doc = (YAML.parse(readOr(file)) ?? {}) as Record<string, any>;
  doc.auth = { ...(doc.auth ?? {}), apikey: env("BAZARR_API_KEY"), type: null };
  doc.general = { ...(doc.general ?? {}), use_sonarr: true, use_radarr: true };
  doc.sonarr = { ...(doc.sonarr ?? {}), ip: "sonarr", port: 8989, apikey: env("SONARR_API_KEY"), base_url: "", ssl: false };
  doc.radarr = { ...(doc.radarr ?? {}), ip: "radarr", port: 7878, apikey: env("RADARR_API_KEY"), base_url: "", ssl: false };
  return writeIfChanged(file, YAML.stringify(doc), 0o600);
}

function recyclarr(): boolean {
  // TRaSH guides: 1080p WEB for TV, HD Bluray+WEB for movies (no 4K, no remux: favours direct play on a CPU-only box).
  const conf = `# Managed by Obelisk (preseed). TRaSH guide profiles via Recyclarr 9 (server syncs daily).
sonarr:
  series:
    base_url: http://sonarr:8989
    api_key: !env_var SONARR_API_KEY
    quality_definition:
      type: series
    quality_profiles:
      - trash_id: 72dae194fc92bf828f32cde7744e51a1  # WEB-1080p
        reset_unmatched_scores:
          enabled: true
    custom_format_groups:
      add:
        - trash_id: 158188097a58d7687dee647e04af0da3  # [Optional] Golden Rule HD
        - trash_id: 85fae4a2294965b75710ef2989c850eb  # [Streaming Services] HD/UHD boost
        - trash_id: 59c3af66780d08332fdc64e68297098f  # [Unwanted] Unwanted Formats
radarr:
  movies:
    base_url: http://radarr:7878
    api_key: !env_var RADARR_API_KEY
    quality_definition:
      type: movie
    quality_profiles:
      - trash_id: d1d67249d3890e49bc12e275d989a7e9  # HD Bluray + WEB
        reset_unmatched_scores:
          enabled: true
    custom_format_groups:
      add:
        - trash_id: f8bf8eab4617f12dfdbd16303d8da245  # [Optional] Golden Rule HD
        - trash_id: a3ac6af01d78e4f21fcb75f601ac96df  # [Unwanted] Unwanted Formats
`;
  return writeIfChanged(path.join(APPDATA, "recyclarr/recyclarr.yml"), conf);
}

function beets(): boolean {
  const conf = `# Managed by Obelisk (preseed). FLAC stays FLAC: no lossy re-encode, ever.
directory: /data/media/music
library: /config/musiclibrary.db
threaded: yes
import:
  write: yes
  move: yes
  resume: no
  incremental: no
  quiet_fallback: skip       # unmatched albums stay put; Obelisk lists them under Review
  duplicate_action: skip
  log: /config/import.log
plugins: musicbrainz fetchart embedart replaygain scrub info web
web:
  host: 127.0.0.1           # the image always runs `beet web`; keep it loopback-only (nothing uses it)
paths:
  default: $albumartist/$album%aunique{}/$disc$track $title
  singleton: $artist/Singles/$title
  comp: Compilations/$album%aunique{}/$disc$track $title
replaygain:
  auto: yes
  backend: ffmpeg
fetchart:
  auto: yes
  sources: [filesystem, coverart, itunes, amazon, albumart]
embedart:
  auto: yes
musicbrainz:
  searchlimit: 5
match:
  strong_rec_thresh: 0.10
`;
  return writeIfChanged(path.join(APPDATA, "beets/config.yaml"), conf);
}

function ownership(): void {
  // The init container runs as root; hand our dirs + files back to the obelisk user (1500). Not recursive
  // over app data (Jellyfin metadata can be huge): only the directories and files preseed manages.
  const dirs = ["obelisk", "jellyfin", "sonarr", "radarr", "lidarr", "prowlarr", "arm", "arm/config", "arm/home",
    "qbittorrent", "qbittorrent/qBittorrent", "slskd", "bazarr", "bazarr/config", "recyclarr", "beets"];
  const files = ["qbittorrent/qBittorrent/qBittorrent.conf", "slskd/slskd.yml", "bazarr/config/config.yaml", "recyclarr/recyclarr.yml", "beets/config.yaml"];
  for (const d of dirs) { fs.mkdirSync(path.join(APPDATA, d), { recursive: true }); fs.chownSync(path.join(APPDATA, d), 1500, 1500); }
  for (const f of files) { try { fs.chownSync(path.join(APPDATA, f), 1500, 1500); } catch { /* not written */ } }
}

export async function preseed(): Promise<void> {
  const results: Record<string, boolean> = {
    qbittorrent: qbittorrent(), slskd: slskd(), bazarr: bazarr(), recyclarr: recyclarr(), beets: beets(),
  };
  if (process.getuid?.() === 0) ownership();
  log("preseed", Object.entries(results).map(([k, v]) => `${k}:${v ? "written" : "unchanged"}`).join(" "));
}
