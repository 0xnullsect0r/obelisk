// Merged download queue: Radarr/Sonarr/Lidarr queues + qBittorrent + slskd, plus VPN state.
import { arr, qbit, slskd, gluetun, backends, hostd } from "@obelisk/backends";

export interface DownloadItem {
  id: string; source: string; title: string; kind: "movie" | "tv" | "music" | "other";
  status: "downloading" | "paused" | "queued" | "importing" | "failed" | "completed" | "stalled";
  progress: number; sizeBytes: number; speedBps: number; etaSec: number | null;
  arr?: { name: string; queueId: number; itemId?: number }; error?: string;
}
export interface VpnState { on: boolean; configured: boolean; healthy: boolean | null; publicIp?: string; country?: string; forwardedPort?: number }

const KIND: Record<string, DownloadItem["kind"]> = { radarr: "movie", sonarr: "tv", lidarr: "music", prowlarr: "other" };

function qbitStatus(state: string): DownloadItem["status"] {
  if (/^paused|^stopped/i.test(state)) return "paused";
  if (/queued/i.test(state)) return "queued";
  if (state === "stalledDL") return "stalled";
  if (/error|missingFiles/i.test(state)) return "failed";
  if (/UP$|uploading|forcedUP|stalledUP/.test(state)) return "completed";
  return "downloading";
}

interface QbitTorrent { hash: string; name: string; state: string; progress: number; size: number; dlspeed: number; eta: number; category: string }
interface ArrQueue { records: { id: number; downloadId?: string; title: string; status: string; trackedDownloadState?: string; trackedDownloadStatus?: string; errorMessage?: string; statusMessages?: { messages: string[] }[]; movieId?: number; seriesId?: number; episodeId?: number; albumId?: number; artistId?: number; size: number; sizeleft: number; protocol: string; downloadClient?: string }[] }

export async function downloads(): Promise<DownloadItem[]> {
  const items = new Map<string, DownloadItem>();
  const [torrents, ...queues] = await Promise.allSettled([
    qbit<QbitTorrent[]>("GET", "torrents/info"),
    ...(["radarr", "sonarr", "lidarr"] as const).map((a) => arr<ArrQueue>(a, "GET", "queue", { query: { pageSize: 200, includeUnknownMovieItems: true } }).then((q) => [a, q] as const)),
  ]);
  if (torrents.status === "fulfilled") for (const t of torrents.value) {
    items.set(`qbit:${t.hash.toLowerCase()}`, { id: t.hash, source: "qbit", title: t.name, kind: KIND[t.category] ?? "other", status: qbitStatus(t.state),
      progress: t.progress, sizeBytes: t.size, speedBps: t.dlspeed, etaSec: t.eta >= 8640000 ? null : t.eta });
  }
  for (const q of queues) {
    if (q.status !== "fulfilled") continue;
    const [name, queue] = q.value;
    for (const r of queue.records) {
      const key = r.downloadId ? `qbit:${r.downloadId.toLowerCase()}` : `${name}:${r.id}`;
      const base = items.get(key);
      const importing = r.trackedDownloadState === "importPending" || r.trackedDownloadState === "importing";
      const failed = r.trackedDownloadStatus === "error" || r.trackedDownloadState === "failedPending" || r.status === "failed";
      const error = r.errorMessage || r.statusMessages?.flatMap((m) => m.messages).join("; ") || undefined;
      items.set(key, {
        id: base?.id ?? String(r.id), source: base?.source ?? name, title: r.title, kind: KIND[name],
        status: failed ? "failed" : importing ? "importing" : base?.status ?? (r.status === "queued" ? "queued" : "downloading"),
        progress: base?.progress ?? (r.size ? 1 - r.sizeleft / r.size : 0), sizeBytes: r.size, speedBps: base?.speedBps ?? 0, etaSec: base?.etaSec ?? null,
        arr: { name, queueId: r.id, itemId: r.movieId ?? r.episodeId ?? r.albumId }, error,
      });
    }
  }
  try {
    const t = await slskd<{ username: string; directories: { files: { id: string; filename: string; state: string; size: number; percentComplete: number; averageSpeed: number; bytesRemaining: number }[] }[] }[]>("GET", "transfers/downloads");
    for (const u of t) for (const d of u.directories) for (const f of d.files) {
      if (/Succeeded/.test(f.state) && items.size > 200) continue;
      const status: DownloadItem["status"] = /Succeeded/.test(f.state) ? "completed" : /Errored|Rejected|Failed|TimedOut|Cancelled/.test(f.state) ? "failed" : /Queued|Requested|Initializing/.test(f.state) ? "queued" : "downloading";
      items.set(`slskd:${f.id}`, { id: `${u.username}/${f.id}`, source: "slskd", title: f.filename.split(/[\\/]/).slice(-2).join("/"), kind: "music", status,
        progress: f.percentComplete / 100, sizeBytes: f.size, speedBps: f.averageSpeed || 0, etaSec: f.averageSpeed ? Math.round(f.bytesRemaining / f.averageSpeed) : null });
    }
  } catch { /* slskd optional */ }
  return [...items.values()].sort((a, b) => (a.status === "downloading" ? 0 : 1) - (b.status === "downloading" ? 0 : 1) || a.title.localeCompare(b.title));
}

