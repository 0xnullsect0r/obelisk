/** JSON shapes shared by pages (the server's are in docs/api.yaml). */
export type { LibraryItem } from "./jellyfin";

export interface VpnState { on: boolean; configured: boolean; healthy: boolean | null; publicIp?: string; country?: string; forwardedPort?: number }
export interface DownloadItem {
  id: string; source: string; title: string; kind: "movie" | "tv" | "music" | "other";
  status: "downloading" | "paused" | "queued" | "importing" | "failed" | "completed" | "stalled";
  progress: number; sizeBytes: number; speedBps: number; etaSec: number | null; arr?: { name: string; queueId: number; itemId: number }; error?: string;
}
export interface Drive {
  id: string; name: string; state: "empty" | "loaded" | "ripping" | "transcoding" | "done" | "error" | "unavailable";
  media?: "cd" | "dvd" | "bd" | "data"; label?: string; title?: string; progress?: number; armJobId?: number; updatedAt: number;
}
export interface Downloads { items: DownloadItem[]; vpn: VpnState }
export interface Discs { drives: Drive[]; autoArchive: boolean }