let vpnCache: { at: number; v: VpnState } | null = null;
export async function vpnState(fresh = false): Promise<VpnState> {
  if (!fresh && vpnCache && Date.now() - vpnCache.at < 10000) return vpnCache.v;
  const configured = backends.protonvpnConfigured();
  let on = false;
  try { on = (await hostd<{ vpn: boolean }>("GET", "/status")).vpn; } catch { /* hostd down: report off */ }
  let v: VpnState = { on, configured, healthy: null };
  if (on) {
    // gluetun answers before the tunnel is up; health = its VPN status, IP + forwarded port as they arrive.
    const [st, ip, pf] = await Promise.all([
      gluetun<{ status: string }>("GET", "/v1/vpn/status").catch(() => null),
      gluetun<{ public_ip?: string; country?: string }>("GET", "/v1/publicip/ip").catch(() => null),
      gluetun<{ port?: number }>("GET", "/v1/portforward").catch(() => null),
    ]);
    v = { ...v, healthy: st?.status === "running", publicIp: ip?.public_ip || undefined, country: ip?.country || undefined, forwardedPort: pf?.port || undefined };
  }
  vpnCache = { at: Date.now(), v };
  return v;
}

/** VPN on: keep qBittorrent's listening port equal to the port ProtonVPN forwards (it changes on reconnect). */
export async function syncForwardedPort(): Promise<void> {
  const v = await vpnState(true);
  if (!v.on || !v.forwardedPort) return;
  const prefs = await qbit<{ listen_port: number }>("GET", "app/preferences");
  if (prefs.listen_port === v.forwardedPort) return;
  await qbit("POST", "app/setPreferences", { form: { json: JSON.stringify({ listen_port: v.forwardedPort, random_port: false, upnp: false }) } });
}

export async function downloadAction(source: string, id: string, action: string): Promise<void> {
  if (source === "qbit") {
    if (!/^[a-f0-9]{40}([a-f0-9]{24})?$/i.test(id)) throw new Error("bad torrent id");
    const map: Record<string, string> = { pause: "torrents/stop", resume: "torrents/start", remove: "torrents/delete" };
    if (!map[action]) throw new Error("bad action");
    await qbit("POST", map[action], { form: { hashes: id, ...(action === "remove" ? { deleteFiles: "true" } : {}) } });
    return;
  }
  if (source === "slskd") {
    const [user, fid] = id.split("/");
    if (action !== "remove") throw new Error("slskd supports remove only");
    await slskd("DELETE", `transfers/downloads/${encodeURIComponent(user)}/${encodeURIComponent(fid)}`, { query: { remove: true } });
    return;
  }
  if (source === "radarr" || source === "sonarr" || source === "lidarr") {
    if (action === "remove") await arr(source, "DELETE", `queue/${Number(id)}`, { query: { removeFromClient: true, blocklist: false } });
    else if (action === "retry") await arr(source, "POST", "command", { body: { name: "RefreshMonitoredDownloads" } });
    else throw new Error("bad action");
    return;
  }
  throw new Error("bad source");
}
